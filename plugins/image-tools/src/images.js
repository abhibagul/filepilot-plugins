// Image files: their types, sizes from their first bytes, the names of copies; measuring a list of them.

import { errorText, isStop } from '../../../shared/errors.js';

const TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
};
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const KIND = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/gif': 'GIF', 'image/bmp': 'BMP', 'image/avif': 'AVIF' };
/** Copies this plugin makes by default: not copied again when a whole folder is done. */
export const OUR_SUFFIXES = ['-web', '-thumb', '-small'];
/** Most images one run looks at. */
export const MAX_IMAGES = 5000;

export const name = (p) => String(p).split(/[/\\]/).pop();
export const typeOf = (path) => TYPES[(name(path).split('.').pop() || '').toLowerCase()] || null;
export const key = (p) => String(p).replace(/\\/g, '/').toLowerCase();

/** The name of the copy: photo.jpg + "-small" as WebP → photo-small.webp. */
export function copyPath(path, suffix, outType) {
  // Next to the original, always: what is added to the name is not a way into another folder.
  if (/[\\/]|\.\./.test(String(suffix || ''))) throw new Error('What is added to the name may not hold / \\ or ..');
  const base = path.replace(/\.[^./\\]+$/, '');
  const out = `${base}${suffix || ''}.${EXT[outType]}`;
  if (out.toLowerCase() === path.toLowerCase()) throw new Error('The copy would replace the original: add something to the name');
  return out;
}

/** The kind of the copy: "keep" keeps JPEG, PNG and WebP; AVIF becomes WebP, GIF and BMP become PNG. */
export function outputType(inType, format) {
  if (format && format !== 'keep') return format === 'jpg' || format === 'jpeg' ? 'image/jpeg' : `image/${format}`;
  if (EXT[inType]) return inType;
  return inType === 'image/avif' ? 'image/webp' : 'image/png';
}

/** Width and height that fit in the box (0 or empty: no limit), never larger than the original. */
export function fit(w, h, maxW, maxH) {
  const lw = Number(maxW) > 0 ? Number(maxW) : Infinity;
  const lh = Number(maxH) > 0 ? Number(maxH) : Infinity;
  const scale = Math.min(1, lw / w, lh / h);
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

/** Width and height from the file's first bytes (JPEG, PNG, GIF, BMP, WebP, AVIF), as shown; or null. */
export function dimensions(b) {
  if (!b || b.length < 24) return null;
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  const u16le = (i) => b[i] | (b[i + 1] << 8);
  const u24le = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const u32 = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const u32le = (i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + ((b[i + 3] << 24) >>> 0);
  // PNG: the IHDR chunk comes first.
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { width: u32(16), height: u32(20) };
  // GIF87a / GIF89a
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: u16le(6), height: u16le(8) };
  // BMP (a negative height is a top-down image)
  if (b[0] === 0x42 && b[1] === 0x4d) return { width: Math.abs(u32le(18) | 0), height: Math.abs(u32le(22) | 0) };
  // WebP: RIFF....WEBP and one of three kinds of first chunk.
  if (u32(0) === 0x52494646 && u32(8) === 0x57454250) {
    if (b.length < 30) return null;
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = u32le(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { width: u24le(24) + 1, height: u24le(27) + 1 };
    return null;
  }
  // AVIF (HEIF boxes): the "ispe" property holds the width and height; a grid's tiles have their own, smaller.
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    let best = null;
    for (let i = 8; i + 16 <= b.length && i < 65536; i++) {
      if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65) {
        const d = { width: u32(i + 8), height: u32(i + 12) };
        if (!best || d.width * d.height > best.width * best.height) best = d;
      }
    }
    return best;
  }
  // JPEG: look for the frame header (SOF0–SOF15, but not DHT, JPG or DAC).
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    let turned = false;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      // EXIF orientation 5–8: the camera was turned, the picture is shown the other way round.
      if (marker === 0xe1 && String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]) === 'Exif') turned = exifTurned(b, i + 10);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const h = u16(i + 5);
        const w = u16(i + 7);
        return turned ? { width: h, height: w } : { width: w, height: h };
      }
      i += 2 + u16(i + 2);
    }
  }
  return null;
}

/** Whether an EXIF block (its TIFF header at `start`) says the picture is turned a quarter. */
function exifTurned(b, start) {
  if (start + 8 > b.length) return false;
  const le = b[start] === 0x49;
  const u16 = (i) => (le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
  const u32 = (i) =>
    le ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + ((b[i + 3] << 24) >>> 0) : ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const ifd = start + u32(start + 4);
  if (ifd + 2 > b.length) return false;
  const count = u16(ifd);
  for (let n = 0; n < count; n++) {
    const e = ifd + 2 + n * 12;
    if (e + 10 > b.length) return false;
    if (u16(e) === 0x0112) return u16(e + 8) >= 5 && u16(e + 8) <= 8;
  }
  return false;
}

/** Whether `path` is a copy made with one of these endings (photo-web.jpg). */
export function isCopy(path, suffixes) {
  const base = name(path).replace(/\.[^.]+$/, '').toLowerCase();
  return suffixes.some((s) => s && base.endsWith(s.toLowerCase()) && base.length > s.length);
}

/** Bytes and pixels of each image, read from its first bytes (nothing is decoded or changed). */
export async function measure(ctx, images) {
  const list = [];
  let stopped = false;
  for (const [i, img] of images.entries()) {
    if (!(await ctx.progress(i, images.length, name(img.path)))) {
      stopped = true;
      break;
    }
    try {
      const bytes = await ctx.readFile(img.path);
      const dim = dimensions(bytes);
      list.push({ path: img.path, bytes: bytes.length, width: dim ? dim.width : 0, height: dim ? dim.height : 0, type: typeOf(img.path) });
    } catch (e) {
      if (isStop(e)) {
        stopped = true;
        break;
      }
      list.push({ path: img.path, error: errorText(e) });
    }
  }
  return { list, stopped };
}

export const pixels = (r) => (r.width ? `${r.width}×${r.height}` : 'size unknown');
