// The helper on the tree: a small brass medal with a face, its speech bubble, and what its buttons do.
// What it says comes from helper.js.

import { store, mutate } from './store.js';
import { suggestions, answer, parsePlan, planTree, planRequest } from './helper.js';
import { aiPrompt } from './sync.js';
import { PALETTE } from './format.js';
import { esc } from './views.js';
import { PREFS } from './prefs.js';
import { $, modal, closeModal, toast } from './dialogs.js';
import { lsGet, lsSet } from './device.js';

const TIP_KEY = 'focustree-helper-tip';
// Original drawing: the app's medal with a peaked cap, eyes and a moustache.
const FACE = `<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
<path d="M32 12l5 4 6-1 3 6 6 3-1 6 4 5-4 5 1 6-6 3-3 6-6-1-5 4-5-4-6 1-3-6-6-3 1-6-4-5 4-5-1-6 6-3 3-6 6 1z" fill="url(#gGold)" stroke="#151510" stroke-width="1.5"/>
<circle cx="32" cy="36" r="16" fill="#2e4450" stroke="#0b0b08" stroke-width="1.5"/>
<g class="eyes"><ellipse cx="26" cy="34" rx="3.6" ry="4.4" fill="#f4ecd4"/><ellipse cx="38" cy="34" rx="3.6" ry="4.4" fill="#f4ecd4"/><circle cx="26.8" cy="34.8" r="1.8" fill="#12140f"/><circle cx="38.8" cy="34.8" r="1.8" fill="#12140f"/></g>
<path d="M32 42c-3-2.5-8-1.5-10 1.5 4 .3 7 1.5 10-.2 3 1.7 6 .5 10 .2-2-3-7-4-10-1.5z" fill="#d2a94e"/>
<path d="M14 21c4-11 32-11 36 0l-3 3H17z" fill="#3a4030" stroke="#151510" stroke-width="1.5"/><path d="M15 23c8-3 26-3 34 0l-2 4c-8-3-22-3-30 0z" fill="#12140f"/><circle cx="32" cy="17" r="2.6" fill="url(#gGold)"/></svg>`;

let page, actions = [];
const root = () => $('helper');
export const helperOpen = () => root().classList.contains('talk');

/** page: { selected(), goTo(tree, focus), addTree(tree), guide(), stats(), transfer(prefill) } */
export function initHelper(p) {
  page = p;
  root().innerHTML = `<div class="bubble" id="helperBubble" role="region" aria-label="Sarge, the helper"></div><button class="face" id="helperFace" aria-label="Sarge, the helper" aria-expanded="false" title="Ask Sarge">${FACE}</button>`;
  $('helperFace').onclick = () => (helperOpen() ? closeHelper() : say(suggestions(store.doc)[0], true));
  root().addEventListener('click', e => {
    const b = e.target.closest('[data-do]');
    if (b) act(actions[+b.dataset.do]);
    if (e.target.closest('[data-shut]')) closeHelper();
  });
  root().addEventListener('submit', e => {
    e.preventDefault();
    const i = $('helperAsk');
    if (i.value.trim()) say(answer(i.value, store.doc, page.selected()), true);
  });
  showHelper();
}
export function showHelper() { root().hidden = !PREFS.helper; if (!PREFS.helper) closeHelper(); }

export function closeHelper() {
  const inside = $('helperBubble').contains(document.activeElement);
  root().classList.remove('talk');
  $('helperBubble').innerHTML = '';
  $('helperFace').setAttribute('aria-expanded', false);
  if (inside) $('helperFace').focus();
}

