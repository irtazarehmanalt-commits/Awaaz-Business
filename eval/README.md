# Per-language evaluation

1. For each language (`ur`, `pa`, `ps`, `sd`, `skr`) record the 14 commands in `commands.json`.
   Say each one naturally, in your own words. Use your own voice or a consenting classmate's.
2. Save as `eval/audio/<lang>/<id>.webm` (or wav, m4a, ogg, mp3), for example `eval/audio/sd/c01.m4a`.
   A phone voice recorder is fine.
3. For word error rate, also write what was actually said to `eval/audio/<lang>/<id>.txt`.
4. Start the AI service and Ollama, then run `node eval/evaluate.mjs audio`.
5. Copy the printed table into the report and discuss the failures listed above it.

Recordings are personal data: they are git-ignored. Delete them after submission.
