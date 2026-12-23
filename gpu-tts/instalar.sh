#!/usr/bin/env bash
# Instala las voces Qwen3-TTS en la VM con GPU (Ubuntu/Debian con driver NVIDIA) y las deja como servicio.
# Uso, dentro de la VM:  bash instalar.sh
set -euo pipefail
cd "$(dirname "$0")"
nvidia-smi >/dev/null || { echo "No veo la GPU: instala el driver NVIDIA primero (nvidia-smi debe funcionar)."; exit 1; }
sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg python3-venv sox >/dev/null
python3 -m venv .venv
.venv/bin/pip install -q -U pip
.venv/bin/pip install -q -U qwen-tts soundfile
# Opcional: baja el uso de memoria de la GPU; si no compila, el servidor usa la atención normal.
MAX_JOBS=4 .venv/bin/pip install -q -U flash-attn --no-build-isolation || echo "flash-attn no se instaló (no pasa nada)."

# Servicio: arranca con la VM y se reinicia si se cae.
sudo tee /etc/systemd/system/reelforge-voces.service >/dev/null <<EOF
[Unit]
Description=Voces Qwen3-TTS para ReelForge
After=network.target
[Service]
User=$USER
WorkingDirectory=$PWD
Environment=TTS_SIZE=${TTS_SIZE:-1.7B}
ExecStart=$PWD/.venv/bin/python servidor.py
Restart=on-failure
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now reelforge-voces
echo "Listo. La primera vez descarga los modelos y diseña las voces (unos minutos)."
echo "Míralo con:  journalctl -u reelforge-voces -f   (espera «Voces listas»)"