function say(reply, focusInput) {
  actions = reply.actions || [];
  $('helperBubble').innerHTML = `<button class="x" data-shut aria-label="Close">×</button><p aria-live="polite">${esc(reply.text)}</p>
${actions.length ? `<div class="acts">${actions.map((a, i) => `<button class="btn${i ? '' : ' pri'}" data-do="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
<form class="ask"><input type="text" id="helperAsk" placeholder="Ask, or type a plan" aria-label="Ask Sarge" enterkeyhint="send" autocomplete="off"><button class="btn" aria-label="Send">Ask</button></form>`;
  root().classList.add('talk');
  $('helperFace').setAttribute('aria-expanded', true);
  // On a phone the keyboard would cover the answer, so the box is only focused with a real keyboard.
  if (focusInput && matchMedia('(hover: hover)').matches) $('helperAsk').focus();
}

/** One unasked tip a day, a few seconds after the app opens, and never over something else. */
export function dailyTip() {
  setTimeout(() => {
    const d = new Date(), today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    if (!PREFS.helper || lsGet(TIP_KEY) === today || helperOpen() || document.hidden) return;
    if ($('modal').classList.contains('on') || $('toast').classList.contains('on') || $('sheet').classList.contains('open') || $('treeView').hidden) return;
    lsSet(TIP_KEY, today);
    say(suggestions(store.doc)[0], false);
  }, 4000);
}

function act(a) {
  if (!a) return;
  closeHelper();
  if (a.do === 'open') page.goTo(a.tree, a.focus);
  if (a.do === 'guide') page.guide();
  if (a.do === 'stats') page.stats();
  if (a.do === 'transfer') page.transfer();
  if (a.do === 'write') writePlan(a.goal);
  if (a.do === 'ai') askAi(a.goal);
  if (a.do === 'build') build(a.plan);
}

function build(plan) {
  let id = plan.title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan', n = 1;
  const base = id;
  while (store.doc.trees.some(t => t.id === id)) id = `${base}-${++n}`;
  const t = planTree(plan, id, PALETTE[store.doc.trees.length % PALETTE.length]);
  mutate(d => d.trees.push(t));
  page.addTree(t.id);
  toast('Added: ' + t.name, 'Use Edit to add branches, icons and more tasks.');
}

function writePlan(goal) {
  modal(`<h2>Plan it</h2><p>Write the goal, then one step on each line. Start a line with - to put a task inside the step above.</p>
<textarea id="planText" class="plan" rows="9" aria-label="Goal and steps" placeholder="Learn guitar&#10;Get a guitar&#10;- Compare prices&#10;- Buy one&#10;Learn three chords&#10;Play a whole song">${goal ? esc(goal) + '\n' : ''}</textarea>
<div class="hint" id="planMsg" role="status"></div>
<div class="acts"><button class="btn pri" id="planGo">Make the tree</button><button class="btn" data-m="close">Cancel</button></div>`);
  const box = $('planText');
  box.focus(); box.setSelectionRange(box.value.length, box.value.length);
  $('planGo').onclick = () => {
    const plan = parsePlan(box.value);
    if (!plan) { $('planMsg').textContent = 'Write the goal on the first line and at least one step below it.'; return; }
    closeModal();
    build(plan);
  };
}

function askAi(goal) {
  modal(`<h2>Ask an AI chat</h2><p>This makes a request you can paste into any AI chat, such as a free one. It contains only the goal you write here, not your trees.</p>
<label class="f"><span>Your goal</span><input type="text" id="aiGoal" value="${esc(goal || '')}" placeholder="Learn guitar in three months"></label>
<ol class="hint"><li>Copy the request and paste it into the chat.</li><li>Copy the whole answer.</li><li>Come back here and tap Paste the answer.</li></ol>
<div class="hint" id="aiMsg" role="status"></div><textarea id="aiText" class="plan" aria-label="Request to copy" readonly hidden></textarea>
<div class="acts"><button class="btn pri" id="aiCopy">Copy the request</button><button class="btn" id="aiPaste">Paste the answer</button></div>`);
  $('aiGoal').focus();
  $('aiCopy').onclick = async () => {
    const g = $('aiGoal').value.trim();
    if (!g) { $('aiMsg').textContent = 'Write your goal first.'; return; }
    const text = aiPrompt({ trees: [] }, null, planRequest(g));
    try { await navigator.clipboard.writeText(text); $('aiMsg').textContent = 'Copied. Paste it into an AI chat.'; }
    catch { $('aiText').hidden = false; $('aiText').value = text; $('aiText').select(); $('aiMsg').textContent = 'Copying was blocked. Select the text below and copy it by hand.'; }
  };
  $('aiPaste').onclick = () => page.transfer();
}
