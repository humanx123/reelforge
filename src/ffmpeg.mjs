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

// Mixes a narration track into a finished video. The video keeps its picture; the voice replaces the audio.
export function narrateArgs(video, audio, output) {
  return ['-y', '-i', video, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', output];
}
