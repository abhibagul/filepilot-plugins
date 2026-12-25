// The Tor panel's look: Tor's purple over FilePilot's own colours (light and dark), the onion, ripples, the map.

import { esc } from '../../../shared/html.js';
import { arc } from './parse.js';
import { LAND, MAP_HEIGHT, MAP_TOP } from './world.js';

/**
 * The Tor Project's onion (Tor_Icon_Flat.svg, The Tor Project, CC BY 3.0 US), unaltered; only its editor's
 * notes left out. Tor and the onion logo are trademarks of The Tor Project; this plugin is not endorsed by it.
 */
const ONION = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjgiIGhlaWdodD0iMTkyIiB2aWV3Qm94PSIwIDAgMzMuODY2NjY2IDUwLjgiPjxnPjxnIHRyYW5zZm9ybT0ibWF0cml4KDAuMjY0NTg0MzMsMCwwLDAuMjY0NTgzMzQsLTUwLjY5NzUyNiwtMTYuMDI3MjA4KSIgc3R5bGU9ImRpc3BsYXk6aW5saW5lIj48Zz48cGF0aCBkPSJtIDI2NC41MTMsNzcuOTc3NzczIC00LjkxNywxOS41MjkwMDEgYyA2Ljk2NSwtMTMuNzkzMDAxIDE4LjAyNywtMjQuMTcyMDAxIDMwLjcyOSwtMzMuMzIzMDAxIC05LjI4NywxMC43ODkgLTE3Ljc1NCwyMS41NzkwMDEgLTIyLjk0NCwzMi4zNjgwMDEgOC43NDEsLTEyLjI5MjAwMSAyMC40ODYsLTE5LjEyMDAwMSAzMy43MzMsLTIzLjYyNzAwMSAtMTcuNjE4LDE1LjcwNjAwMSAtMzEuNjAyMjgsMzIuNTU5Mjc3IC00Mi4yNTUyOCw0OS40OTQyNzcgbCAtOC40NjcsLTMuNjg3IGMgMS41MDEsLTEzLjUyMSA2LjYwOTI4LC0yNy4zNjkyNzYgMTQuMTIxMjgsLTQwLjc1NDI3NyB6IiBzdHlsZT0iZmlsbDojYWJjZDAzIiAvPjxwYXRoIGQ9Im0gMjQxLjkwMTEzLDExNS4xNDE1MiAxNi4xMTYsNi42ODU5NCBjIDAsNC4wOTggLTAuMzMzMTMsMTYuNTk3MDMgMi4yMjkzOCwyMC4yODQwMyAyNi44MDI4OSwzNC41MTkxIDIyLjI5MzQ5LDEwMy43MTMyOSAtNS40Mjk1MSwxMDUuNDg4MjkgLTQyLjIxNjU2LDAgLTU4LjMxNywtMjguNjc5IC01OC4zMTcsLTU1LjAzODAxIDAsLTI0LjAzNyAyOC44MTYsLTQwLjAxNiA0Ni4wMjUsLTU0LjIxOSA0LjM3LC0zLjgyNCAzLjYxMTEzLC0xMi4yNzUyNSAtMC42MjM4NywtMjMuMjAxMjUgeiIgc3R5bGU9ImZpbGw6I2ZmZmNkYiIgLz48cGF0aCBkPSJtIDI1OC4wMjE5NywxMjEuNTg2OTUgNS44MDgwMywyLjk2MjgyIGMgLTAuNTQ2LDMuODIzIDAuMjczLDEyLjI5MiA0LjA5NiwxNC40NzYgMTYuOTM2LDEwLjUxNiAzMi45MTQsMjEuOTg4IDM5LjE5NywzMy40NiAyMi4zOTgsNDAuNDI2MDEgLTE1LjcwNiw3Ny44NDYwMSAtNDguNjIsNzQuMjk1MDEgMTcuODkxLC0xMy4yNDggMjMuMDgxLC00MC40MjUwMSAxNi4zODksLTcwLjA2MjAxIC0yLjczMSwtMTEuNjA5IC02Ljk2NiwtMjIuMTI1IC0xNC40NzgsLTM0LjAwNyAtMy4yNTQyMSwtNS44MzI0NiAtMi4xMTgwMywtMTMuMDY1ODIgLTIuMzkyMDMsLTIxLjEyNDgyIHoiIHN0eWxlPSJmaWxsOiM3ZDQ2OTgiIC8+PC9nPjxnIHN0eWxlPSJkaXNwbGF5OmlubGluZSI+PHBhdGggZD0ibSAyNTUuMjI2LDEyMC41ODg3NyAxMi4wMTgsMS42MzkgYyAtMy41NTEsMTEuNzQ1IDYuOTY2LDE5LjkzOSAxMC4zOCwyMS44NTIgNy42NDgwMSw0LjIzNCAxNS4wMjMwMSw4LjYwNCAyMC44OTYwMSwxMy45MyAxMS4wNjMsMTAuMTA2IDE3LjM0NSwyNC4zMSAxNy4zNDUsMzkuMzMzIDAsMTQuODg2IC02LjgyOSwyOS4yMjYgLTE4LjMwMSwzOC43ODYgLTEwLjc4OSw5LjAxNCAtMjUuNjc1MDEsMTIuODM4IC00MC4xNTIwMSwxMi44MzggLTkuMDE0LDAgLTE3LjA3MiwtMC40MDkgLTI1LjgxMiwtMy4yNzggLTE5LjkzOSwtNi42OTIgLTM0LjgyNiwtMjMuNzYzIC0zNi4wNTUsLTQ0LjI1IC0xLjA5MywtMTUuOTc5IDIuNDU4LC0yOC4xMzQgMTQuODg3LC00MC44MzUgNi40MTgsLTYuNjkyIDE5LjM5MywtMTQuMzQgMjguMjcxLC0yMC40ODYgNC4zNzEsLTMuMDA1IDkuMDE0LC0xMS40NzMgMC4xMzYsLTI3LjQ1MSBsIDEuNzc2LC0xLjM2NiAxMy4xNTY1OSw4LjgxMjAzIC0xMS4xMDc1OSwtNC41NzgwMyBjIDAuOTU2LDEuMzY2IDMuNTUxLDcuNTEyIDQuMDk4LDkuMjg3IDEuMjI5LDUuMDUzIDAuNjgzLDkuOTcxIC0wLjQxLDEyLjE1NSAtNS41OTksMTAuMTA3IC0xNS4xNTksMTIuODM4IC0yMi4xMjQsMTguNTc0IC0xMi4yOTIsMTAuMTA2IC0yNS42NzYsMTguMTY0IC0yNC4xNzQsNDUuODg4IDAuNjgzLDEzLjY1NyAxMS4zMzYsMzAuMzE5IDI3LjMxNCwzOC4xMDQgOS4wMTQsNC4zNzEgMTkuMzk0LDYuMTQ2IDI5LjkxLDYuNjkyIDkuNDIzLDAuNDEgMjcuNDUxMDEsLTUuMTkgMzcuMjg0MDEsLTEzLjM4NCAxMC41MTYsLTguNzQgMTYuMzg5LC0yMS45ODggMTYuMzg5LC0zNS41MDggMCwtMTMuNjU4IC01LjQ2MywtMjYuNjMyIC0xNS43MDYsLTM1Ljc4MyAtNS44NzMsLTUuMzI2IC0xNS41NjkwMSwtMTEuNzQ1IC0yMS41NzgwMSwtMTUuMTYgLTYuMDA5LC0zLjQxNCAtMTMuNTIxLC0xMi45NzQgLTExLjA2MywtMjIuMTI0IHoiIC8+PHBhdGggZD0ibSAyNTEuNTM5LDE0MC44MDE3NyBjIC0xLjIyOSw2LjI4MyAtMi41OTUsMTcuNjE4IC04LjA1OCwyMS44NTIgLTIuMzIyLDEuNjM4IC00LjY0NCwzLjI3OCAtNy4xMDIsNC45MTYgLTkuODMzLDYuNjkzIC0xOS42NjcsMTIuOTc0IC0yNC4xNzMsMjkuMDkgLTAuOTU2LDMuNDE1IC0wLjEzNiw3LjEwMiAwLjY4NCwxMC41MTYgMi40NTgsOS44MzMgOS40MjMsMjAuNDg2IDE0Ljg4NiwyNi43NjkgMCwwLjI3MyAxLjA5MywwLjk1NiAxLjA5MywxLjIyOSA0LjUwNyw1LjMyNyA1Ljg3Myw2LjgyOSAyMi45NDQsMTAuNjUyIGwgLTAuNDEsMS45MTMgYyAtMTAuMjQzLC0yLjczMSAtMTguNzEsLTUuMTg5IC0yNC4wMzcsLTExLjMzNiAwLC0wLjEzNiAtMC45NTYsLTEuMDkzIC0wLjk1NiwtMS4wOTMgLTUuNzM2LC02LjU1NiAtMTIuNzAyLC0xNy40ODEgLTE1LjI5NiwtMjcuNzI0IC0wLjk1NiwtNC4wOTggLTEuNzc1LC03LjIzOCAtMC42ODMsLTExLjQ3MyA0LjY0MywtMTYuNjYxIDE0Ljc1LC0yMy4yMTcgMjQuOTkzLC0zMC4xODIgMi4zMjIsLTEuNTAyIDUuMDUzLC0yLjg2OSA3LjIzOCwtNC42NDQgNC4yMzMsLTMuMTQgNi41NTQsLTEyLjcwMSA4Ljg3NywtMjAuNDg1IHoiIC8+PHBhdGggZD0ibSAyNTUuOTA2MjUsMTY2Ljc0OTUxIGMgMC4xMzcsNy4xMDIgLTAuNTU2MjUsMTAuNjY0NzUgMS4yMTg3NSwxNS43MTg3NSAxLjA5MiwzLjAwNCA0Ljc4Miw3LjEwMTUgNS44NzUsMTEuMDYyNSAxLjUwMiw1LjMyNyAzLjEzOCwxMS4xOTkwMSAzLDE0Ljc1MDAxIDAsNC4wOTc5OSAtMC4yNTYyNSwxMS43NDI0OSAtMi4wMzEyNSwxOS45Mzc0OSAtMS4zNTM2Miw2Ljc3MTA4IC00LjQ3MzIzLDEyLjU4MTUzIC05LjcxODc1LDE1Ljg3NSAtNS4zNzMyNywtMS4xMDY0NCAtMTEuNjgyMjQsLTIuOTk1MjEgLTE1LjQwNjI1LC02LjE4NzUgLTcuMjM4LC02LjI4MiAtMTMuNjQ4NzUsLTE2Ljc4NjUgLTE0LjQ2ODc1LC0yNS45Mzc1IC0wLjY4MiwtNy41MTA5OSA2LjI3Mjc1LC0xOC41ODg1IDE1Ljk2ODc1LC0yNC4xODc1IDguMTk0LC00Ljc4IDEwLjEsLTEwLjIyNzc1IDExLjg3NSwtMTguOTY4NzUgLTIuNDU4LDcuNjQ4IC00Ljc2NjUsMTQuMDU5MjUgLTEyLjY4NzUsMTguMTU2MjUgLTExLjQ3Miw2LjAwOSAtMTcuMzU4NSwxNi4wOTYyNiAtMTYuODEyNSwyNS42NTYyNSAwLjgxOSwxMi4yOTEgNS43NDE1LDIwLjYxOTUgMTUuNDM3NSwyNy4zMTI1IDQuMDk3LDIuODY4IDExLjc1MTI1LDUuODk4NzUgMTYuNTMxMjUsNi43MTg3NSB2IC0wLjYyNSBjIDMuNjI0OTMsLTAuNjc4ODggOC4zMTgxOCwtNi42MzI2NyAxMC42NTYyNSwtMTQuNjg3NSAyLjA0OSwtNy4yMzggMi44NTY3NSwtMTYuNTAyIDIuNzE4NzUsLTIyLjM3NDk5IC0wLjEzNywtMy40MTQgLTEuNjQzLC0xMC44MDgwMSAtNC4zNzUsLTE3LjUwMDAxIC0xLjUwMiwtMy42ODcgLTMuODA5NSwtNy4zNzM3NSAtNS4zMTI1LC05Ljk2ODc1IC0xLjYzNywtMi41OTcgLTEuNjQ4NzUsLTguMTk1IC0yLjQ2ODc1LC0xNC43NSB6IiAvPjxwYXRoIGQ9Im0gMjU1LjA5Mzc1LDE5My41MzA3NiBjIDAuMTM2LDQuNzggMi4wNTYsMTAuOTA0NTEgMi44NzUsMTcuMTg3NTEgMC42ODQsNC42NDM5OSAwLjM4Nyw5LjMwODI0IDAuMjUsMTMuNDA2MjQgLTAuMTM0OTUsNC43NDMyMyAtMS43MTUyLDEzLjI0MjE4IC0zLjg3NSwxNy4zNzUgLTIuMDM2NzMsLTAuOTM0MDMgLTIuODMyOTQsLTEuOTk5MjIgLTQuMTU2MjUsLTMuNzE4NzUgLTEuNjM4LC0yLjMyMiAtMi43NTA3NSwtNC42NDQgLTMuODQzNzUsLTcuMzc1IC0wLjgxOSwtMi4wNDkgLTEuNzc2NSwtNC4zOTQgLTIuMTg3NSwtNy4xMjUgLTAuNTQ2LC00LjA5NyAtMC4zOTMsLTEwLjUwNjUgNC4yNSwtMTcuMDYyNDkgMy41NTEsLTUuMTkwMDEgNC4zNjQ3NSwtNS41ODQ3NiA1LjU5Mzc1LC0xMS41OTM3NiAtMS42NCw1LjMyNiAtMi44NjI1LDUuODY5IC02LjY4NzUsMTAuMzc1MDEgLTQuMjMzLDQuOTE3IC00LjkzNzUsMTIuMTU5MjQgLTQuOTM3NSwxOC4wMzEyNCAwLDIuNDU5IDAuOTgwNSw1LjE4NzI1IDEuOTM3NSw3Ljc4MTI1IDEuMDkyLDIuNzMyIDIuMDI5MjUsNS40NTIgMy41MzEyNSw3LjUgMi4yNTc5NiwzLjMyMDgyIDUuMTQ3OTgsNS4yMDkyMiA2LjU2MjUsNS41NjI1IDAuMDA5LDAuMDAyIDAuMDIyLC0wLjAwMiAwLjAzMTIsMCAwLjAzMDMsMC4wMDcgMC4wNjQ5LDAuMDI1NSAwLjA5MzcsMC4wMzEyIHYgLTAuMTU2MjUgYyAyLjY0OTgyLC0yLjk1NDM3IDQuMjQ0NDQsLTUuODg5MzQgNC43ODEyNSwtOC44NDM3NSAwLjY4MywtMy41NTEgMC44NCwtNy4xMDk3NSAxLjI1LC0xMS4zNDM3NSAwLjQwOSwtMy41NTEgMC4xMTIyNSwtOC4zMzQgLTAuODQzNzUsLTEzLjI0OTk5IC0xLjM2NSwtNi4xNDYgLTMuNjY5LC0xMi40MTIyNiAtNC42MjUsLTE2Ljc4MTI2IHoiIC8+PHBhdGggZD0ibSAyNTUuNDk5LDEzNS4wNjU3NyBjIDAuMTM3LDcuMTAxIDAuNjgzLDIwLjM1IDIuNTk1LDI1LjUzOSAwLjU0NiwxLjc3NSA1LjU5OSw5LjU2IDkuMTQ5LDE4Ljk4MyAyLjQ1OSw2LjU1NiAzLjAwNSwxMi41NjUgMy40MTUsMTQuMzQgMS42MzksNy43ODUgLTAuNDEsMjAuODk2IC0zLjE0MiwzMy4zMjQgLTEuMzY1LDYuNjkyIC02LjAwOSwxNS4wMjMgLTExLjMzNSwxOC4zMDEgbCAtMS4wOTIsMS45MTIgYyAzLjAwNSwtMC4xMzcgMTAuMzc5LC03LjM3NSAxMi45NzQsLTE2LjM4OSA0LjM3MSwtMTUuMjk2IDYuMTQ2LC0yMi4zOTggNC4wOTgsLTM5LjMzMyAtMC4yNzMsLTEuNjQgLTAuOTU2LC03LjIzOCAtMy41NTEsLTEzLjI0OCAtMy44MjQsLTkuMTUxIC05LjI4NywtMTcuODkxIC05Ljk2OSwtMTkuNjY3IC0xLjIzLC0yLjg2NyAtMi44NjksLTE1LjI5NSAtMy4xNDIsLTIzLjc2MiB6IiAvPjxwYXRoIGQ9Im0gMjU4LjA2MTUxLDEyNS4zNTMwMyBjIC0wLjQwNTE1LDcuMjk4MTIgLTAuNTEzNTEsOS45ODU3NCAwLjg1MTQ5LDE1LjMxMTc0IDEuNTAyLDUuODczIDkuMTUxLDE0LjM0IDEyLjI5MiwyNC4wMzcgNi4wMDksMTguNTc0IDQuNTA3LDQyLjg4NCAwLjEzNiw2MS44NjcgLTEuNjM4LDYuNjkxIC05LjQyNCwxNi4zODkgLTE3LjIwOCwxOS41MjkgbCA1LjczNiwxLjM2NiBjIDMuMTQxLC0wLjEzNyAxMS4xOTgsLTcuNjQ4IDE0LjM0LC0xNi4yNTIgNS4wNTIsLTEzLjUyMSA2LjAwOSwtMjkuNjM2IDMuOTYsLTQ2LjU3MSAtMC4xMzcsLTEuNjM5IC0yLjg2OSwtMTYuMjUyIC01LjQ2MywtMjIuMzk4IC0zLjY4OCwtOS4xNSAtMTAuMjQ0LC0xNy4zNDUgLTEwLjkyNiwtMTkuMTE5IC0xLjIyOCwtMy4wMDUgLTMuOTI2NTEsLTkuMjQzNjIgLTMuNzE4NDksLTE3Ljc3MDc0IHoiIC8+PHJlY3Qgd2lkdGg9IjAuNTUwNDEyIiBoZWlnaHQ9IjEyNi4wMTg5MSIgeD0iMjUzLjcxOTU5IiB5PSIxMjAuMjE2ODYiIC8+PC9nPjwvZz48L2c+PC9zdmc+';

