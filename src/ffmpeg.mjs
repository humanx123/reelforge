import { runStreaming } from './run.mjs';

// Pure argument builders (testable) + a single runner. Every builder returns argv for ffmpeg, never a shell string.

export function trimArgs(input, output, { start = 0, end }) {
  const a = ['-y', '-ss', String(start)];
  if (end != null) a.push('-to', String(end));
  return [...a, '-i', input, '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-c:a', 'aac', output];
}

export function musicArgs(input, music, output, { volume = 0.25, duck = false, fade = 1.5, duration } = {}) {
  const fadeOut = duration ? `,afade=t=out:st=${Math.max(duration - fade, 0)}:d=${fade}` : '';
  const bed = `[1:a]volume=${volume},afade=t=in:d=${fade}${fadeOut}[bed]`;
  const filter = duck
    ? `${bed};[0:a]asplit[voice][key];[bed][key]sidechaincompress=threshold=0.05:ratio=8:attack=20:release=300[ducked];[voice][ducked]amix=inputs=2:duration=first:normalize=0[a]`
    : `${bed};[bed]anull[a]`;
  return ['-y', '-i', input, '-stream_loop', '-1', '-i', music, '-filter_complex', filter, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', output];
}

// libavfilter needs ':' and '\' escaped inside the subtitles= path, which bites on Windows drive letters.
export function filterPath(p) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export function subtitleArgs(input, srt, output, { fontSize = 18, color = '&H00FFFFFF', outline = 3, marginV = 260 } = {}) {
  const style = `FontName=Arial,FontSize=${fontSize},Bold=1,PrimaryColour=${color},OutlineColour=&H00000000,BorderStyle=1,Outline=${outline},Alignment=2,MarginV=${marginV}`;
  return ['-y', '-i', input, '-vf', `subtitles='${filterPath(srt)}':force_style='${style}'`, '-c:v', 'libx264', '-crf', '18', '-c:a', 'copy', output];
}

export function reframeArgs(input, output, { width = 1080, height = 1920 } = {}) {
  const filter = `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=30:5[bg];[0:v]scale=${width}:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]`;
  return ['-y', '-i', input, '-filter_complex', filter, '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-crf', '18', '-c:a', 'aac', output];
}

export function thumbnailArgs(input, output, { at = 1 } = {}) {
  return ['-y', '-ss', String(at), '-i', input, '-frames:v', '1', '-q:v', '2', output];
}

export const EXPORTS = {
  instagram: { label: 'Instagram Reels (H.264, 8 Mbps)', vb: '8M', maxrate: '10M', ar: 48000 },
  youtube: { label: 'YouTube Shorts (H.264, 12 Mbps)', vb: '12M', maxrate: '16M', ar: 48000 },
  tiktok: { label: 'TikTok (H.264, 6 Mbps)', vb: '6M', maxrate: '8M', ar: 44100 },
};

export function exportArgs(input, output, platform = 'instagram') {
  const p = EXPORTS[platform] ?? EXPORTS.instagram;
  return ['-y', '-i', input, '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-b:v', p.vb, '-maxrate', p.maxrate, '-bufsize', p.maxrate,
    '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', String(p.ar), '-movflags', '+faststart', output];
}

// What the networks ask for: H.264 4:2:0 with AAC 48 kHz stereo in an mp4. The picture is only re-encoded if needed.
export function publishArgs(input, output, { copyVideo = true, hasAudio = true } = {}) {
  return ['-y', '-i', input, '-map', '0:v:0', ...(hasAudio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : []),
    ...(copyVideo ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p']), '-movflags', '+faststart', output];
}

export function concatList(files) {
  return files.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n';
}

export const ffmpeg = (args, onLine) => runStreaming('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-stats', ...args], { onLine });

// Post-render edit: overlays an image and/or a text line on a finished render. Positions are fractions of the
// frame (0 = left/top, 1 = right/bottom). `move` is 'none', 'fade' or 'slide' (image only).
export function editArgs(input, output, { image, imgX = 0.5, imgY = 0.5, imgWidth = 0.4, imgStart = 0, imgDur = 3, move = 'none',
  text, textFile, textY = 0.8, textSize = 64, textColor = 'white', textStart = 0, textDur = 3, font = 'C:/Windows/Fonts/arial.ttf' } = {}) {
  const args = ['-y', '-i', input];
  const parts = [];
  let last = '[0:v]';
  let idx = 1;
  if (image) {
    args.push('-loop', '1', '-i', image);
    const end = imgStart + imgDur;
    const fade = move === 'fade' ? `,fade=t=in:st=${imgStart}:d=0.5:alpha=1` : '';
    parts.push(`[${idx}:v]scale=${Math.round(imgWidth * 1080)}:-2,format=rgba${fade}[img${idx}]`);
    const x = `(W-w)*${imgX}`;
    const yBase = `(H-h)*${imgY}`;
    const y = move === 'slide' ? `${yBase}+max(0,(1-(t-${imgStart})/0.6))*H*0.25` : yBase;
    parts.push(`${last}[img${idx}]overlay=x=${x}:y='${y}':enable='between(t,${imgStart},${end})':shortest=1[v${idx}]`);
    last = `[v${idx}]`;
    idx++;
  }
  if (text || textFile) {
    const clean = String(text || '').replace(/['\:%]/g, '');
    const src = textFile ? `textfile='${filterPath(textFile)}'` : `text='${clean}'`;
    const end = textStart + textDur;
    parts.push(`${last}drawtext=${src}:fontfile='${filterPath(font)}':fontsize=${textSize}:fontcolor=${textColor}:x=(w-text_w)/2:y=(h-text_h)*${textY}:box=1:boxcolor=black@0.5:boxborderw=14:enable='between(t,${textStart},${end})'[vt]`);
    last = '[vt]';
  }
  if (!parts.length) return null;
  args.push('-filter_complex', parts.join(';'), '-map', last, '-map', '0:a?', '-c:v', 'libx264', '-crf', '18', '-c:a', 'copy', output);
  return args;
}

// Mixes a narration into a finished video. Picture and length stay as they are; the video's own music and effects
// are kept and go down while the voice speaks.
// `soundtrack` (music and effects already made to fit the voice) is laid under it at its own level.
export function narrateArgs(video, audio, output, { hasAudio = false, duration, soundtrack = null } = {}) {
  const fmt = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
  const voice = `[1:a]loudnorm=I=-16:TP=-1.5,${fmt},apad`;
  const st = soundtrack ? `;[2:a]${fmt},volume=0.9,apad[st]` : '';
  const mixed = (inputs, n) => soundtrack ? `${inputs}[st]amix=inputs=${n + 1}:normalize=0,alimiter=limit=0.85:level=0[a]` : `${inputs}amix=inputs=${n}:normalize=0,alimiter=limit=0.85:level=0[a]`;
  const filter = hasAudio
    ? `${voice},asplit[voice][key];[0:a]${fmt},apad[bed];[bed][key]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=350[low]${st};${mixed('[low][voice]', 2)}`
    : soundtrack ? `${voice}[voice]${st};${mixed('[voice]', 1)}` : `${voice}[a]`;
  return ['-y', '-i', video, '-i', audio, ...(soundtrack ? ['-i', soundtrack] : []), '-filter_complex', filter, '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
    ...(duration ? ['-t', String(duration)] : ['-shortest']), output];
}

// True when the composition already carries its own narration (<audio id="vo">, assets/voz.mp3...), so it is not added twice.
export function hasOwnVoice(html) {
  const tags = html.replace(/<!--[\s\S]*?-->/g, '').match(/<audio\b[^>]*>/gi) || [];
  return tags.some((t) => [...t.matchAll(/\s(?:id|src)\s*=\s*["']([^"']*)["']/gi)]
    .some((m) => /^(vo|voz|voice|voiceover|narration|narracion|narrador)(?![a-z])/i.test(m[1].split('/').pop())));
}
