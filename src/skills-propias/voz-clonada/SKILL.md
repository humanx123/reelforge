---
name: voz-clonada
description: Narra los reels con tu propia voz clonada en VoiceStudio (github.com/hyqskevin/VoiceStudio), corriendo en esta PC. ReelForge le pasa el guion por su API local y recibe el audio; el celular usa la misma voz a través de «Mi PC».
---

# Voz clonada con VoiceStudio

Skill propia de ReelForge. Se usa en 🎙 Voz, eligiendo una voz «· VoiceStudio».

## Qué hace
- Lee el guion del reel con una voz que clonaste en VoiceStudio, en tu PC, sin servicios en la nube ni claves.
- La voz aparece junto a Edge, Kokoro y ElevenLabs. Si VoiceStudio está cerrado, ReelForge usa la siguiente voz disponible.
- El celular (ReelForge Móvil) puede leer con la misma voz: en el paso de voz, tarjeta «🎙 Voz de mi PC (VoiceStudio)». La PC hace el trabajo y el teléfono recibe el MP3.

## Cómo preparar tu voz
1. Instala VoiceStudio desde github.com/hyqskevin/VoiceStudio y ábrelo. Funciona mejor con tarjeta gráfica. En ReelForge, 🎙 Voz › «🧬 Clonar mi voz» tiene el botón «⬇ Descargar VoiceStudio».
2. Deja VoiceStudio abierto. Escucha en `http://localhost:3900`; ReelForge lo detecta solo (botón «⟳ Revisar»).
3. En 🎙 Voz › «🧬 Clonar mi voz»:
   - Lee en voz alta el texto de muestra y pulsa «● Grabar muestra» / «■ Detener» (5 a 30 s, sin música ni eco), o usa una toma ya grabada del proyecto, o sube un audio.
   - Escucha la muestra, ponle nombre, marca que la voz es tuya (o tienes permiso) y pulsa «🧬 Crear voz clonada».
   - ReelForge la convierte a WAV mono limpio y crea el perfil en VoiceStudio. Ahí mismo la pruebas con «▶ Probar» o la borras con 🗑.
4. Úsala en Contenido › Voz: elige «VoiceStudio · nombre».
5. Para el celular: conéctalo en «📱 Conectar celular» y en la app elige «🎙 Voz de mi PC (VoiceStudio)».

## Reglas
- Clona sólo tu voz o la de alguien que te dio permiso por escrito. No imites a personas reales sin su autorización.
- VoiceStudio es AGPL-3.0 y su modelo por defecto tiene pesos de uso no comercial (CC-BY-NC). ReelForge no lo incluye ni lo modifica: sólo le habla por su API local. Si vas a vender los reels, revisa la licencia del modelo que uses en VoiceStudio.
- Los tiempos de cada frase se calculan por longitud y se ajustan a las pausas reales del audio, para que los subtítulos sigan a la voz.
- Si la voz suena rara, mejora la muestra en VoiceStudio; la skill «Estudio de voz con IA» limpia grabaciones, no voces sintéticas.

## Si no funciona
- «VoiceStudio no responde»: ábrelo en esta PC y espera a que cargue el modelo.
- No aparece ninguna voz «· VoiceStudio»: crea un perfil dentro de VoiceStudio.
- Si VoiceStudio corre en otra dirección, inicia ReelForge con la variable `VOICESTUDIO_URL` (por ejemplo `http://127.0.0.1:3900`).