/** The onion, `h` px tall (it is 2 : 3). */
export const onion = (h) => `<img src="${ONION}" alt="" aria-hidden="true" style="height:${h}px;width:${Math.round((h * 2) / 3)}px;flex:none">`;

/** The onion in a ring that ripples: purple while Tor connects, green once it is on. */
export const ripple = (tone, size) =>
  `<span class="tor-ripple ${tone}" style="width:${size}px;height:${size}px" aria-hidden="true"><i></i><i></i><i></i><b>${onion(Math.round(size * 0.36))}</b></span>`;

/**
 * The dotted world with the way connections go: from you (roughly, by your time zone) through two relays to the
 * exit; the line draws itself in and its traffic flows. `exit` null: only you. `label`: the map in words.
 * Each point's details (`tips`) are on an HTML spot over it, as every tooltip of a panel is (hover or Tab).
 */
export function worldMap(you, exit, label, tips = {}) {
  const way = exit ? arc(you, exit) : null;
  const dotAt = (p, cls, r) => `<circle class="${cls}" cx="${p.x}" cy="${p.y}" r="${r}"/>`;
  // A spot over a point, placed by its share of the map's width and height. Its tooltip (a card in FilePilot
  // 0.9.1): a title, a line under it, a colour, tags, then the part drawn for it (tipPart, hidden beside the map:
  // FilePilot shows a copy); older apps show the lines. Read out as one sentence.
  const spot = (p, tip, cls) =>
    tip
      ? `<span class="tor-spot ${cls.slice(0, 1)}" style="left:${((p.x / 360) * 100).toFixed(2)}%;top:${(((p.y - MAP_TOP) / MAP_HEIGHT) * 100).toFixed(2)}%" data-tip-title="${esc(tip.title)}"${
          tip.sub ? ` data-tip-sub="${esc(tip.sub)}"` : ''
        }${tip.tone ? ` data-tip-tone="${esc(tip.tone)}"` : ''}${(tip.tags || []).length ? ` data-tip-tags="${esc(tip.tags.join(', '))}"` : ''}${
          tip.draw ? ` data-tip-part="tor-tip-${cls}"` : ''
        } data-tip="${esc(tip.lines.join('\n'))}" tabindex="0" role="img" aria-label="${esc(
          [tip.title, tip.sub, (tip.tags || []).join(', '), ...tip.lines.map((l) => l.replace('\t', ': '))].filter(Boolean).join('. '),
        )}"></span>${tip.draw ? `<div hidden id="tor-tip-${cls}">${tipPart(tip.draw)}</div>` : ''}`
      : '';
  const svg = `<svg class="tor-map" viewBox="0 ${MAP_TOP} 360 ${MAP_HEIGHT}" role="img" aria-label="${label}"><path class="tor-land" d="${LAND}"/>${
    way
      ? `<path class="tor-way" d="${way.d}" pathLength="1"/><path class="tor-flow" d="${way.d}"/>${way.relays.map((r) => dotAt(r, 'tor-relay', 2.6)).join('')}<circle class="tor-pulse" cx="${exit.x}" cy="${exit.y}" r="3.2"/>${dotAt(exit, 'tor-exit', 3.2)}`
      : ''
  }${dotAt(you, 'tor-you', 3.2)}</svg>`;
  const spots = `${way ? way.relays.map((r, i) => spot(r, (tips.relays || [])[i], `r${i}`)).join('') + spot(exit, tips.exit, 'x') : ''}${spot(you, tips.you, 'y')}`;
  return `<div class="tor-mapbox">${svg}${spots}</div>`;
}

