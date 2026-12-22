// Tree view: draws one tree on a grid and handles pan, pinch zoom, wheel zoom and,
// in edit mode, dragging a focus to a new grid spot.
//
// The board is laid out at scale 1 in board pixels; the viewport applies
// translate(x, y) scale(s) to it. Grid spot (col, row) maps to board pixels via nodeLeft/nodeTop.

import { badge, SWORDS } from './icons.js';
import { byId, status, isDone, LABEL, dueInfo, dueText } from './logic.js';

export const COLW = 150, ROWH = 150, PAD = 24, NW = 128;
const MIN_S = 0.25, MAX_S = 2, TAP_SLOP = 8;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const nodeLeft = f => PAD + f.col * COLW + (COLW - NW) / 2;
export const nodeTop = f => PAD + f.row * ROWH + 10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function boardSize(tree) {
  const mx = Math.max(3, ...tree.focuses.map(f => f.col)), my = Math.max(2, ...tree.focuses.map(f => f.row));
  return { w: PAD * 2 + (mx + 1) * COLW, h: PAD * 2 + (my + 1) * ROWH };
}

export function renderBoard(el, tree, { sel, edit }) {
  const m = byId(tree), { w, h } = boardSize(tree);
  el.style.width = w + 'px';
  el.style.height = h + 'px';
  el.classList.toggle('editing', edit);
  let lines = '';
  // Requires links: an orthogonal cable from the parent's plate to the child's medal, drawn as a dark
  // casing under a coloured core so it reads on the map. Brass once the parent is done; dashed for "any one of".
  for (const f of tree.focuses) for (const id of f.requires) {
    const p = m.get(id);
    if (!p) continue;
    const x1 = nodeLeft(p) + NW / 2, y1 = nodeTop(p) + 116, x2 = nodeLeft(f) + NW / 2, y2 = nodeTop(f) + 2;
    const mid = Math.max(y1 + 6, y2 - 22), d = `M${x1} ${y1} V${mid} H${x2} V${y2}`, met = isDone(p);
    const dash = f.requireAny ? ' stroke-dasharray="8 6"' : '';
    lines += `<path d="${d}" class="cable-case"${dash}/><path d="${d}" class="cable ${met ? 'met' : ''}"${dash}/>`;
  }
  // Exclusive links: one oxblood line per pair, sealed with crossed swords in the middle.
  const seen = new Set();
  for (const f of tree.focuses) for (const id of f.exclusiveWith) {
    const o = m.get(id), k = [f.id, id].sort().join('|');
    if (!o || seen.has(k)) continue;
    seen.add(k);
    const a = f.col <= o.col ? f : o, z = a === f ? o : f;
    if (a.row === z.row && tree.focuses.some(q => q.row === a.row && q.col > a.col && q.col < z.col)) continue;
    let x1 = nodeLeft(a) + NW / 2, y1 = nodeTop(a) + 38, x2 = nodeLeft(z) + NW / 2, y2 = nodeTop(z) + 38;
    if (a.row === z.row) { x1 += 40; x2 -= 40; }
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    lines += `<path d="M${x1} ${y1}L${x2} ${y2}" class="cable-case"/><path d="M${x1} ${y1}L${x2} ${y2}" class="cable excl"/>`
      + `<circle cx="${cx}" cy="${cy}" r="13" class="excl-seal"/><path transform="translate(${cx - 8.5} ${cy - 8.5}) scale(.0332)" d="${SWORDS}" fill="#f1d9b8"/>`;
  }
  el.innerHTML = `<svg class="lines" width="${w}" height="${h}" aria-hidden="true">${lines}</svg>` + tree.focuses.map(f => {
    const st = status(f, m), dn = f.tasks.filter(k => k.done).length, tot = f.tasks.length;
    // A clock on the medal when the due date is within 3 days (brass) or has passed (oxblood).
    const due = dueInfo(f), pip = due && due.level !== 'later' ? `<svg class="pip ${due.level}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M10 5.5V10l3 2"/></svg>` : '';
    return `<button class="node ${st}${sel === f.id ? ' sel' : ''}" data-id="${esc(f.id)}" style="left:${nodeLeft(f)}px;top:${nodeTop(f)}px" aria-label="${esc(f.title)}, ${LABEL[st]}, ${dn} of ${tot} tasks${due ? ', ' + dueText(due).toLowerCase() : ''}">${badge(f.icon, st, tree.color, 76)}${pip}<span class="plate">${esc(f.title)}${st === 'active' && tot ? `<span class="pb"><i style="width:${dn / tot * 100}%"></i></span>` : ''}</span></button>`;
  }).join('');
}

/**
 * Pan and zoom for the board inside the viewport.
 * cb.onTap(id) when a focus is tapped, cb.onTapEmpty() for empty board,
 * cb.onMove(id, col, row) when a focus is dropped on a new spot (edit mode only), cb.isEdit().
 */
