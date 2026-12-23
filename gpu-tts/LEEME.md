# Voces Qwen3-TTS en tu VM con GPU

ReelForge narra reels y videos largos con **Qwen3-TTS**. El modelo corre en la VM con GPU y ReelForge se conecta a él por un túnel SSH. El puerto 8880 no se abre a internet.

**Por qué Qwen3-TTS:**
- Habla español.
- Diseña voces con solo describirlas («locutor mexicano»).
- Clona una voz con una grabación de pocos segundos.
- Con 8 GB de GPU alcanza.

**Los otros modelos que revisé:**
- **MOSS-TTS v1.5:** suena muy bien, pero es de 8B y necesita más GPU.
- **Orpheus:** su español sigue en vista previa.
- **qwen3-tts-spanish-voices:** solo corre en Mac. Tomé su idea de diseñar voces con una descripción en español.

## 1. En la VM (una sola vez)

Requisitos: Ubuntu o Debian, driver NVIDIA (`nvidia-smi` debe funcionar), Python 3.10 o más nuevo, y 8 GB de GPU. Con menos memoria, antepón `TTS_SIZE=0.6B` al comando de instalación.

Dentro de la VM, baja solo esta carpeta del repo:

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/humanx123/reelforge.git
cd reelforge && git sparse-checkout set gpu-tts
```

Luego instala:

```bash
cd ~/reelforge/gpu-tts && bash instalar.sh
journalctl -u reelforge-voces -f     # espera la línea «Voces listas en http://127.0.0.1:8880»
```

La primera vez descarga unos 8 GB de modelos y diseña 4 voces latinas:
- Locutor · México
- Locutora · México
- Narrador documental · Latinoamérica
- Narradora documental · Latinoamérica

## 2. En tu PC: abrir el túnel (cada vez que quieras usarlas)

```powershell
ssh -N -L 8880:127.0.0.1:8880 usuario@IP-DE-LA-VM
```

Deja esa ventana abierta. Para comprobar que el túnel funciona:

```powershell
curl.exe http://127.0.0.1:8880/v1/audio/voices
```

## 3. En ReelForge

En **Voz** del reel o del video largo aparece el grupo **«Qwen3 en GPU remota»**. Elige una voz y genera la narración.

Si cierras el túnel, ReelForge lo avisa («¿está abierto el túnel SSH?») y pasa a la siguiente voz configurada.

## Tu propia voz o más voces

En la VM, dentro de `~/reelforge/gpu-tts/voces/`:
- Pon `minombre.wav`: de 5 a 30 s, una sola persona y sin música.
- Pon `minombre.txt`: el texto exacto que se dice en la grabación.

Luego reinicia el servicio con `sudo systemctl restart reelforge-voces`. La voz aparece en ReelForge como «Minombre».

Para cambiar una voz diseñada:
1. Edita su descripción en `VOCES`, dentro de `servidor.py`.
2. Borra su `voces/<id>.wav`.
3. Reinicia el servicio.

## Actualizar

```bash
cd ~/reelforge && git pull && sudo systemctl restart reelforge-voces
```