/** Small line icons for the map's tooltips (24 px grid, drawn in the text's colour). */
const ICONS = {
  you: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  relay: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="3.4 3"/>',
  exit: '<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4M18 12H9"/>',
  server: '<rect x="4" y="4" width="16" height="7" rx="1.5"/><rect x="4" y="13" width="16" height="7" rx="1.5"/><path d="M8 7.5h.01M8 16.5h.01"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  blind: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  net: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 3 2.6 15 0 18M12 3c-2.6 3-2.6 15 0 18"/>',
};
const tipIcon = (name) => `<svg class="tt-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const HOPS = [
  ['you', 'You'],
  ['relay', '1st'],
  ['relay', '2nd'],
  ['exit', 'Exit'],
  ['server', 'Server'],
];
/** The way a connection goes, this point (`at`) lit: through Tor (purple) to the exit, then on to the server. */
const tipCircuit = (at) =>
  `<div class="tt-path">${HOPS.map(
    ([name, label], i) =>
      `${i ? `<span class="tt-ln${i === 4 ? ' out' : ''}"></span>` : ''}<span class="tt-n${i === at ? ' on' : ''}${i > 0 && i < 4 ? ' t' : ''}"><span class="tt-c">${tipIcon(name)}</span><small>${label}</small></span>`,
  ).join('')}</div>`;

/** A row of what a point knows (yes: it does, warn; no: it does not, ok; else plain). */
const fact = (name, label, value, tone = '') => `<div class="tt-see${tone ? ` ${tone}` : ''}">${tipIcon(name)}<span><small>${esc(label)}</small>${esc(value)}</span></div>`;

/** A figure with a bar under it (`share` 0..1). */
const stat = (label, value, unit, share, note = '') =>
  `<div class="tt-stat"><small>${esc(label)}</small><b>${esc(value)}<em>${esc(unit)}</em></b><span class="tt-bar"><i style="width:${Math.round(
    Math.max(0.04, Math.min(1, share)) * 100,
  )}%"></i></span>${note ? `<small>${esc(note)}</small>` : ''}</div>`;

