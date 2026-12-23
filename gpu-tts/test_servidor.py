"""Prueba la API del servidor sin GPU: un motor falso devuelve un tono."""
import json, threading, urllib.request, numpy as np, servidor

class Falso:
    def speak(self, voice, text): return np.sin(np.linspace(0, 400, 24000)).astype('float32') * 0.2, 24000

servidor.MOTOR = Falso()
threading.Thread(target=servidor.serve, args=(8899,), daemon=True).start()
import time; time.sleep(0.5)
u = 'http://127.0.0.1:8899'
v = json.load(urllib.request.urlopen(u + '/v1/audio/voices'))['voices']
assert any(x['id'] == 'locutor_mx' for x in v), v
req = lambda b: urllib.request.Request(u + '/v1/audio/speech', json.dumps(b).encode(), {'Content-Type': 'application/json'})
mp3 = urllib.request.urlopen(req({'voice': 'locutor_mx', 'input': 'Hola'})).read()
assert mp3[:3] == b'ID3' or mp3[0] == 0xFF, mp3[:4]
try: urllib.request.urlopen(req({'voice': 'nadie', 'input': 'Hola'})); assert False
except urllib.error.HTTPError as e: assert e.code == 400
print('ok', len(v), 'voces,', len(mp3), 'bytes mp3')
