// Animation styles and on-screen elements a reel can use. The style and elements are written into the
// project (reelforge.json) and into the brief sent to Claude when it generates or suggests a composition.

// `skills` are the catalog skills whose art direction each style follows. ReelForge's own drawing of a style lives
// in looks.mjs; the skills are read by the engines that write the HTML themselves (Claude and "libre").
export const STYLES = {
  // Motion
  limpio: { group: 'Motion', label: 'Motion limpio', desc: 'Tipografía grande, transiciones suaves y fondo sólido. Por defecto.', skills: ['motion-graphics'] },
  kinetic: { group: 'Motion', label: 'Tipografía cinética', desc: 'Palabras enormes que golpean la pantalla al ritmo de la voz, con cortes secos.', skills: ['kinetic-reel'] },
  showreel: { group: 'Motion', label: 'Showreel de estudio', desc: 'Formas de color, barridos y ritmo de demo de estudio de motion.', skills: ['motion-showreel', 'hyperframes-motion-reel'] },
  suizo: { group: 'Motion', label: 'Cartel suizo', desc: 'Retícula, rojo, negro y blanco, letra grotesca y mucho aire.', skills: ['frontend-design', 'charles-create-posters'] },
  camara: { group: 'Motion', label: 'Cámara que viaja', desc: 'La cámara se lanza hacia cada idea y la curva de velocidad se corta en el cambio.', skills: ['cut-the-curve'] },
  dan: { group: 'Motion', label: 'Líneas que crecen', desc: 'Un punto blanco que se ramifica en líneas finas; una frase cambia.', skills: ['dan-koe'] },
  linea: { group: 'Motion', label: 'Línea minimalista B/N', desc: 'Líneas finas blancas sobre negro, un punto que se mueve, texto mínimo.', skills: ['minimalistic-graphics'] },
  iconos: { group: 'Motion', label: 'Íconos que siguen al texto', desc: 'Cada palabra clave del guion dispara un ícono justo cuando se dice, y se retira al cambiar de idea.', skills: ['visual-notes'] },
  figuras: { group: 'Motion', label: 'Figuras que se adaptan', desc: 'Una figura central cambia de forma y color según el contenido de cada escena.', skills: ['shape-shift'] },
  mosaico: { group: 'Motion', label: 'Piezas que se ensamblan', desc: 'Formas geométricas que se encajan para formar la escena y se desarman para la siguiente.', skills: ['motion-graphics'] },
  // Dibujo
  anime: { group: 'Dibujo', label: 'Anime cel-shaded', desc: 'Personaje con línea gruesa, reacciones cómicas y líneas de velocidad.', skills: ['anime-cel'] },
  crayon: { group: 'Dibujo', label: 'Crayón / libro infantil', desc: 'Trazos de crayón sobre papel crema, bordes irregulares y letra a mano.', skills: ['crayon-storybook'] },
  stick: { group: 'Dibujo', label: 'Stick figure', desc: 'Monitos de palitos dibujados a mano que actúan cada idea.', skills: ['stick-figure'] },
  pizarra: { group: 'Dibujo', label: 'Pizarra de gis', desc: 'Gis sobre pizarrón verde: cada dibujo se escribe trazo a trazo.', skills: ['whiteboard'] },
  marcador: { group: 'Dibujo', label: 'Pizarrón blanco', desc: 'Marcador negro y rojo sobre blanco, con la idea encerrada en un círculo.', skills: ['whiteboard'] },
  garabatos: { group: 'Dibujo', label: 'Garabatos en vivo', desc: 'Dibujos a mano alzada que se trazan sobre la pantalla y rodean la idea clave.', skills: ['visual-notes'] },
  acuarela: { group: 'Dibujo', label: 'Acuarela pintada', desc: 'Manchas de pigmento que se expanden sobre papel, con bordes húmedos.', skills: ['painted-animation'] },
  comic: { group: 'Dibujo', label: 'Viñeta de cómic', desc: 'Trama de puntos, estallidos, tinta negra y letras de impacto.', skills: ['anime-cel'] },
  libreta: { group: 'Dibujo', label: 'Libreta de apuntes', desc: 'Hoja rayada con recortes pegados con cinta y notas a mano.', skills: ['picture-stack'] },
  reaccion: { group: 'Dibujo', label: 'Personaje reactivo', desc: 'Un personaje reacciona al texto con gestos de sorpresa, duda, enojo o alegría.', skills: ['charles-explainers-assets'] },
  // Papel
  papel: { group: 'Papel', label: 'Recorte de papel', desc: 'Capas de papel recortado con sombras suaves y movimiento por capas.', skills: ['paper-cutout', 'paper-reel'] },
  carton: { group: 'Papel', label: 'Cartón stop-motion', desc: 'Cartón y papel kraft movidos a pocos cuadros por segundo, como animado a mano.', skills: ['paper-cutout', 'papercut-build'] },
  collage: { group: 'Papel', label: 'Collage editorial', desc: 'Recortes de revista, cinta adhesiva y bloques de color.', skills: ['scene-switch', 'picture-stack'] },
  origami: { group: 'Papel', label: 'Origami', desc: 'Papel doblado en facetas que se abre y se pliega entre ideas.', skills: ['paper-cutout'] },
  // Retro
  pixel: { group: 'Retro', label: 'Pixel art', desc: 'Paisaje de 16 bits por capas, paleta limitada y monedas que se acumulan.', skills: ['pixel-art'] },
  arcade: { group: 'Retro', label: 'Arcade de los 80', desc: 'Pantalla negra, letras de consola y colores de máquina recreativa.', skills: ['charles-arcade-assets'] },
  bloques: { group: 'Retro', label: 'Bloques (voxel)', desc: 'Mundo de cubos que caen y se apilan, con texturas de píxel.', skills: ['minecraft'] },
  vhs: { group: 'Retro', label: 'Cinta VHS', desc: 'Líneas de barrido, color corrido y saltos de cinta.', skills: ['motion-graphics'] },
  terminal: { group: 'Retro', label: 'Terminal de código', desc: 'Fósforo verde, lluvia de caracteres y texto de consola.', skills: ['motion-graphics'] },
  synthwave: { group: 'Retro', label: 'Synthwave', desc: 'Sol de atardecer, rejilla en fuga y cromo rosa.', skills: ['motion-showreel'] },
  lowpoly: { group: 'Retro', label: 'Low poly 3D', desc: 'Paisaje facetado con luz direccional y volumen.', skills: ['low-poly'] },
  // 3D
  explotada: { group: '3D', label: 'Vista explotada', desc: 'El concepto se separa en capas flotantes con marcas técnicas.', skills: ['breakdown'] },
  cine3d: { group: '3D', label: '3D cinematográfico', desc: 'Volumen metálico con luz de borde, fondo oscuro y cámara orbital.', skills: ['charles-3d-explainers'] },
  caricatura3d: { group: '3D', label: 'Caricatura 3D', desc: 'Personaje de volumen brillante con gestos exagerados, tipo "¿qué pasaría si…?".', skills: ['zach-3d-films', 'zach-d-films'] },
  producto: { group: '3D', label: 'Película de producto', desc: 'Pedestal, reflejo que barre y tipografía fina de anuncio premium.', skills: ['blender-product-film', 'product-launch-video'] },
  isometrico: { group: '3D', label: 'Isométrico', desc: 'Cubos isométricos que construyen una maqueta mientras avanza la idea.', skills: ['charles-3d-explainers'] },
  arcilla: { group: '3D', label: 'Plastilina', desc: 'Formas blandas de plastilina con colores pastel y rebote.', skills: ['paper-cutout'] },
  vidrio: { group: '3D', label: 'Vidrio esmerilado', desc: 'Paneles translúcidos sobre luces de color que se mueven.', skills: ['frontend-design'] },
  // Ciencia
  planetas: { group: 'Ciencia', label: 'Planetas (Kurzgesagt)', desc: 'Vector plano espacial, planetas con sombra lateral y etiquetas redondeadas.', skills: ['kurzgesagt'] },
  microscopio: { group: 'Ciencia', label: 'Bajo el microscopio', desc: 'Células que flotan y se dividen dentro del ocular.', skills: ['kurzgesagt'] },
  plano: { group: 'Ciencia', label: 'Plano técnico', desc: 'Plano azul con cotas y piezas que se dibujan línea por línea.', skills: ['breakdown'] },
  anatomia: { group: 'Ciencia', label: 'Lámina antigua', desc: 'Grabado científico en papel viejo, con números y tinta.', skills: ['painted-animation'] },
  holograma: { group: 'Ciencia', label: 'Holograma', desc: 'Interfaz de ciencia ficción: anillos, barrido de luz y datos.', skills: ['charles-3d-explainers'] },
  // Datos
  mapa: { group: 'Datos', label: 'Mapa y ruta', desc: 'Mapa limpio con una ruta que se dibuja y un pin que cae.', skills: ['map-route'] },
  grafica: { group: 'Datos', label: 'Gráfica de crecimiento', desc: 'Línea que se dibuja y un número que sube hasta su valor final.', skills: ['graph'] },
  ranking: { group: 'Datos', label: 'Ranking', desc: 'Podio con luces y cada idea numerada.', skills: ['ranking-list'] },
  noticiero: { group: 'Datos', label: 'Noticiero', desc: 'Cintillo rojo, globo giratorio y titulares de última hora.', skills: ['explainer'] },
  tablero: { group: 'Datos', label: 'Tablero de datos', desc: 'Panel oscuro con tarjetas, barras y anillos que se llenan.', skills: ['graph'] },
  // Efectos
  neon: { group: 'Efectos', label: 'Neón', desc: 'Tubos de neón que parpadean al encender y circuitos.', skills: ['motion-graphics'] },
  glitch: { group: 'Efectos', label: 'Glitch', desc: 'Separación de color, saltos y bloques de error.', skills: ['seam-craft'] },
  fluido: { group: 'Efectos', label: 'Fluido', desc: 'Gradientes líquidos y una forma orgánica que respira.', skills: ['hyperframes-creative'] },
  generativo: { group: 'Efectos', label: 'Arte generativo', desc: 'Miles de líneas de flujo que crecen con un patrón único por reel.', skills: ['hyperframes-creative'] },
  semitono: { group: 'Efectos', label: 'Semitono / riso', desc: 'Impresión de dos tintas, trama de puntos y registro corrido.', skills: ['charles-create-posters'] },
  documental: { group: 'Efectos', label: 'Cine documental', desc: 'Película vieja con perforaciones, grano y letra con serifa.', skills: ['storytelling'] },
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

// Catalog skills of the project's style that are on disk and not already in its pipeline (first match per name).
export function styleSkills(meta, all, available = () => true) {
  const have = new Set((meta.pipeline || []).map((id) => String(id).split('/').pop()));
  return (STYLES[meta.style]?.skills || [])
    .filter((n) => !have.has(n))
    .map((n) => all.find((s) => s.name === n && available(s)))
    .filter(Boolean);
}
