"""Voces Qwen3-TTS en una máquina con GPU, con la misma API que VoiceStudio/OpenAI (/v1/audio/speech).

ReelForge le habla por un túnel SSH (ssh -L 8880:127.0.0.1:8880 ...), así que escucha sólo en 127.0.0.1:
nadie de fuera de la VM llega al puerto.

Voces:
  * Diseñadas (VOCES abajo): el modelo VoiceDesign crea una vez un audio de muestra con la descripción y luego
    se clona, así la voz suena igual en todas las frases de un reel.
  * Propias: pon voces/<nombre>.wav (5-30 s, una sola persona) y voces/<nombre>.txt con lo que dice.
"""
import io, json, os, subprocess, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DIR = Path(__file__).resolve().parent / 'voces'
PORT = int(os.environ.get('TTS_PORT', '8880'))
SIZE = os.environ.get('TTS_SIZE', '1.7B')  # 0.6B si la GPU tiene menos de 8 GB

# Español latino. La muestra que lee cada voz al diseñarse se queda como referencia del clon.
MUESTRA = 'Hola, ¿qué tal? Hoy te voy a contar algo increíble que descubrió la ciencia, y te va a volar la cabeza.'
VOCES = {
    'locutor_mx': ('Locutor · México', 'Hombre mexicano de 32 años, acento del centro de México, voz clara y enérgica de presentador de YouTube de divulgación científica, ritmo ágil y entusiasta.'),
    'locutora_mx': ('Locutora · México', 'Mujer mexicana de 28 años, acento mexicano natural, voz cálida, brillante y expresiva, como una divulgadora de ciencia en redes sociales.'),
    'locutor_cercano_mx': ('Locutor cercano · México', 'Hombre mexicano de 27 años, acento mexicano natural, voz cálida, brillante y expresiva, cercana y sonriente, como un divulgador de ciencia en redes sociales que platica con sus seguidores.'),
    'narrador_latam': ('Narrador documental · Latinoamérica', 'Hombre latinoamericano de 45 años, español neutro de América Latina, voz grave y pausada de narrador de documental, transmite asombro y seriedad.'),
    'narradora_latam': ('Narradora documental · Latinoamérica', 'Mujer latinoamericana de 40 años, español neutro de América Latina, voz serena y cercana, ritmo moderado, ideal para explicar historias largas.'),
}


class Motor:
    """Carga los modelos de Qwen3-TTS en la GPU (sólo en la VM; las pruebas usan uno falso)."""

    def __init__(self):
        import torch
        from qwen_tts import Qwen3TTSModel
        try:
            import flash_attn  # noqa: F401
            attn = 'flash_attention_2'
        except ImportError:
            attn = 'sdpa'
        load = lambda name: Qwen3TTSModel.from_pretrained(f'Qwen/Qwen3-TTS-12Hz-{name}', device_map='cuda:0', dtype=torch.bfloat16, attn_implementation=attn)
        DIR.mkdir(exist_ok=True)
        missing = [k for k in VOCES if not (DIR / f'{k}.wav').exists()]
        if missing:
            import soundfile as sf
            print(f'Diseñando voces: {", ".join(missing)} (sólo la primera vez)…', flush=True)
            design = load('1.7B-VoiceDesign')  # sólo existe en 1.7B
            for k in missing:
                wavs, sr = design.generate_voice_design(text=MUESTRA, language='Spanish', instruct=VOCES[k][1])
                sf.write(DIR / f'{k}.wav', wavs[0], sr)
                (DIR / f'{k}.txt').write_text(MUESTRA, encoding='utf8')
            del design
            torch.cuda.empty_cache()
        self.model = load(f'{SIZE}-Base')
        self.prompts = {}

    def prompt(self, voice):
        if voice not in self.prompts:
            ref = DIR / f'{voice}.txt'
            self.prompts[voice] = self.model.create_voice_clone_prompt(ref_audio=str(DIR / f'{voice}.wav'), ref_text=ref.read_text(encoding='utf8').strip())
        return self.prompts[voice]

    def speak(self, voice, text):
        wavs, sr = self.model.generate_voice_clone(text=text, language='Spanish', voice_clone_prompt=self.prompt(voice))
        return wavs[0], sr


MOTOR = None
LOCK = threading.Lock()  # una frase a la vez: la GPU no se comparte bien entre peticiones


def voices():
    found = {p.stem for p in DIR.glob('*.wav') if p.with_suffix('.txt').exists()} if DIR.exists() else set()
    return [{'id': k, 'name': VOCES[k][0] if k in VOCES else k.replace('_', ' ').capitalize()} for k in sorted(found | set(VOCES))]


def to_mp3(wav, sr):
    import soundfile as sf
    buf = io.BytesIO()
    sf.write(buf, wav, sr, format='WAV')
    p = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '160k', '-f', 'mp3', 'pipe:1'], input=buf.getvalue(), capture_output=True)
    if p.returncode:
        raise RuntimeError(p.stderr.decode()[-200:])
    return p.stdout


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path in ('/v1/audio/voices', '/voices'):
            return self.reply(200, {'voices': voices()})
        if self.path == '/health':
            return self.reply(200, {'ok': True, 'model': f'Qwen3-TTS {SIZE}'})
        self.reply(404, {'error': 'no existe'})

    def do_POST(self):
        if self.path != '/v1/audio/speech':
            return self.reply(404, {'error': 'no existe'})
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')
        except ValueError:
            return self.reply(400, {'error': 'JSON inválido'})
        text, voice = str(body.get('input') or '').strip(), str(body.get('voice') or '')
        if not text or len(text) > 4000:
            return self.reply(400, {'error': 'falta el texto (máx. 4000 caracteres)'})
        if voice not in {v['id'] for v in voices()}:
            return self.reply(400, {'error': f'voz desconocida: {voice}'})
        try:
            with LOCK:
                wav, sr = MOTOR.speak(voice, text)
            self.reply(200, to_mp3(wav, sr), 'audio/mpeg')
        except Exception as e:  # el error vuelve a ReelForge, que prueba la siguiente voz
            self.reply(500, {'error': str(e)[:300]})

    def log_message(self, fmt, *args):
        sys.stderr.write('%s\n' % (fmt % args))


def serve(port=PORT):
    srv = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    print(f'Voces listas en http://127.0.0.1:{port} · {len(voices())} voces', flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    MOTOR = Motor()
    serve()
