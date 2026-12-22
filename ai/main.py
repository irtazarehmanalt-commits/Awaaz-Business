"""Local AI service: speech-to-text (Whisper) and translation (NLLB). Both run offline after first download."""
import io
import os
import site
import threading
from pathlib import Path

# On Windows the CUDA libraries installed by pip must be added to the DLL search path.
if os.name == "nt":
    for base in site.getsitepackages():
        for sub in ("nvidia/cublas/bin", "nvidia/cudnn/bin"):
            folder = Path(base) / sub
            if folder.exists():
                os.environ["PATH"] = f"{folder};{os.environ['PATH']}"

import ctranslate2
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio
from huggingface_hub import snapshot_download
from pydantic import BaseModel, Field
from transformers import AutoTokenizer

# Models are kept in plain folders: the default Hugging Face cache needs symlinks, which Windows
# only allows in developer mode.
MODELS_DIR = Path(os.getenv("MODELS_DIR", Path(__file__).parent / "models"))
WHISPER_REPO = os.getenv("WHISPER_REPO", "mobiuslabsgmbh/faster-whisper-large-v3-turbo")
NLLB_REPO = os.getenv("NLLB_REPO", "JustFrederik/nllb-200-distilled-600M-ct2-int8")
TOKENIZER_REPO = "facebook/nllb-200-distilled-600M"
DEVICE = os.getenv("WHISPER_DEVICE", "auto")
MAX_SECONDS = float(os.getenv("MAX_AUDIO_SECONDS", "30"))
MAX_BYTES = int(os.getenv("MAX_AUDIO_BYTES", str(2 * 1024 * 1024)))

# Whisper has no Saraiki, and writes Punjabi in Gurmukhi (unreadable to Pakistani users),
# so both are decoded with the Urdu setting, which yields Shahmukhi-style Perso-Arabic script.
ASR_LANGUAGE = {"ur": "ur", "pa": "ur", "skr": "ur", "ps": "ps", "sd": "sd"}
# NLLB has no Saraiki either; Urdu is the closest source for Perso-Arabic Punjabi and Saraiki.
NLLB_LANGUAGE = {"ur": "urd_Arab", "pa": "urd_Arab", "skr": "urd_Arab", "ps": "pbt_Arab", "sd": "snd_Arab"}

app = FastAPI(title="Awaaz AI service")
lock = threading.Lock()
models: dict = {}


def fetch(repo: str, name: str, files: list[str] | None = None) -> str:
    """Downloads once; later starts work offline."""
    folder = MODELS_DIR / name
    marker = folder / ".complete"
    if not marker.exists():
        snapshot_download(repo, local_dir=folder, allow_patterns=files)
        marker.touch()
    return str(folder)


def whisper() -> WhisperModel:
    if "whisper" not in models:
        folder = fetch(WHISPER_REPO, "whisper")
        if DEVICE in ("auto", "cuda") and ctranslate2.get_cuda_device_count() > 0:
            try:
                models["whisper"] = WhisperModel(folder, device="cuda", compute_type="int8_float16")
                models["device"] = "cuda"
            except Exception as error:  # not enough GPU memory or missing libraries
                print("GPU unavailable, using CPU:", error)
        if "whisper" not in models:
            models["whisper"] = WhisperModel(folder, device="cpu", compute_type="int8")
            models["device"] = "cpu"
    return models["whisper"]


def translator():
    if "nllb" not in models:
        folder = fetch(NLLB_REPO, "nllb")
        tokenizer = fetch(TOKENIZER_REPO, "nllb-tokenizer", ["*.json", "sentencepiece.bpe.model"])
        models["nllb"] = ctranslate2.Translator(folder, device="cpu", compute_type="int8")
        models["tokenizer"] = AutoTokenizer.from_pretrained(tokenizer)
    return models["nllb"], models["tokenizer"]


@app.get("/health")
def health():
    return {"ok": True, "whisper": WHISPER_REPO, "translator": NLLB_REPO, "device": models.get("device", "not loaded")}


@app.post("/transcribe")
def transcribe(file: UploadFile = File(...), language: str = Form("ur")):
    data = file.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "audio too large")
    if language not in ASR_LANGUAGE:
        raise HTTPException(400, "unsupported language")
    try:
        audio = decode_audio(io.BytesIO(data))
    except Exception:
        raise HTTPException(415, "cannot decode audio")
    if len(audio) / 16000 > MAX_SECONDS + 2:
        raise HTTPException(413, "audio too long")
    with lock:
        segments, _ = whisper().transcribe(
            audio, language=ASR_LANGUAGE[language], beam_size=5, vad_filter=True, condition_on_previous_text=False
        )
        segments = list(segments)
    if not segments:
        return {"text": "", "avg_logprob": -10, "no_speech_prob": 1}
    return {
        "text": " ".join(s.text.strip() for s in segments),
        "avg_logprob": sum(s.avg_logprob for s in segments) / len(segments),
        "no_speech_prob": max(s.no_speech_prob for s in segments),
    }


class Translation(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    language: str


@app.post("/translate")
def translate(body: Translation):
    if body.language not in NLLB_LANGUAGE:
        raise HTTPException(400, "unsupported language")
    with lock:
        model, tokenizer = translator()
        tokenizer.src_lang = NLLB_LANGUAGE[body.language]
        # Sentence by sentence: NLLB tends to drop sentences from longer inputs.
        parts = [p.strip() for p in body.text.replace("۔", "۔\n").replace("؟", "؟\n").split("\n") if p.strip()]
        sources = [tokenizer.convert_ids_to_tokens(tokenizer.encode(p)) for p in parts]
        results = model.translate_batch(sources, target_prefix=[["eng_Latn"]] * len(sources), beam_size=4, max_decoding_length=256)
        text = " ".join(
            tokenizer.decode(tokenizer.convert_tokens_to_ids(r.hypotheses[0][1:]), skip_special_tokens=True) for r in results
        )
    return {"text": text}
