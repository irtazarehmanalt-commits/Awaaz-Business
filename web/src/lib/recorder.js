export async function startRecording(maxSeconds, onStop, onLevel) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32000 });
  const chunks = [];
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  context.createMediaStreamSource(stream).connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  const meter = setInterval(() => {
    analyser.getByteFrequencyData(data);
    onLevel?.(data.reduce((a, b) => a + b, 0) / data.length / 128);
  }, 80);
  const limit = setTimeout(() => recorder.state === 'recording' && recorder.stop(), maxSeconds * 1000);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    clearTimeout(limit);
    clearInterval(meter);
    context.close();
    stream.getTracks().forEach((t) => t.stop());
    onStop(new Blob(chunks, { type: recorder.mimeType.split(';')[0] }));
  };
  recorder.start();
  return () => recorder.state === 'recording' && recorder.stop();
}
