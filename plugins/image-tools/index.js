// Image tools: resized and converted copies, made inside FilePilot (the
// images never leave your computer). The originals are never changed.

FilePilotAPI.registerSetting('webSize', { label: 'Web-sized copies: longest side in pixels', type: 'number', default: 1600 });
FilePilotAPI.registerSetting('thumbSize', { label: 'Thumbnails: longest side in pixels', type: 'number', default: 400 });
FilePilotAPI.registerSetting('quality', { label: 'Quality of JPEG and WebP (1–100)', type: 'number', default: 82 });

const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** The name of the copy: photo.jpg + "-small" as webp → photo-small.webp. */
function copyPath(path, suffix, outType) {
  const ext = EXT[outType];
  const base = path.replace(/\.[^./\\]+$/, '');
  const out = `${base}${suffix || ''}.${ext}`;
  if (out.toLowerCase() === path.toLowerCase()) throw new Error('The copy would replace the original: add something to the name');
  return out;
}

/** Output type: "keep" keeps JPEG/PNG/WebP; GIF and BMP become PNG. */
function outputType(inType, format) {
  if (format && format !== 'keep') return `image/${format === 'jpg' ? 'jpeg' : format}`;
  return EXT[inType] ? inType : 'image/png';
}

/** Width and height that fit in the box, never larger than the original. */
function fit(w, h, maxW, maxH) {
  const scale = Math.min(1, maxW / w, maxH / h);
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

async function makeCopy(ctx, path, { maxW, maxH, format, quality, suffix }) {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    throw new Error('Images cannot be processed on this system (it has no OffscreenCanvas)');
  }
  const ext = (path.split('.').pop() || '').toLowerCase();
  const inType = TYPES[ext];
  if (!inType) throw new Error(`${path} is not a JPEG, PNG, WebP, GIF or BMP image`);
  const bytes = await ctx.readFile(path);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: inType }));
  const [w, h] = fit(bitmap.width, bitmap.height, maxW, maxH);
  const outType = outputType(inType, format);
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d');
  if (outType === 'image/jpeg') {
    // JPEG has no transparency: white behind it.
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
  }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const blob = await canvas.convertToBlob({ type: outType, quality: Math.min(1, Math.max(0.01, (Number(quality) || 82) / 100)) });
  const out = copyPath(path, suffix, outType);
  await ctx.writeFile(out, new Uint8Array(await blob.arrayBuffer()));
  return { out, w, h, before: bytes.length, after: blob.size };
}

const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const name = (p) => p.split(/[/\\]/).pop();

async function setting(key, fallback) {
  const v = Number(await FilePilotAPI.getSetting(key));
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

async function forFiles(ctx, options) {
  let before = 0;
  let after = 0;
  for (const f of ctx.files) {
    const r = await makeCopy(ctx, f.path, options);
    before += r.before;
    after += r.after;
    await ctx.log(`${name(f.path)} → ${name(r.out)} (${r.w}×${r.h}, ${kb(r.before)} → ${kb(r.after)})`);
  }
  return `${ctx.files.length} cop${ctx.files.length === 1 ? 'y' : 'ies'} made, ${kb(before)} → ${kb(after)}`;
}

FilePilotAPI.registerCommand('web-copies', async (ctx) => {
  const size = await setting('webSize', 1600);
  return forFiles(ctx, { maxW: size, maxH: size, format: 'keep', quality: await setting('quality', 82), suffix: '-web' });
});

FilePilotAPI.registerCommand('to-webp', async (ctx) =>
  forFiles(ctx, { maxW: 1e5, maxH: 1e5, format: 'webp', quality: await setting('quality', 82), suffix: '' })
);

FilePilotAPI.registerCommand('thumbnails', async (ctx) => {
  const size = await setting('thumbSize', 400);
  return forFiles(ctx, { maxW: size, maxH: size, format: 'keep', quality: await setting('quality', 82), suffix: '-thumb' });
});

FilePilotAPI.registerStep('resize', async (params, ctx) => {
  if (!params.file || !params.file.path) throw new Error('Choose the image');
  const r = await makeCopy(ctx, params.file.path, {
    maxW: Number(params.width) || 1600,
    maxH: Number(params.height) || 1600,
    format: params.format || 'webp',
    quality: params.quality,
    suffix: params.suffix ?? '-small',
  });
  return `${name(r.out)}: ${r.w}×${r.h}, ${kb(r.before)} → ${kb(r.after)}`;
});

if (typeof module !== 'undefined') module.exports = { copyPath, outputType, fit };
