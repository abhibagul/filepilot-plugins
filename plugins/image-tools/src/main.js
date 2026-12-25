// Image tools: smaller and converted copies of images, made on your computer
// (the images are not sent anywhere). The originals are never changed.

import { KIND, copyPath, dimensions, fit, isCopy, outputType } from './images.js';
import { sizeBox } from './commands.js';
import './steps.js';

FilePilotAPI.registerSetting('webSize', {
  label: 'Web-sized copies',
  type: 'number',
  default: 1600,
  help: 'Longest side in pixels, for “Make web-sized copies”.',
  group: 'Quick commands',
});
FilePilotAPI.registerSetting('thumbSize', {
  label: 'Thumbnails',
  type: 'number',
  default: 400,
  help: 'Longest side in pixels, for “Make thumbnails”.',
  group: 'Quick commands',
});
FilePilotAPI.registerSetting('quality', {
  label: 'Quality of JPEG and WebP (1–100)',
  type: 'number',
  default: 82,
  help: 'Lower is smaller; around 80 looks the same as the original on web pages.',
  group: 'Quick commands',
});
FilePilotAPI.registerSetting('smaller', {
  label: 'Never make a bigger file at the same size',
  type: 'boolean',
  default: true,
  help: 'When the width and height stay the same: an image already small is copied as it is, and a copy in another kind that would be bigger is not saved.',
  group: 'Quick commands',
});

// Plugins → Image tools → Check: whether this computer can make each kind.
FilePilotAPI.registerCheck(async () => {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    return { ok: false, message: 'This system cannot make images in plugins (it has no OffscreenCanvas): update it, or FilePilot' };
  }
  const can = [];
  const cannot = [];
  for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
    try {
      // A canvas saves only once it has a drawing context.
      const canvas = new OffscreenCanvas(1, 1);
      canvas.getContext('2d').fillRect(0, 0, 1, 1);
      const blob = await canvas.convertToBlob({ type });
      (blob.type === type ? can : cannot).push(KIND[type]);
    } catch (_) {
      cannot.push(KIND[type]);
    }
  }
  if (cannot.length) return { ok: false, message: `Saves ${can.join(' and ')}; this computer cannot save ${cannot.join(' or ')}` };
  return { ok: true, message: 'Ready: saves JPEG, PNG and WebP' };
});

if (typeof module !== 'undefined') module.exports = { copyPath, outputType, fit, dimensions, isCopy, sizeBox };
