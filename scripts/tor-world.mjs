// Makes plugins/tor/src/world.js: the Tor panel's dotted world (land as dots, every 4°) and a point per
// country (its label point), from Natural Earth's 1:110m land and countries (public domain).
// Usage: download into a folder of its own
//   https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson
//   https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson
// then: node scripts/tor-world.mjs <that folder>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const from = process.argv[2];
if (!from) throw new Error('Give the folder with ne_110m_land.geojson and ne_110m_admin_0_countries.geojson');
const land = JSON.parse(readFileSync(join(from, 'ne_110m_land.geojson'), 'utf8'));
const countries = JSON.parse(readFileSync(join(from, 'ne_110m_admin_0_countries.geojson'), 'utf8'));

// The map: x = longitude + 180 (0–360), y = 90 − latitude, from 84° N to 58° S (Antarctica left out).
export const TOP = 6;
export const BOTTOM = 148;
const STEP = 4;

const rings = [];
for (const f of land.features) {
  const g = f.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  for (const p of polys) rings.push(p);
}
/** Whether a point is on land: inside a polygon's outer ring and outside its holes (even-odd). */
function onLand(lon, lat) {
  const inside = (ring) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  return rings.some((poly) => inside(poly[0]) && !poly.slice(1).some(inside));
}

// One path: a row's dots as relative moves ("m4 0h0"), each dot a round cap of a zero-length line.
let d = '';
let dots = 0;
for (let y = TOP + STEP / 2; y < BOTTOM; y += STEP) {
  let last = null;
  for (let x = STEP / 2; x < 360; x += STEP) {
    if (!onLand(x - 180, 90 - y)) continue;
    d += last === null ? `M${x} ${y}h0` : `m${x - last} 0h0`;
    last = x;
    dots++;
  }
}

const points = [];
for (const f of countries.features) {
  const p = f.properties;
  const code = /^[A-Z]{2}$/.test(p.ISO_A2) ? p.ISO_A2 : /^[A-Z]{2}$/.test(p.ISO_A2_EH) ? p.ISO_A2_EH : null;
  if (!code || typeof p.LABEL_X !== 'number') continue;
  points.push(`${code.toLowerCase()}${Math.round(p.LABEL_X + 180)},${Math.round(90 - p.LABEL_Y)}`);
}
points.sort();

writeFileSync(
  new URL('../plugins/tor/src/world.js', import.meta.url),
  `// The Tor panel's dotted world, made by scripts/tor-world.mjs from Natural Earth's 1:110m land and countries
// (public domain, naturalearthdata.com). Make it again with that script; do not change it by hand.
// x = longitude + 180, y = 90 − latitude, from ${90 - TOP}° N to ${BOTTOM - 90}° S.

export const MAP_TOP = ${TOP};
export const MAP_HEIGHT = ${BOTTOM - TOP};

/** Land as ${dots} dots, ${STEP}° apart: one path of zero-length lines, drawn with round caps. */
export const LAND = '${d}';

/** A point per country (its label point, two-letter code): "de189,39;fr182,43;…". */
const POINTS = '${points.join(';')}';

/** Where a country is on the map ({ x, y }), by its two-letter code, or null. */
export function countryPoint(code) {
  const c = String(code || '').toLowerCase();
  const m = new RegExp(\`(?:^|;)\${c}(\\\\d+),(\\\\d+)(?:;|$)\`).exec(/^[a-z]{2}$/.test(c) ? POINTS : '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}
`,
);
console.log(`plugins/tor/src/world.js: ${dots} dots (${d.length} characters), ${points.length} countries`);
