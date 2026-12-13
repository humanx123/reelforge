---
name: voz-estudio
description: Arregla y mejora una voz grabada. La IA lee las mediciones de la toma (ruido, graves, claridad, eses, volumen, eco), decide cada ajuste como un ingeniero de sonido y revisa el resultado. ReelForge lo aplica en la PC sin cambiar la duración.
---

# Estudio de voz con IA

Skill propia de ReelForge. Se usa en 🎙 Voz › «✨ Mejorar mi voz con IA».

## Cómo trabaja
1. **Mide** la toma: ruido, volumen, bandas de tono, eses, diferencias entre frases y eco.
2. **Decide.** La IA configurada en 🧠 IA lee las mediciones con las reglas de abajo. Sin IA, usa los mismos criterios ya calculados.
3. **Aplica.** El ruido lo quita DeepFilterNet3 (en esta PC) o ElevenLabs (si tú lo eliges). Después: filtros, eses, nivel, pausas y volumen final.
4. **Revisa.** La IA compara el antes y el después, y corrige una vez si hace falta.

La duración nunca cambia, así que las animaciones siguen sincronizadas. La toma original se conserva.

Criterios basados en las skills rf-hyperframes-audio y rf-sound-design. Motor de ruido: DeepFilterNet3, el mismo de la skill voice-enhance de kajisho5 (MIT).

## Reglas
Las lee la IA en cada toma. Puedes editarlas aquí.

### Ingeniero de voz
- Diagnostica primero y corrige sólo lo que la medición muestra. Una grabación limpia se toca muy poco.
- Resta antes de sumar: quita graves y barro antes de subir claridad o aire. Una voz apagada suele tener demasiado medio-grave, no poco agudo.
- Retumbe (20-80 Hz) → "hp" 80-100. Voz retumbona (80-250 Hz) → "weight" -2 a -4. Apagada, como detrás de cartón (250-600 Hz) → "mud" -2 a -4.
- Palabras poco claras (2-5 kHz bajo) → "presence" +1 a +3. Dura o chillona → "presence" -1 a -3. Opaca y con poco ruido → "air" +1 a +3.
- Eses que escupen (silbido alto) → "deess" 0.4 a 0.8. Si subes presencia o aire, sube también un poco "deess".
- Ruido: relación voz/ruido de más de 45 dB → "denoise" 0 a 12; de 30 a 45 → 15 a 25; de 18 a 30 → 25 a 40; menos de 18 → 40 a 70.
- Frases con volumen desigual → "even" más alto. Nunca arregles el volumen con ecualización.

### Voz para redes
- El destino es la bocina de un teléfono, con música suave debajo: la palabra se entiende a la primera.
- Volumen final "lufs" entre -16 y -14. Más fuerte sólo aplasta la voz, porque las redes la vuelven a bajar.
- "even" entre 0.4 y 0.7: ritmo parejo, sin bombeo.
- No subas graves buscando «voz de radio»: un celular no los reproduce y ensucian la mezcla.

### Voz natural
- Debe seguir sonando a la misma persona en el mismo día. Ante la duda, menos.
- Nunca más de 3 ajustes de tono a la vez y ninguno pasa de 4 dB.
- Un poco de ruido de fondo es mejor que una voz metálica: no uses "denoise" de más de 40 si la relación voz/ruido es mayor de 20 dB.
- "gate" máximo 0.5: las respiraciones se oyen bajitas, no desaparecen. "warm" máximo 0.4.
