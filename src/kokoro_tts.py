# Local narration with Kokoro (kokoro-onnx). Reads UTF-8 text from stdin and writes a WAV file to stdout.
# Usage: python kokoro_tts.py <model.onnx> <voices.bin> <voice> <lang>
import sys, io
import soundfile as sf
from kokoro_onnx import Kokoro

model, voices, voice, lang = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
text = sys.stdin.buffer.read().decode('utf-8').strip()
if not text:
    sys.exit('texto vacío')
kokoro = Kokoro(model, voices)
samples, rate = kokoro.create(text, voice=voice, speed=1.0, lang=lang)
buf = io.BytesIO()
sf.write(buf, samples, rate, format='WAV')
sys.stdout.buffer.write(buf.getvalue())
