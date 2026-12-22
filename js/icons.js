// Medal icons: 24x24 stroke paths, shared by the board, the sheet and the icon picker.
// Pure data and string builders: no DOM access, so Node tests can import it.

export const ICONS = {
  building: '<path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5M22 9v6"/>',
  scroll: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>',
  pin: '<path d="M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  plane: '<path d="M2 12l20-8-6 17-4-7z"/><path d="M12 14l10-10"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.5c-.5-1-1.4-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.1 0-2-.5-2.5-1.5M12 6.5v11"/>',
  wallet: '<path d="M3 7h17v13H3z"/><path d="M3 7l12-4v4M15 13.5h5"/>',
  people: '<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="8" r="3"/><path d="M2 20c0-3 3-5 6-5s6 2 6 5M13 15.5c1-.4 2.2-.5 3.5-.5 3 0 5.5 2 5.5 5"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="1"/><path d="M2 19h20"/>',
  server: '<rect x="4" y="3" width="16" height="7" rx="1"/><rect x="4" y="14" width="16" height="7" rx="1"/><path d="M8 6.5h.01M8 17.5h.01"/>',
  cloud: '<path d="M7 18a4 4 0 01-.5-8A6 6 0 0118 9a4.5 4.5 0 01-.5 9z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  wrench: '<path d="M15 4a5 5 0 00-5.6 6.4L3 16.8 7.2 21l6.4-6.4A5 5 0 0020 9l-3 3-3-1-1-3z"/>',
  broom: '<path d="M20 3l-8 8"/><path d="M12 11c-3 0-6.5 2-7.5 6L3 21l4-1.5c4-1 6-4.5 6-7.5z"/><path d="M6.5 15.5l2 2"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  table: '<path d="M3 9h18M5 9v11M19 9v11M3 9l2-3h14l2 3M8 9v6M16 9v6"/>',
  battery: '<rect x="2.5" y="7" width="17" height="10" rx="1"/><path d="M21.5 10v4M6.5 10v4M10.5 10v4"/>',
  bell: '<path d="M6 17v-6a6 6 0 0112 0v6l2 2H4z"/><path d="M10 21.5h4"/>',
  shop: '<path d="M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18"/><path d="M9 20v-6h6v6"/>',
  book: '<path d="M3 5h7a2 2 0 012 2v13a2 2 0 00-2-2H3zM21 5h-7a2 2 0 00-2 2v13a2 2 0 012-2h7z"/>',
  flag: '<path d="M5 21V3M5 4h13l-3 4 3 4H5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  leaf: '<path d="M5 19C5 10 11 5 20 5c0 9-5.5 15-14 15z"/><path d="M5 19l9-9"/>',
  capsule: '<path d="M9.5 3.5a4.2 4.2 0 016 0 4.2 4.2 0 010 6l-6 6a4.2 4.2 0 01-6-6z"/><path d="M6.5 9.5l5.5 5.5" transform="translate(2.5 -2.5)"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
  folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
  chart: '<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  motor: '<circle cx="10" cy="12" r="6.5"/><circle cx="10" cy="12" r="2"/><path d="M16.5 12h5M19 9.5v5"/>',
  disc: '<circle cx="8.5" cy="15.5" r="5.5"/><circle cx="8.5" cy="15.5" r="1.3"/><path d="M12.5 11.5L20 4M17.5 3l3.5 3.5"/>',
  home: '<path d="M3 11l9-7 9 7M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>'
};

export const ICON_NAMES = Object.keys(ICONS);
export const DEFAULT_ICON = 'star';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 24-point star outline around the medal: alternating radii 39/35 on an 80x80 box.
const ROSE = Array.from({ length: 24 }, (_, i) => {
  const a = i / 24 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 35 : 39;
  return (40 + r * Math.cos(a)).toFixed(1) + ',' + (40 + r * Math.sin(a)).toFixed(1);
}).join(' ');

/** Medal SVG for a focus. Ring gradients gGold/gSteel/gDark/gShine are defined once in index.html. */
export function badge(icon, st, color, size) {
  const ring = st === 'done' ? 'url(#gGold)' : st === 'locked' || st === 'closed' ? 'url(#gDark)' : 'url(#gSteel)';
  return `<svg class="bd" viewBox="0 0 80 80" width="${size}" height="${size}" aria-hidden="true">
<polygon points="${ROSE}" fill="${ring}" stroke="#151510" stroke-width="1.5"/>
<circle cx="40" cy="40" r="27" fill="${esc(color)}" stroke="#0b0b08" stroke-width="2"/>
<circle cx="40" cy="40" r="27" fill="url(#gShine)"/>
<g transform="translate(22 22) scale(1.5)" fill="none" stroke="#f6eed6" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon] || ICONS[DEFAULT_ICON]}</g>
${st === 'closed' ? '<path d="M20 20L60 60M60 20L20 60" stroke="#cf4a3e" stroke-width="6" stroke-linecap="round"/>' : ''}
${st === 'done' ? '<circle cx="63" cy="63" r="11" fill="#d8b05c" stroke="#2a2210" stroke-width="2"/><path d="M57.5 63l4 4 7-8" stroke="#2a2210" stroke-width="3" fill="none" stroke-linecap="round"/>' : ''}
${st === 'locked' ? '<g transform="translate(55 55) scale(.75)" fill="#1d1d17" stroke="#9b968a" stroke-width="2"><rect x="4" y="11" width="16" height="11" rx="1"/><path d="M8 11V8a4 4 0 018 0v3" fill="none"/></g>' : ''}
</svg>`;
}

export const iconSvg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ICONS[DEFAULT_ICON]}</svg>`;
