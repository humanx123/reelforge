---
name: escenas-freellmapi
description: Convierte el guion de un Short en escenas animadas cuando la IA es FreeLLMAPI. La IA planea cada escena y su revisión; ReelForge la dibuja con ilustraciones que se trazan solas, contadores, comparaciones, listas, avisos, subtítulos karaoke sincronizados con la voz y un cierre fijo.
---

# Escenas animadas con FreeLLMAPI

Skill propia de ReelForge. Se usa sola cuando el motor de IA es FreeLLMAPI y en 🧠 IA › Potencia está elegido «Escenas».
Los modelos gratuitos escriben mal un HTML completo, pero planean bien un storyboard corto en JSON.
Por eso la IA sólo decide qué mostrar en cada frase, y ReelForge dibuja la escena con su kit propio (`src/scenes.mjs`, `src/icons.mjs`).

## Cómo trabaja
1. **Storyboard.** Una escena por frase: el hook, cada frase del guion y el cierre.
2. **Revisión de dirección.** La potencia decide cuántas pasadas hay:
   - Rápida: ninguna.
   - Alta: una.
   - Máxima: dos, y el fondo más rico.
3. **Dibujo.** Cada escena entra en el segundo exacto en que la voz empieza su frase.
4. **Control.** Corre lint y check de HyperFrames, y verifica que todo el guion esté en pantalla. El storyboard se guarda en `storyboard.json` del proyecto.

## Reglas de dirección
Las lee la IA en cada video. Puedes editarlas aquí.
- Una idea visual por escena. La ilustración tiene que entenderse sin sonido.
- Varía el tipo de escena. No repitas el mismo tipo dos veces seguidas si se puede evitar.
- **Números.** Si la frase trae un número o proporción, usa una escena «stat» con ese número tal cual. Nunca inventes cifras.
- **Contrastes.** Si la frase compara dos cosas, usa «compare». Si enumera, usa «list». Si es causa → efecto, usa «process».
- **Salud.** Riesgos, advertencias y límites del estudio (correlación ≠ causa, consulta médica) van en «warning».
- **Titular.** Máximo 4 palabras, en mayúsculas visuales. El subtítulo ya muestra la frase completa, así que el titular no la repite entera.
- **Keyword.** De 1 a 3 palabras copiadas literalmente de la frase: son las que se pintan en color en el subtítulo.
- **Icono.** Elige el más literal posible. Si ninguno encaja, usa uno neutro (atom, search, chart) antes que uno engañoso.
- **Tono.** Elige el que corresponda: «alerta» para riesgos, «positivo» para soluciones, «calma» para explicaciones, «asombro» para datos curiosos.

## Estilo del canal
- Todo centrado. El cierre es un botón con el texto de 🧠 IA › Potencia («Suscríbete para más ciencia viral») y la cuenta debajo.
- Si el proyecto tiene fuente, se muestra en pequeño en el cierre, pero la voz no la lee.
- Los colores salen del tema del proyecto. El acento marca las keywords, los contadores y el botón final.
