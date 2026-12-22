# Awaaz Business · آواز بزنس

A voice-first, multi-tenant web app for small businesses in Pakistan. The owner speaks in Urdu, Punjabi, Pashto, Sindhi or Saraiki; the system transcribes, translates, works out what is wanted, asks for confirmation, and only then acts. Customers log in with their phone number and see their bills in real time.

## Run it

Requirements: Node 22+, Docker. For real voice recognition also Python 3.10+ and Ollama.

```bash
npm run setup                 # install JavaScript packages
cp .env.example .env          # then set the three secrets
npm start                     # MongoDB, Redis, Kafka + build + server on http://localhost:4000
```

The login code is printed in the server terminal.

### Real speech (local, free)

```bash
ollama pull qwen3:4b
cd ai
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt          # Linux/macOS: .venv/bin/pip
.venv/Scripts/pip install -r requirements-gpu.txt      # optional, NVIDIA GPU
.venv/Scripts/uvicorn main:app --port 8000
```

The first request downloads Whisper and NLLB (about 2.5 GB); later runs work offline.

### Mock mode (no GPU, no internet)

Set `AI_MODE=mock` in `.env`. The home screen gets a test panel with pre-recorded samples and an English text box.

### Everything in containers

```bash
docker compose --profile app up --build                         # mock AI by default
DOCKER_AI_MODE=local docker compose --profile ai up --build     # plus the speech service (Ollama runs on the host)
```

## Test

```bash
npm test                  # unit + API tests (in-memory MongoDB and event bus)
npm run test:isolation    # tenant isolation checks
npm run test:e2e          # Playwright
node eval/evaluate.mjs    # AI pipeline evaluation, see eval/README.md
```

The first `npm test` downloads a MongoDB binary of several hundred MB. To use the Docker MongoDB instead (port 27018), set `TEST_MONGO_URL=mongodb://127.0.0.1:27018/awaaz_test`. **The tests empty that database.**

If port 4000 is busy, stop the `app` container (`docker compose --profile app stop app`).

## Report

```bash
python docs/build_report.py        # needs python-docx
powershell -File docs/finalize.ps1 # updates the table of contents and exports the PDF (needs Word)
```

## Layout

| Path | Content |
|---|---|
| `server/src/catalogue` | The action catalogue: the only things the system can do |
| `server/src/pipeline` | Speech, translation, understanding, grounding |
| `server/src/db/tenantPlugin.js` | The one place tenant isolation is enforced |
| `server/src/bus`, `workers` | Kafka events, idempotency, dead-letter, consumers |
| `web/src` | React interface (right-to-left, phone first) |
| `ai/main.py` | Whisper + NLLB service |

## Audio retention

Raw audio is deleted as soon as the pipeline has processed it (also when processing fails). A sweeper removes anything older than 10 minutes. Transcripts are kept as the command history. In `groq` mode audio is sent to Groq for transcription.

## Known limits

- **Balochi** is not supported (the optional sixth language).
- **Saraiki** and **Punjabi** have no dedicated models here: speech is decoded with the Urdu setting and translated as Urdu. Expect lower accuracy and measure it.
- NLLB-200 is licensed **CC BY-NC 4.0** (non-commercial). Replace it before any commercial use.
- Interface translations were written with AI assistance and need checking by native speakers.