/**
 * What a tooltip of the map draws: you ({ kind: 'you', zone }), a relay ({ kind: 'relay', at, knows, not }) or
 * the exit ({ kind: 'exit', ip, speed, since, network, as }).
 */
export function tipPart(d, year = new Date().getFullYear()) {
  if (d.kind === 'you')
    return `<div class="tt">${tipCircuit(0)}${d.zone ? fact('clock', 'Placed by your time zone', d.zone) : ''}${fact('blind', 'Servers never see', 'your address', 'no')}<p class="tt-note">Roughly: your address is never looked up.</p></div>`;
  if (d.kind === 'relay')
    return `<div class="tt">${tipCircuit(d.at)}${fact('eye', 'Knows', d.knows, 'yes')}${fact('blind', 'Doesn’t know', d.not, 'no')}<p class="tt-note">Tor picks it and doesn’t say which, so it is drawn along the way.</p></div>`;
  const mb = d.speed / 1e6;
  const years = d.since ? Math.max(0, year - Number(d.since)) : null;
  const stats = [
    d.speed ? stat('Speed', mb >= 10 ? mb.toFixed(0) : mb.toFixed(1), 'MB/s', Math.log10(1 + mb) / Math.log10(201)) : '',
    years !== null ? stat('Relay for', years < 1 ? '<1' : String(years), years === 1 ? 'year' : 'years', years / 10, `since ${d.since}`) : '',
  ].join('');
  return `<div class="tt">${tipCircuit(3)}${d.ip ? `<div class="tt-ip"><small>Servers see</small><b>${esc(d.ip)}</b></div>` : ''}${stats ? `<div class="tt-stats">${stats}</div>` : ''}${
    d.network ? fact('net', `Network${d.as ? ` · ${d.as}` : ''}`, d.network) : ''
  }</div>`;
}