export function panZoom(viewport, board, cb) {
  const view = { x: 0, y: 0, s: 1 };
  const pts = new Map();
  let g = null, suppressUntil = 0, inset = 0; // inset: viewport pixels covered by the open sheet

  const size = () => ({ w: board.offsetWidth, h: board.offsetHeight, vw: viewport.clientWidth, vh: viewport.clientHeight });
  function apply() {
    const { w, h, vw, vh } = size(), cw = w * view.s, ch = h * view.s, m = 60;
    view.x = cw + 2 * m <= vw ? (vw - cw) / 2 : clamp(view.x, vw - cw - m, m);
    view.y = ch + 2 * m <= vh - inset ? (vh - inset - ch) / 2 : clamp(view.y, vh - inset - ch - m, m);
    board.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`;
  }
  const local = e => { const r = viewport.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function zoomAt(s, px, py) {
    s = clamp(s, MIN_S, MAX_S);
    const wx = (px - view.x) / view.s, wy = (py - view.y) / view.s;
    view.s = s; view.x = px - wx * s; view.y = py - wy * s;
    apply();
  }
  const pair = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  const startPan = p => { g = { type: 'pan', sx: p.x, sy: p.y, vx: view.x, vy: view.y, moved: false }; };

  viewport.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const p = local(e);
    pts.set(e.pointerId, p);
    if (pts.size === 1) {
      const nodeEl = e.target.closest('.node');
      if (nodeEl && cb.isEdit()) g = { type: 'node', id: nodeEl.dataset.id, el: nodeEl, sx: p.x, sy: p.y, ox: parseFloat(nodeEl.style.left), oy: parseFloat(nodeEl.style.top), moved: false };
      else startPan(p);
    } else if (pts.size === 2) {
      if (g?.type === 'node') { g.el.style.left = g.ox + 'px'; g.el.style.top = g.oy + 'px'; }
      const q = pair();
      g = { type: 'pinch', d0: q.d, s0: view.s, wx: (q.x - view.x) / view.s, wy: (q.y - view.y) / view.s, moved: true };
    }
  });

  addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId) || !g) return;
    const p = local(e);
    pts.set(e.pointerId, p);
    if (g.type === 'pinch' && pts.size >= 2) {
      const q = pair();
      view.s = clamp(g.s0 * q.d / g.d0, MIN_S, MAX_S);
      view.x = q.x - g.wx * view.s; view.y = q.y - g.wy * view.s;
      apply();
      return;
    }
    const dx = p.x - g.sx, dy = p.y - g.sy;
    if (!g.moved && Math.abs(dx) + Math.abs(dy) > TAP_SLOP) g.moved = true;
    if (!g.moved) return;
    if (g.type === 'pan') { view.x = g.vx + dx; view.y = g.vy + dy; apply(); viewport.classList.add('panning'); }
    else if (g.type === 'node') { g.el.style.left = g.ox + dx / view.s + 'px'; g.el.style.top = g.oy + dy / view.s + 'px'; g.el.classList.add('dragging'); }
  });

  function end(e) {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (!pts.size) viewport.classList.remove('panning');
    if (!g) return;
    if (g.type === 'pinch') {
      if (pts.size === 1) { startPan([...pts.values()][0]); g.moved = true; }
      else if (!pts.size) { g = null; suppressUntil = performance.now() + 350; }
      return;
    }
    if (pts.size) return;
    if (g.moved) suppressUntil = performance.now() + 350;
    if (g.type === 'node' && g.moved) {
      const col = Math.max(0, Math.round((parseFloat(g.el.style.left) - PAD - (COLW - NW) / 2) / COLW));
      const row = Math.max(0, Math.round((parseFloat(g.el.style.top) - PAD - 10) / ROWH));
      cb.onMove(g.id, col, row);
    }
    g = null;
  }
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);

  // Taps arrive as clicks (keyboard Enter too). A click right after a drag or pinch is ignored.
  viewport.addEventListener('click', e => {
    if (performance.now() < suppressUntil) return;
    const n = e.target.closest('.node');
    if (n) cb.onTap(n.dataset.id); else cb.onTapEmpty();
  });

  viewport.addEventListener('wheel', e => {
    e.preventDefault();
    const p = local(e);
    zoomAt(view.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y);
  }, { passive: false });

  return {
    view,
    apply,
    set(v) { Object.assign(view, v); apply(); },
    setInset(px) { inset = px; },
    zoomBy(f) { const { vw, vh } = size(); zoomAt(view.s * f, vw / 2, vh / 2); },
    fit() {
      const { w, h, vw, vh } = size();
      view.s = clamp(Math.min(vw / w, (vh - inset) / h, 1), MIN_S, MAX_S);
      apply();
    },
    /** Puts a focus at the horizontal centre, a third of the way down (the sheet may cover the rest). */
    focusOn(f, s = view.s) {
      const { vw, vh } = size();
      view.s = clamp(s, MIN_S, MAX_S);
      view.x = vw / 2 - (nodeLeft(f) + NW / 2) * view.s;
      view.y = vh * 0.3 - (nodeTop(f) + 40) * view.s;
      apply();
    },
    /** Pans just enough to keep a focus clear of the open sheet. */
    reveal(f) {
      const { vh } = size();
      const top = view.y + nodeTop(f) * view.s, bottom = top + 120 * view.s, room = vh - inset - 12;
      if (bottom > room) { view.y -= bottom - room; apply(); }
      else if (top < 12) { view.y += 12 - top; apply(); }
    },
  };
}
