// Dialogs, confirm steps and the short messages at the bottom. Knows nothing about trees.

import { esc } from './views.js';

export const $ = id => document.getElementById(id);

// While a dialog is open the page behind it is inert, so Tab and screen readers stay inside.
// Closing gives focus back to whatever had it. Every dialog gets a close button that stays in view.
let opener = null, asking = false;
const behind = on => { for (const el of document.body.children) if (el.id !== 'modal' && el.id !== 'toast') el.inert = on; };
export function modal(html) {
  const box = $('mbox');
  asking = false;
  if (!$('modal').classList.contains('on')) opener = document.activeElement;
  box.innerHTML = '<button class="x box-x" data-m="close" aria-label="Close">×</button>' + html;
  const h = box.querySelector('h2');
  if (h) { h.id = 'mTitle'; h.tabIndex = -1; }
  $('modal').classList.add('on');
  behind(true);
  box.scrollTop = 0;
  h?.focus({ preventScroll: true });
}
export function closeModal() {
  if (!$('modal').classList.contains('on')) return;
  $('modal').classList.remove('on');
  behind(false);
  opener?.focus?.({ preventScroll: true });
  opener = null;
}
/** A confirm step. danger: the action deletes something, so its button is red and Cancel has the focus. */
export function ask(title, body, okLabel, ok, danger = false) {
  modal(`<h2>${esc(title)}</h2><p>${body}</p><div class="acts"><button class="btn ${danger ? 'warn' : 'pri'}" id="mOk">${esc(okLabel)}</button><button class="btn" id="mNo" data-m="close">Cancel</button></div>`);
  asking = true;
  $(danger ? 'mNo' : 'mOk').focus();
  $('mOk').onclick = () => { closeModal(); ok(); };
}
/** Closes a confirm step, which is about a focus or tree that may just have been replaced. Other dialogs stay. */
export const closeAsk = () => { if (asking) closeModal(); };
let toastTimer;
const hideToast = () => $('toast').classList.remove('on');
/** A short message at the bottom. action = {label, run} adds a button (such as Undo) and keeps it up longer. */
export function toast(head, body, action) {
  $('toast').innerHTML = `<div class="toast-text"><b>${esc(head)}</b>${esc(body)}</div>`
    + (action ? `<button class="btn" id="toastAct">${esc(action.label)}</button>` : '');
  if (action) $('toastAct').onclick = () => { hideToast(); action.run(); };
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 8000 : 4200);
}

$('modal').addEventListener('click', e => { if (e.target === $('modal') || e.target.closest('[data-m="close"]')) closeModal(); });
