// Animation styles and on-screen elements a reel can use. The style and elements are written into the
// project (reelforge.json) and into the brief sent to Claude when it generates or suggests a composition.

export const STYLES = {
  limpio: { label: 'Motion limpio', desc: 'Tipografía grande, transiciones suaves y fondo sólido. Por defecto.' },
  planetas: { label: 'Planetas (Kurzgesagt)', desc: 'Vector plano espacial, planetas con sombra lateral, etiquetas redondeadas.' },
  bloques: { label: 'Bloques (Minecraft)', desc: 'Voxel: piezas cúbicas que caen y se apilan, texturas de píxel.' },
  pixel: { label: 'Pixel art retro', desc: 'Sprites de 8 bits, paleta limitada, contadores y textos de consola.' },
  papel: { label: 'Recorte de papel', desc: 'Capas de papel recortado con sombras suaves y movimiento por capas.' },
  anime: { label: 'Anime cel-shaded', desc: 'Personajes con línea gruesa, reacciones cómicas, líneas de velocidad.' },
  crayon: { label: 'Crayón / libro infantil', desc: 'Trazos de crayón sobre papel crema, bordes irregulares y letra a mano.' },
  linea: { label: 'Línea minimalista B/N', desc: 'Líneas finas blancas sobre negro, un punto que se mueve, texto mínimo.' },
  dan: { label: 'Líneas que crecen', desc: 'Un punto blanco que se ramifica en líneas finas; una frase cambia.' },
  stick: { label: 'Stick figure', desc: 'Monitos de palitos dibujados a mano que actúan cada idea.' },
  pizarra: { label: 'Pizarra animada', desc: 'Dibujo que se escribe trazo a trazo sobre un fondo de pizarra.' },
  lowpoly: { label: 'Low poly 3D', desc: 'Formas geométricas facetadas con luz direccional y cámara lenta.' },
  mapa: { label: 'Mapa y ruta', desc: 'Mapa limpio con una ruta que se dibuja y un pin que cae.' },
  grafica: { label: 'Gráfica de crecimiento', desc: 'Línea que se dibuja y un número que sube hasta su valor final.' },
  ranking: { label: 'Ranking', desc: 'Lista numerada que entra de abajo hacia arriba, con el #1 destacado.' },
  neon: { label: 'Neón / cyber', desc: 'Brillo neón, glitch sutil, rejillas y acentos eléctricos.' },
  iconos: { label: 'Íconos que siguen al texto', desc: 'Cada palabra clave del guion dispara un ícono que aparece justo cuando se dice, y se retira al cambiar de idea.' },
  figuras: { label: 'Figuras que se adaptan', desc: 'Una figura central (persona, objeto o símbolo) cambia de forma, pose y color según el contenido de cada escena.' },
  garabatos: { label: 'Garabatos en vivo', desc: 'Dibujos a mano alzada que se trazan sobre la pantalla mientras suena la voz, rodeando las ideas clave.' },
  reaccion: { label: 'Personaje reactivo', desc: 'Un personaje dibujado reacciona al texto (sorpresa, duda, alegría) con gestos y expresiones según el tono de la frase.' },
  mosaico: { label: 'Piezas que se ensamblan', desc: 'Formas geométricas que se encajan para formar el concepto de la escena y se desarman para la siguiente.' },
};

export const ELEMENTS = {
  texto: { label: 'Texto animado', desc: 'Palabras que entran una a una sobre la voz.' },
  numero: { label: 'Número contador', desc: 'Cifra que sube hasta su valor final.' },
  grafica: { label: 'Gráfica', desc: 'Barras o línea que crecen.' },
  icono: { label: 'Íconos', desc: 'Pictogramas simples que aparecen con rebote.' },
  iconoPalabra: { label: 'Ícono por palabra clave', desc: 'Un ícono aparece cuando se dice su palabra clave y se adapta a su contexto.' },
  figuraEscena: { label: 'Figura por escena', desc: 'Una figura o dibujo que representa cada escena y cambia al cambiar el contenido.' },
  dibujoVivo: { label: 'Dibujo a mano alzada', desc: 'Trazos que se dibujan sobre la pantalla siguiendo el ritmo de la voz.' },
  flecha: { label: 'Flechas y conectores', desc: 'Señalan relaciones antes → después.' },
  tarjeta: { label: 'Tarjetas', desc: 'Paneles con título y dato.' },
  mapa: { label: 'Mapa / pin', desc: 'Ubicaciones y rutas.' },
  logo: { label: 'Logo / marca', desc: 'Lockup del usuario o marca al final.' },
  particulas: { label: 'Partículas', desc: 'Chispas, polvo o confeti de acento.' },
  transicion: { label: 'Transiciones marcadas', desc: 'Cortes con zoom o barrido entre ideas.' },
  subtitulos: { label: 'Subtítulos', desc: 'Texto de la voz sincronizado en pantalla.' },
  musica: { label: 'Pulso de música', desc: 'Elementos que laten al ritmo del audio.' },
};

const label = (table, keys) => keys.map((k) => table[k]?.label || k).join(', ');

// Brief added to the generation prompt so Claude builds the reel in the chosen style.
export function styleBrief(meta) {
  const style = STYLES[meta.style];
  const els = (meta.elements || []).filter((k) => ELEMENTS[k]);
  if (!style && !els.length) return '';
  return [
    style && `Estilo de animación: ${style.label}. ${style.desc}`,
    style && 'Los íconos, figuras y dibujos deben aparecer sincronizados con la palabra o frase que describen y adaptarse a su contenido; no son decoración fija.',
    els.length && `Elementos a incluir: ${label(ELEMENTS, els)}.`,
  ]
    .filter(Boolean)
    .join('\n') + '\n\n';
}

export const styleKeys = () => Object.keys(STYLES);
export const elementKeys = () => Object.keys(ELEMENTS);

// Creativity level: how far Claude may stray from the script with its own visual ideas.
export const CREATIVITY = {
  conservador: 'Creatividad conservadora: sigue el guion al pie de la letra; los íconos y figuras solo ilustran lo que se dice.',
  equilibrado: 'Creatividad equilibrada: añade transiciones y dibujos propios cuando refuercen una idea, sin cambiar el mensaje.',
  atrevido: 'Creatividad atrevida: propone metáforas visuales, composiciones y figuras originales; cuida que el mensaje siga claro.',
};
export function creativityBrief(level) {
  return CREATIVITY[level] ? CREATIVITY[level] + '\n\n' : '';
}
