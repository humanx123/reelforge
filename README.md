# ReelForge

TUI de terminal para crear y editar videos animados verticales (Instagram Reels, YouTube Shorts, TikTok) al estilo de [openmotion](https://github.com/nexu-io/openmotion): la composición es HTML + GSAP, la renderiza [HyperFrames](https://hyperframes.heygen.com) a MP4, y Claude Code la genera o mejora usando un catálogo de 15 repos (openmotion + 14 repos de skills de video, 126 skills en total).

## Instalar en Windows con un comando

En PowerShell:

```powershell
irm https://raw.githubusercontent.com/humanx123/reelforge/main/instalar.ps1 | iex
```

Descarga la última versión, comprueba su huella, la descomprime una sola vez en `ReelForge\app` dentro de tu carpeta de usuario y crea un acceso directo. Para actualizar, cierra ReelForge y repite el comando. Después abre **🧠 IA generativa** y elige tu motor:

| Motor | Qué necesitas |
|---|---|
| Claude Code | Tu suscripción de Claude y Claude Code con la sesión iniciada |
| FreeLLMAPI o tu propio servidor | El botón «Dejar listo FreeLLMAPI», o la dirección de cualquier servidor compatible con OpenAI (Ollama, LM Studio…) |
| Claude con clave API | Una clave de platform.claude.com. Se paga por uso, aparte de la suscripción |
| ChatGPT con clave API | Una clave de platform.openai.com. Se paga por uso; ChatGPT Plus no la incluye |

¿Android? [Descarga y guía con capturas](https://humanx123.github.io/reelforge-mobile/descargar/).

## Requisitos

- Node.js ≥ 20, `git`, `ffmpeg` en el PATH
- Chrome/Chromium (HyperFrames lo usa para capturar fotogramas)
- `claude` (Claude Code) para los modos de generación con IA

Comprueba todo con `node bin/reelforge.mjs doctor`.

## Instalación

```bash
cd reelforge
npm install
node bin/reelforge.mjs setup            # clona los 15 repos de skills en ~/.reelforge/repos
node bin/reelforge.mjs setup --install  # …y además las enlaza en ~/.claude/skills como /rf-<nombre>
npm link                                # opcional: comando global `reelforge`
```

`setup` sólo clona: nunca ejecuta los `install.sh`/`setup.sh` de los repos. Las skills se instalan como enlaces (junctions en Windows) con prefijo `rf-` para no pisar las tuyas.

## Uso

```bash
reelforge                      # abre la TUI
```

En la TUI (flechas + Enter, Esc para volver):

1. **Nuevo reel** — asistente: formato (Reels / Shorts / TikTok 9:16, feed 4:5, cuadrado 1:1), tema visual, duración, hook (propio o de la base viral de ~100 fórmulas de *viral-hooks-skill* con relleno de `[placeholders]`), guion y CTA. Crea un proyecto HyperFrames listo para renderizar.
2. **Panel del proyecto**
   - **Generar / editar con Claude + skills** — modos *mejorar animación* (`enhance`), *reconstruir con el pipeline* (`rebuild`), *subtítulos karaoke* (`captions`) e *instrucción libre* (`custom`). Lanza `claude -p` sobre el proyecto con las skills elegidas (`--add-dir` a cada repo) y muestra el progreso en vivo.
   - **Pipeline de skills** — elige qué skills del catálogo usa este proyecto.
   - **Validar** (`hyperframes lint` + `check`), **Vista previa** en navegador, **Snapshot** PNG, **Renderizar** (draft / looks / delivery · mp4 / gif / mov).
   - **Herramientas FFmpeg** — exportar por plataforma, música de fondo (con ducking), subtítulos quemados desde el guion, reencuadre 16:9→9:16, miniatura y recorte.
3. **Skills** — catálogo de los 15 repos, instalar/desinstalar cada skill en Claude Code.
4. **Doctor** — verifica dependencias.

### GUI de escritorio (Windows)

```powershell
npm run gui
```

Ventana nativa (Electron) con todo lo de la TUI:

- **Proyectos**: lista lateral, asistente de nuevo reel con la base de hooks virales (rellena los huecos `[placeholder]`).
- **Guía IA (chat)**: conversación con Claude que te lleva por *idea → investigación (WebSearch) → guion → skills → generar*. Hace preguntas con opciones clicables, propone el guion y lo aplica al proyecto con un clic, sugiere skills de las instaladas o del catálogo y, si aceptas, clona el repo, instala la skill y la añade al pipeline; al final lanza la generación. Claude sólo sugiere: nada se instala ni se ejecuta sin tu clic. La conversación se guarda en `chat.json` del proyecto.
- **Vista previa en vivo**: la composición HyperFrames se carga escalada al formato (9:16, 1:1…) y se controla con play/pausa y una barra para recorrer la línea de tiempo GSAP.
- **Contenido**: edita título, formato, tema, hook, guion y CTA; guarda datos o regenera la plantilla.
- **IA + skills**: elige skills del catálogo como pipeline y genera con Claude (mejorar, reconstruir, subtítulos karaoke o instrucción libre).
- **Render**: validar, snapshot, preview en navegador y render a mp4/webm/mov/gif; reproduce las salidas dentro de la app.
- **FFmpeg**: exportar por plataforma, subtítulos quemados, miniatura, música con ducking, recorte y reencuadre.
- **Skills / Doctor**: clonar repos, instalar/desinstalar skills y revisar dependencias. Todo comando largo se ve en el registro inferior y se puede cancelar.
- **🤖 Bot de Shorts**: crea, revisa y publica Shorts en YouTube (y Reels si conectas Meta). Incluye:
  - **Guía IA**: propone un plan de reels con fecha y hora a partir de las estadísticas del canal.
  - **Cola por picos de audiencia**: cada video sale cuando el anterior ya pasó su pico.
  - **Publicación programada**.
  - **Botón ⏻ Activar / ⏸ Pausar bot**: con la app abierta, el bot trabaja y publica solo. Windows no suspende la app, y un vigilante revisa cada 2 min que el ciclo siga vivo, cancela tareas colgadas y devuelve a su lugar las subidas que quedaron a medias.
- **🎙 Voz**: ElevenLabs (rotación entre varias claves), Edge TTS, Kokoro local o tu voz clonada en VoiceStudio. Con `eleven_v3` cada frase lleva su emoción (curiosidad, asombro, seriedad, calidez), y la animación se sincroniza con la voz palabra por palabra.
- **🎙 Voz clonada con VoiceStudio**: si tienes [VoiceStudio](https://github.com/hyqskevin/VoiceStudio) abierto en esta PC, tus perfiles aparecen en la lista de voces como «· VoiceStudio» y leen el guion sin claves ni nube. ReelForge no incluye VoiceStudio: le habla por su API local (`localhost:3900`, o la que indiques en `VOICESTUDIO_URL`). Si está cerrado, se usa la siguiente voz. Para **clonar tu voz** no tienes que salir de ReelForge: en 🎙 Voz › «🧬 Clonar mi voz» lees el texto de muestra y grabas (o eliges una toma o subes un audio), y ReelForge crea el perfil en VoiceStudio; ahí mismo lo pruebas o lo borras. La guía está en la skill propia `voz-clonada`.
- **🎙 Voz › tu propia voz** (pestaña Voz de cada proyecto):
  - **Teleprompter con el video**: lees el texto sobre tu animación mientras grabas. Cada avance deja una marca, y las escenas y los subtítulos siguen tu ritmo.
  - **✨ Mejorar mi voz con IA**, siempre sobre una copia: la app mide la toma (ruido, graves, claridad, eses, volumen), la IA que elegiste en 🧠 IA decide los arreglos con la skill `voz-estudio`, se aplican en esta PC y la IA revisa el antes y el después. Te explica qué cambió. Puede hacerse sola al terminar cada toma.
    - El ruido lo quita DeepFilterNet3, incluido en la app: gratis, sin Python y sin subir tu voz. A la IA sólo le llegan las mediciones y el guion.
    - Si la IA tarda demasiado o no responde, se usan criterios fijos y la app lo avisa.
    - Las reglas están en `src/skills-propias/voz-estudio/SKILL.md` y puedes editarlas.
  - **✨ Con ElevenLabs**: ElevenLabs aísla la voz y la IA decide el resto. Usa las claves que ya tengas en Configuración › Voz y gasta créditos de tu cuenta.
  - **A/B**: escuchas la original y la mejorada, y eliges con «Usar en el reel». El resultado es automático: escúchalo antes de usarlo.
  - Para quitar eco (WPE) hay un motor opcional que se instala con un botón, que antes muestra lo que va a descargar. Necesita Python 3.9 o posterior.
- **🎨 54 estilos de animación** en 8 grupos, con vista previa en movimiento: cine, 3D, papel, dibujo a mano, cómic, píxel, retro, ciencia, datos y más.
  - Cada estilo define fondo, tipografía, ilustración, entradas y subtítulos, e indica a Claude qué skills del catálogo usar.
  - **⚡ Aplicar estilo ahora** redibuja el reel con las mismas escenas, sin gastar IA. **↩ Animación anterior** lo deshace.
- **🧠 IA generativa**: Claude Code, FreeLLMAPI o tu propio servidor, Claude con clave API, o ChatGPT con clave API.
  - Con clave API: pégala y toca **🔌 Conectar**. La app la comprueba, la guarda en `llm.json` de esta PC y muestra tus modelos. El chat del proyecto sigue usando Claude Code.
- **FreeLLMAPI**: la tarjeta muestra cuatro pasos (instalado, servidor encendido, conectado con ReelForge, proveedores con modelos) y el botón **⚡ Dejar listo FreeLLMAPI** hace todo solo:
  - Descarga la app de escritorio desde su GitHub oficial y la verifica con su huella SHA-256.
  - La instala para tu usuario y la enciende.
  - Configura ReelForge con su dirección local (`127.0.0.1`) y su clave propia.
  - Si está apagada al abrir ReelForge o cuando hace falta, ReelForge la enciende sola.
  - Si todavía no tiene claves de proveedores, abre su panel: **🔑 Agregar claves de proveedores** te lleva ahí y **🔌 Probar conexión** cuenta los modelos disponibles.
  - **⚡ Potencia**:
    - Elige cómo se arma la animación. **Escenas** es lo recomendado: la IA planea, ReelForge dibuja. **Libre** deja que la IA escriba todo el HTML.
    - Fija la potencia: rápida, alta o máxima, según cuántas revisiones de dirección se hacen.
    - Define el texto del botón final y la espera máxima por respuesta.
    - **⚡ Máxima potencia** elige solo los modelos más fuertes que tu servidor tenga disponibles y activa el agente.
  - **✳ Agente Claude · Opus (fusion)**, activado por defecto con FreeLLMAPI:
    - Guiones, ideas, storyboard y textos los escriben varios modelos a la vez y un juez une lo mejor. Las correcciones usan un solo modelo.
    - Es el equivalente de FreeLLMAPI, no el Opus de Anthropic, que sólo participa si agregas tu clave de Claude al servidor.
    - Tarda más y gasta unas 4 peticiones por respuesta. Si falla, ReelForge sigue con tus modelos de siempre. Se apaga en 🧠 IA.
  - **Skill propia `escenas-freellmapi`** (en 🧩 Skills › ReelForge · skills propias):
    - Pide a la IA un storyboard por frase y lo dibuja con escenas de tipo hook, dato con contador, comparación con barras, lista, proceso, aviso de salud y cierre.
    - Las escenas tienen ilustraciones que se trazan solas, subtítulos karaoke sincronizados con la voz y fondos en movimiento.
    - Sus reglas de dirección están en `src/skills-propias/escenas-freellmapi/SKILL.md` y se pueden editar.
- **🎬 Rehacer animación** (en 🤖 Bot): rehace un borrador, un video fallido o uno descartado con el motor actual. Conserva el mismo texto y la misma voz, y el video queda como borrador sin publicar.
- **🔗 Redes**: conexión con YouTube y Meta. Los tokens se guardan cifrados con tu cuenta de Windows (DPAPI) en tu carpeta de usuario, nunca en el proyecto ni en el repo.

### CLI sin TUI

```bash
reelforge new --title "Cómo crecer" --preset shorts --hook "Deja de publicar sin esto" --script "Uno. Dos." --duration 20
reelforge render ~/ReelForge/projects/como-crecer --quality looks
reelforge generate ~/ReelForge/projects/como-crecer --mode rebuild --skills papercut-explainer
reelforge skills list | install <nombre|all> | uninstall <nombre|all>
```

## Conectar el celular (ReelForge Móvil)
1. En la pestaña de FreeLLMAPI toca **📱 Conectar celular**. Se enciende un relevo en tu Wi-Fi (puerto 31416) y aparece un QR con un código de 6 dígitos.
2. En la app [ReelForge Móvil](https://github.com/humanx123/reelforge-mobile) ve a **Ajustes › Conectar con mi PC** y escanea el QR, busca la PC por Wi-Fi o escribe la dirección y el código.
3. El celular recibe solo la dirección y la clave. El código sirve una vez y vence en 10 minutos; el relevo sólo deja pasar `/v1` y las rutas de voz de ReelForge, siempre con la clave de FreeLLMAPI.
4. **Voz de tu PC en el celular**: con VoiceStudio abierto en la PC, la app móvil muestra «🎙 Voz de mi PC (VoiceStudio)» en el paso de voz. La PC lee el guion con tu voz y el teléfono recibe el MP3.

### Usar la página web con esta PC
1. Toca **📱 Conectar celular** para encender el relevo. Debajo, en **Para la página web**, copia la **IP** y la **clave**.
2. Abre <https://humanx123.github.io/reelforge-mobile/> en Chrome o Edge 142 o más nuevo, ve a **Ajustes › IP y clave API** y pégalas. Cuando el navegador pregunte por tu red local, toca **Permitir**.

La clave da acceso a tu FreeLLMAPI: no la compartas.

## 🎬 Video largo para YouTube

Videos de 10 a 30 minutos en 16:9, por capítulos, en la vista **🎬 Video largo**:

- **Chat por capas**: cuéntale tu idea y la IA arma el video paso a paso (idea → índice → fuentes → capítulos → estilo → video). Puedes pedir cambios como «reescribe el capítulo 3 más corto».
- **Figuras reales**: figuras de artículos de acceso abierto (Europe PMC, CC BY, con su DOI) e imágenes de Wikimedia Commons con licencia libre. El autor y la licencia salen en pantalla, y el enlace queda en la descripción. Cada imagen se descarga y se comprueba; si una fuente pide verificación, prueba la otra.
- **Esquemas animados**: la IA dibuja ilustraciones SVG que se trazan en pantalla al ritmo de la frase.
- **Agente de fusión**: con FreeLLMAPI, el guion y el chat usan varios modelos a la vez y se quedan con la mejor respuesta.
- **Guion con IA**: primero el índice, luego cada capítulo con su presupuesto de palabras. Si pegas DOI, sólo usa ésas; todas las fuentes se comprueban en Crossref.
- **Animación**: una cámara recorre un tablero con un protagonista por frase. Las palabras entran en cascada, el fondo tiene paralaje cuando viaja la cámara, hay una cortinilla entre capítulos y subtítulos palabra por palabra.
- **8 estilos**: Pizarra, Plano técnico, Noche, Papel, Microscopio, Laboratorio, Neón y Documental.
- **Estilos de animación de los reels**: los mismos 54 estilos de los Shorts (Pizarra de gis, Crayón, Tipografía cinética, Neón, Planetas…) con su fondo animado, letra y transiciones, y los mismos elementos visuales para la IA.
- **Tu voz**: un teleprompter frase por frase (barra espaciadora para grabar). Las tomas se pueden mejorar con IA con el mismo motor de 🎙 Voz. Las frases sin grabar usan la voz sintética.
- **Edición en HyperFrames**: abre cualquier capítulo en el estudio, edítalo, y ReelForge respeta tu edición al volver a generar.
- **Salida**: volumen a -14 LUFS, descripción con capítulos y fuentes, subtítulos `.srt`, miniatura y una revisión de calidad antes de subir a YouTube (siempre eliges la visibilidad).

Técnicas adaptadas (MIT) de Leonxlnx/cinetic, Moh4696/cinematic-skill, doorlessai/explainer-video y petergyang/video-explainer.

## Skills integradas

Cualquiera de sus skills puede entrar en el *pipeline* de un proyecto; Claude lee su `SKILL.md` y la aplica sobre `index.html`.

| Repo | Aporta |
| --- | --- |
| nexu-io/openmotion | base del flujo HTML→video y sus skills de motion |
| 0xS4N4TG/papercut-explainer | explicadores estilo papel recortado |
| haiderfarooq3/paper-reel | reels estilo papel |
| Sunwood-ai-labs/hyperframes-motion-reel-skill | reels de motion en HyperFrames |
| artemnovitckii/claude-animation-skills | principios de animación |
| artemnovitckii/claude-editing-skills | edición |
| nateherkai/herk-edit-kit | kit de edición |
| kurbaitaev/ghost-editor | editor de cortes |
| edenfunf/reelmimic | imitar la estructura de un reel de referencia |
| rediumvex/viral-hooks-skill | base de hooks del asistente |
| LemonFace0309/charles-skills | skills de contenido |
| mrpaidsocial/mrpaidsocial-video-editor-agent | edición para paid social |
| Maartenlouis/remotion-ads | anuncios con Remotion |
| Chamanrajragu/purffle-shorts | shorts |
| tuzhechen2005/opus-video-skills | skills de video generales |

## Estructura de un proyecto

```
~/ReelForge/projects/<slug>/
  index.html        composición raíz (data-composition-id="main", timeline GSAP pausada)
  reelforge.json    título, hook, guion, CTA, preset, tema, pipeline de skills
  hyperframes.json  config de HyperFrames
  CLAUDE.md         reglas para Claude al editar
  assets/           gsap.min.js y medios
  compositions/     sub-composiciones
  renders/          salidas
```

Variables: `REELFORGE_HOME` (por defecto `~/ReelForge`), `REELFORGE_REPOS` (`~/.reelforge/repos`), `REELFORGE_SKILLS_DIR` (`~/.claude/skills`).

## Créditos de la mejora de voz
- [voice-enhance-skill](https://github.com/kajisho5/voice-enhance-skill) 1.1.1, de kajisho5 (MIT), y su dependencia ffmpeg-skill.
- [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet) 0.5.6, de Hendrik Schröter (MIT o Apache-2.0).
- `src/voicelab/df.wasm` y `dfn3.bin` son DeepFilterNet3 compilado a WebAssembly desde su código oficial, con los umbrales ajustados para no tocar una voz que ya viene limpia.

## VoiceStudio
[VoiceStudio](https://github.com/hyqskevin/VoiceStudio), de hyqskevin, es AGPL-3.0 y su modelo por defecto (OmniVoice) tiene pesos de uso no comercial. ReelForge no lo incluye, copia ni modifica: sólo usa su API local cuando tú lo instalas y lo abres. Clona sólo tu voz o la de quien te dé permiso, y revisa la licencia del modelo antes de vender reels con esa voz.

## Tests

```bash
npm test
```