export const dot = (tone) => `<span class="tor-dot ${tone}"></span>`;

/** A switch (a button: FilePilot sends its action). */
export const sw = (on, label, action, disabled = false) => `<button class="tor-sw" role="switch" aria-checked="${on}" aria-label="${label}" data-action="${action}"${disabled ? ' disabled' : ''}></button>`;

export const STYLE = `<style>
.tor { --tp: #7D4698; --tp-text: color-mix(in srgb, #9A63BC 62%, var(--fp-text)); --tp-tint: color-mix(in srgb, #7D4698 16%, var(--fp-card)); --tp-line: color-mix(in srgb, #7D4698 45%, var(--fp-border));
  --ok-tint: color-mix(in srgb, var(--fp-ok) 14%, var(--fp-card)); --warn-tint: color-mix(in srgb, var(--fp-warn) 12%, var(--fp-card)); --warn-line: color-mix(in srgb, var(--fp-warn) 45%, var(--fp-border));
  display: flex; flex-direction: column; gap: 14px; padding: 2px 0 8px; }
.tor h1 { margin: 0; font-size: 18px; font-weight: 700; flex: 1; }
.tor h2 { margin: 0; font-size: 15px; font-weight: 700; }
.tor-head { display: flex; align-items: center; gap: 10px; }
.tor-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: var(--fp-sunken); color: var(--fp-text-2); white-space: nowrap; }
.tor-pill.on { background: var(--ok-tint); color: var(--fp-ok); } .tor-pill.go { background: var(--tp-tint); color: var(--tp-text); } .tor-pill.wait { background: var(--warn-tint); color: var(--fp-warn); }
.tor-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--fp-muted); }
.tor-dot.ok { background: var(--fp-ok); } .tor-dot.warn { background: var(--fp-warn); } .tor-dot.go { background: var(--tp-text); } .tor-dot.off { background: var(--fp-border-2); }
.tor-card { background: var(--fp-card); border: 1px solid var(--fp-border); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.tor-card.warn { background: var(--warn-tint); border-color: var(--warn-line); }
.tor-hero { align-items: center; text-align: center; }
.tor-cap { margin: 0; font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--fp-text-2); font-weight: 600; }
.tor-soft { color: var(--fp-text-2); margin: 0; } .tor-small { font-size: 11.5px; color: var(--fp-muted); margin: 0; }
.tor .tor-go { width: 100%; height: 42px; border: 0; border-radius: 10px; background: var(--tp); color: #fff; font-size: 14px; font-weight: 700; justify-content: center; gap: 8px; }
.tor .tor-go:hover:not(:disabled) { background: color-mix(in srgb, #7D4698 85%, #fff); }
.tor .tor-alt { height: 36px; border-radius: 10px; justify-content: center; font-weight: 600; }
.tor-row { display: flex; align-items: center; gap: 8px; } .tor-row > .grow { flex: 1; min-width: 0; }
.tor-ip { font-family: 'Fira Code', ui-monospace, monospace; font-size: 18px; font-weight: 500; }
.tor-path { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 11px; color: var(--fp-text-2); }
.tor-path span { padding: 2px 6px; border-radius: 6px; background: var(--fp-sunken); } .tor-path span.t { background: var(--tp-tint); color: var(--tp-text); }
.tor-list { background: var(--fp-card); border: 1px solid var(--fp-border); border-radius: 12px; overflow: hidden; margin: 0; padding: 0; list-style: none; }
.tor-list > li { display: flex; align-items: center; gap: 10px; padding: 9px 12px; } .tor-list > li + li { border-top: 1px solid var(--fp-border); }
.tor-name { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.35; } .tor-name b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tor-name small { font-size: 11.5px; color: var(--fp-muted); } .tor-name small.warn { color: var(--fp-warn); }
.tor-link { border: 0; background: none; padding: 0; height: auto; color: var(--tp-text); font-weight: 600; font-size: 11.5px; cursor: pointer; }
.tor-sw { width: 36px; height: 20px; border-radius: 999px; border: 0; padding: 0; background: var(--fp-border-2); position: relative; flex: none; }
.tor-sw::after { content: ''; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: left .15s; }
.tor-sw[aria-checked="true"] { background: var(--tp); } .tor-sw[aria-checked="true"]::after { left: 19px; }
.tor-bar { height: 8px; border-radius: 999px; background: var(--fp-sunken); overflow: hidden; } .tor-bar i { display: block; height: 100%; border-radius: 999px; background: var(--tp); transition: width .4s; }
.tor-steps { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; } .tor-steps li { display: flex; align-items: center; gap: 10px; }
.tor-steps li.next { color: var(--fp-muted); } .tor-steps li.now { font-weight: 600; }
.tor-log { font-family: 'Fira Code', ui-monospace, monospace; font-size: 11px; color: var(--fp-text-2); background: var(--fp-sunken); border-radius: 8px; padding: 8px 10px; margin: 0; overflow-wrap: anywhere; }
.tor-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 4px 3px 10px; border-radius: 999px; background: var(--tp-tint); color: var(--tp-text); font-weight: 600; }
.tor-chip button { width: 20px; height: 20px; border: 0; border-radius: 50%; background: transparent; color: inherit; padding: 0; justify-content: center; }
.tor-opt { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--fp-border); cursor: pointer; }
.tor-opt.on { border-color: var(--tp); background: var(--tp-tint); } .tor-opt input { accent-color: #9A63BC; margin: 2px 0 0; }
.tor-ripple { position: relative; display: grid; place-items: center; flex: none; }
.tor-ripple i { position: absolute; inset: 25%; border-radius: 50%; border: 2px solid var(--rc); background: color-mix(in srgb, var(--rc) 10%, transparent); opacity: .3; transform: scale(1.3); animation: tor-rip 2.6s cubic-bezier(.2,.6,.35,1) infinite; }
.tor-ripple i:nth-child(2) { animation-delay: .87s; opacity: .18; transform: scale(1.6); } .tor-ripple i:nth-child(3) { animation-delay: 1.73s; opacity: .08; transform: scale(1.9); }
.tor-ripple b { position: relative; width: 50%; height: 50%; border-radius: 50%; display: grid; place-items: center; border: 2px solid var(--rc); background: var(--rb); }
.tor-ripple.go { --rc: #9A63BC; --rb: var(--tp-tint); } .tor-ripple.go b { animation: tor-breathe 2.6s ease-in-out infinite; }
.tor-ripple.on { --rc: var(--fp-ok); --rb: var(--ok-tint); } .tor-ripple.on i { animation-duration: 3.2s; }
.tor-map { display: block; width: 100%; height: auto; margin: -4px 0 -2px; overflow: visible; }
.tor-land { fill: none; stroke: color-mix(in srgb, var(--fp-text) 22%, transparent); stroke-width: 1.9; stroke-linecap: round; }
.tor-way { fill: none; stroke: color-mix(in srgb, var(--fp-ok) 55%, transparent); stroke-width: 1.4; stroke-dasharray: 1; stroke-dashoffset: 0; animation: tor-draw 1.1s ease-out; }
.tor-flow { fill: none; stroke: var(--fp-ok); stroke-width: 1.6; stroke-linecap: round; stroke-dasharray: 2 7; animation: tor-flow 1.1s linear infinite; }
.tor-relay { fill: var(--tp-text); stroke: color-mix(in srgb, #9A63BC 40%, transparent); stroke-width: 3; paint-order: stroke; }
.tor-you { fill: var(--fp-text); stroke: color-mix(in srgb, var(--fp-text) 35%, transparent); stroke-width: 3; paint-order: stroke; }
.tor-path i.d { display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 4px; vertical-align: 1px; background: var(--fp-text); } .tor-path i.d.r { background: var(--tp-text); } .tor-path i.d.x { background: var(--fp-ok); }
.tor-exit { fill: var(--fp-ok); stroke: var(--fp-card); stroke-width: 1.4; }
.tor-mapbox { position: relative; margin: -4px 0 -2px; }
.tor-mapbox .tor-map { margin: 0; }
.tor-spot { position: absolute; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; cursor: help; outline: none; transition: box-shadow .15s; }
.tor-spot:hover, .tor-spot:focus-visible { box-shadow: 0 0 0 2px var(--rc, var(--fp-text)) inset; }
.tor-spot.r { --rc: #9A63BC; } .tor-spot.x { --rc: var(--fp-ok); }
.tor-pulse { fill: none; stroke: var(--fp-ok); stroke-width: 1.2; transform-box: fill-box; transform-origin: center; opacity: 0; animation: tor-pulse 2.2s ease-out infinite; }
/* The map's tooltips (drawn by tipPart; FilePilot shows a copy in its card, outside .tor: --tip-tone is the card's colour) */
.tt { display: flex; flex-direction: column; gap: 7px; }
.tt-i { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.tt-path { display: flex; align-items: flex-start; padding: 2px 0 4px; }
.tt-n { display: flex; flex-direction: column; align-items: center; gap: 3px; width: 34px; flex: none; }
.tt-n small { font-size: 9.5px; color: var(--fp-muted); line-height: 1; }
.tt-c { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; color: var(--fp-text-2); background: var(--fp-sunken); border: 1.5px solid var(--fp-border-2); }
.tt-n.t .tt-c { color: #B58AD2; border-color: color-mix(in srgb, #9A63BC 55%, var(--fp-border)); background: color-mix(in srgb, #7D4698 14%, var(--fp-sunken)); }
.tt-n.on .tt-c { color: var(--tip-tone); border-color: var(--tip-tone); background: color-mix(in srgb, var(--tip-tone) 20%, var(--fp-card)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--tip-tone) 22%, transparent); }
.tt-n.on small { color: var(--tip-tone); font-weight: 700; }
.tt-ln { flex: 1; height: 2px; margin: 12px -3px 0; border-radius: 2px; background: color-mix(in srgb, #9A63BC 70%, transparent); }
.tt-ln.out { background: repeating-linear-gradient(90deg, var(--fp-border-2) 0 4px, transparent 4px 7px); }
.tt-see { display: flex; align-items: center; gap: 9px; padding: 6px 9px; border-radius: 8px; background: var(--fp-sunken); }
.tt-see > .tt-i { width: 24px; height: 24px; padding: 5px; border-radius: 50%; color: var(--fp-text-2); background: color-mix(in srgb, var(--fp-text) 8%, transparent); }
.tt-see.yes > .tt-i { color: var(--fp-warn); background: color-mix(in srgb, var(--fp-warn) 16%, transparent); }
.tt-see.no > .tt-i { color: var(--fp-ok); background: color-mix(in srgb, var(--fp-ok) 16%, transparent); }
.tt-see span { display: flex; flex-direction: column; min-width: 0; font-weight: 600; font-size: 11.5px; line-height: 1.3; overflow-wrap: anywhere; }
.tt-see small, .tt-stat small, .tt-ip small { font-size: 10px; font-weight: 500; color: var(--fp-muted); }
.tt-ip { display: flex; flex-direction: column; padding: 6px 10px; border-radius: 8px; border-left: 3px solid var(--tip-tone); background: color-mix(in srgb, var(--tip-tone) 10%, var(--fp-sunken)); }
.tt-ip b { font: 600 15px/1.3 'Fira Code', ui-monospace, monospace; }
.tt-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.tt-stat { display: flex; flex-direction: column; gap: 3px; padding: 7px 9px; border-radius: 8px; background: var(--fp-sunken); }
.tt-stat b { font-size: 17px; font-weight: 700; line-height: 1.1; } .tt-stat b em { font-style: normal; font-size: 10px; font-weight: 600; color: var(--fp-text-2); margin-left: 3px; }
.tt-bar { height: 4px; border-radius: 4px; background: color-mix(in srgb, var(--fp-text) 10%, transparent); overflow: hidden; } .tt-bar i { display: block; height: 100%; border-radius: 4px; background: var(--tip-tone); }
.tt-note { margin: 0; font-size: 10.5px; color: var(--fp-muted); }
@keyframes tor-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes tor-flow { to { stroke-dashoffset: -9; } }
@keyframes tor-pulse { from { transform: scale(1); opacity: .8; } to { transform: scale(3.4); opacity: 0; } }
@keyframes tor-rip { from { transform: scale(.62); opacity: .7; } to { transform: scale(1.95); opacity: 0; } }
@keyframes tor-breathe { 50% { transform: scale(1.06); } }
@media (prefers-reduced-motion: reduce) { .tor-ripple i, .tor-ripple b, .tor-way, .tor-flow, .tor-pulse { animation: none !important; } }
</style>`;
