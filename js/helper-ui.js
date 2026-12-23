// The helper on the tree: a small brass medal with a face, its speech bubble, and what its buttons do.
// What it says comes from helper.js.

import { store, mutate } from './store.js';
import { suggestions, answer, parsePlan, planTree, planRequest, reviewTip, reviewQuestion, HELP } from './helper.js';
import { AI_URL, AI_KEYS_PAGE, AI_MODELS, aiRequest, readReply, applyProposal, aiError, tryNext } from './ai.js';
import { aiPrompt } from './sync.js';
import { PALETTE } from './format.js';
import { esc, reviewView } from './views.js';
import { review, reviewSunday } from './logic.js';
import { PREFS, setPref } from './prefs.js';
import { $, modal, closeModal, toast } from './dialogs.js';
import { LS, lsGet, lsSet } from './device.js';

const TIP_KEY = 'focustree-helper-tip', REVIEW_KEY = 'focustree-review';
// Original drawing: the app's medal with a peaked cap, eyes and a moustache.
const FACE = `<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
<path d="M32 12l5 4 6-1 3 6 6 3-1 6 4 5-4 5 1 6-6 3-3 6-6-1-5 4-5-4-6 1-3-6-6-3 1-6-4-5 4-5-1-6 6-3 3-6 6 1z" fill="url(#gGold)" stroke="#151510" stroke-width="1.5"/>
<circle cx="32" cy="36" r="16" fill="#2e4450" stroke="#0b0b08" stroke-width="1.5"/>
<g class="eyes"><ellipse cx="26" cy="34" rx="3.6" ry="4.4" fill="#f4ecd4"/><ellipse cx="38" cy="34" rx="3.6" ry="4.4" fill="#f4ecd4"/><circle cx="26.8" cy="34.8" r="1.8" fill="#12140f"/><circle cx="38.8" cy="34.8" r="1.8" fill="#12140f"/></g>
<path d="M32 42c-3-2.5-8-1.5-10 1.5 4 .3 7 1.5 10-.2 3 1.7 6 .5 10 .2-2-3-7-4-10-1.5z" fill="#d2a94e"/>
<path d="M14 21c4-11 32-11 36 0l-3 3H17z" fill="#3a4030" stroke="#151510" stroke-width="1.5"/><path d="M15 23c8-3 26-3 34 0l-2 4c-8-3-22-3-30 0z" fill="#12140f"/><circle cx="32" cy="17" r="2.6" fill="url(#gGold)"/></svg>`;

let page, actions = [], turns = [], asking = null;
export const aiOn = () => !!lsGet(LS.aiKey);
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
    if (i.value.trim() && !asking) ask(i.value.trim());
  });
  showHelper();
}
export function showHelper() { root().hidden = !PREFS.helper; if (!PREFS.helper) closeHelper(); }

export function closeHelper() {
  asking?.abort(); asking = null;
  const inside = $('helperBubble').contains(document.activeElement);
  root().classList.remove('talk');
  $('helperBubble').innerHTML = '';
  $('helperFace').setAttribute('aria-expanded', false);
  if (inside) $('helperFace').focus();
}

function say(reply, focusInput) {
  actions = [...(reply.actions || [])];
  // Without an AI connected, wherever a chat would help, offer to connect one first.
  const chat = actions.findIndex(a => a.do === 'ai');
  if (chat >= 0 && !aiOn()) actions.splice(chat, 0, { label: 'Connect a free AI', do: 'connect' });
  $('helperBubble').innerHTML = `<button class="x" data-shut aria-label="Close">×</button><p aria-live="polite">${esc(reply.text)}</p>
${reply.items?.length ? `<ul class="plan-list">${reply.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
${actions.length ? `<div class="acts">${actions.map((a, i) => `<button class="btn${i ? '' : ' pri'}" data-do="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
<form class="ask"><input type="text" id="helperAsk" placeholder="${aiOn() ? 'Ask me anything' : 'Ask, or type a plan'}" aria-label="Ask Sarge" enterkeyhint="send" autocomplete="off"><button class="btn" aria-label="Send">Ask</button></form>`;
  root().classList.add('talk');
  $('helperFace').setAttribute('aria-expanded', true);
  // On a phone the keyboard would cover the answer, so the box is only focused with a real keyboard.
  if (focusInput && matchMedia('(hover: hover)').matches) $('helperAsk').focus();
}

/* ---------- the AI ---------- */

/** Answers typed text: with the AI when one is connected, otherwise (or when it fails) with the rules. */
async function ask(text) {
  const sel = page.selected();
  if (!aiOn()) return say(answer(text, store.doc, sel), true);
  const mine = asking = new AbortController(), share = PREFS.aiShare;
  say({ text: 'Thinking\u2026' }, true);
  $('helperBubble').classList.add('busy');
  let reply, failed = aiError(0);
  const timer = setTimeout(() => mine.abort(), 30000);
  try {
    for (const model of AI_MODELS) {
      const res = await fetch(AI_URL + 'chat/completions', {
        method: 'POST', signal: mine.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + lsGet(LS.aiKey) },
        body: JSON.stringify(aiRequest(text, { doc: store.doc, tree: sel.tree, focus: sel.focus, share, help: HELP, turns, model })),
      });
      const body = await res.json().catch(() => ({}));
      reply = res.ok ? readReply(body.choices?.[0]?.message?.content, store.doc, sel.tree?.id, share) : null;
      if (reply) break;
      failed = aiError(res.status, body.error?.message);
      if (!res.ok && !tryNext(res.status, body.error?.message)) break;
    }
  } catch { /* offline, blocked or too slow: failed says so */ }
  clearTimeout(timer);
  if (asking !== mine) return; // closed meanwhile
  asking = null;
  $('helperBubble').classList.remove('busy');
  if (reply) {
    // The proposal is part of what it said, so "make it shorter" works.
    turns.push({ role: 'user', content: text }, { role: 'assistant', content: [reply.text, ...reply.items].join('\n') });
    turns = turns.slice(-6);
    return say(reply, true);
  }
  const plain = answer(text, store.doc, sel);
  say({ text: `${failed.text} Without it: ${plain.text}`, actions: failed.key ? [{ label: 'Check the key', do: 'connect' }, ...plain.actions] : plain.actions }, true);
}

function apply(proposal) {
  const done = applyProposal(store.doc, proposal, PALETTE[store.doc.trees.length % PALETTE.length]);
  if (!done) { toast('That no longer fits', 'The tree has changed since. Ask Sarge again.'); return; }
  mutate(d => { const i = d.trees.findIndex(t => t.id === done.tree.id); if (i < 0) d.trees.push(done.tree); else d.trees[i] = done.tree; });
  if (proposal.kind === 'tree') page.addTree(done.tree.id); else page.goTo(done.tree.id, done.focus);
  toast('Added to ' + done.tree.name, 'The undo arrow takes it back.');
}

/** Connecting, checking and removing the AI key. */
export function connectUI() {
  const on = aiOn();
  modal(`<h2>${on ? 'Sarge\u2019s AI' : 'Give Sarge a real AI'}</h2>
<p>${on ? 'Connected to Groq.' : 'Sarge can use an AI model through Groq. It\u2019s free, with no card needed: about 100 questions a day.'}</p>
${on ? '' : `<ol class="hint"><li><a href="${AI_KEYS_PAGE}" target="_blank" rel="noopener noreferrer">Open console.groq.com/keys</a> and sign in.</li><li>Tap Create API Key, and copy the key.</li><li>Paste it here.</li></ol>`}
<label class="f"><span>${on ? 'Use another key' : 'Your Groq key'}</span><input type="password" id="aiKey" placeholder="gsk_\u2026" autocomplete="off" spellcheck="false"></label>
<label class="sw"><input type="checkbox" id="aiShare" ${PREFS.aiShare ? 'checked' : ''}> Let Sarge read the tree I\u2019m on</label>
<p class="hint">Each question goes to Groq over the internet. With this on, so do the open tree\u2019s titles, tasks, dates and progress, and the names of your other trees. Notes and rewards are never sent. Groq says it doesn\u2019t keep questions, except to look into faults or abuse. Don\u2019t give it anything secret.</p>
<p class="hint">The key stays on this device and isn\u2019t in your backups. Anyone using this device could use it.</p>
<div class="hint" id="aiKeyMsg" role="status"></div>
<div class="acts"><button class="btn pri" id="aiConnect">${on ? 'Save' : 'Connect'}</button>${on ? '<button class="btn warn" id="aiOff">Disconnect</button>' : ''}<button class="btn" data-m="close">Close</button></div>`);
  $('aiShare').onchange = e => { setPref('aiShare', e.target.checked); turns = []; };
  if (on) $('aiOff').onclick = () => { lsSet(LS.aiKey, ''); turns = []; closeModal(); toast('AI disconnected', 'Sarge follows simple rules again. You can also delete the key at console.groq.com/keys.'); };
  $('aiConnect').onclick = async () => {
    const key = $('aiKey').value.trim(), msg = $('aiKeyMsg'), b = $('aiConnect');
    if (!key) { if (on) closeModal(); else msg.textContent = 'Paste your key first.'; return; }
    if (!/^[\x21-\x7e]+$/.test(key)) { msg.textContent = 'That doesn\u2019t look like a key. Copy it again.'; return; }
    b.disabled = true; msg.textContent = 'Checking the key\u2026';
    let code = 0;
    try { code = (await fetch(AI_URL + 'models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000) })).status; } catch { /* 0: not reached */ }
    if (!b.isConnected) return; // the dialog was closed
    b.disabled = false;
    if (code !== 200) { msg.textContent = code ? aiError(code).text + ' Copy it again, or make a new one.' : 'Groq can\u2019t be reached. Check your connection.'; return; }
    lsSet(LS.aiKey, key); turns = [];
    closeModal();
    say({ text: 'AI connected. Tell me a goal and I\u2019ll draw up a plan, or ask what to do next.' }, true);
  };
}

/** One unasked tip a day (from Sunday to Tuesday, once, the weekly review instead), a few seconds after the app opens, and never over something else. */
export function dailyTip() {
  setTimeout(() => {
    const d = new Date(), today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    if (!PREFS.helper || lsGet(TIP_KEY) === today || helperOpen() || document.hidden) return;
    if ($('modal').classList.contains('on') || $('toast').classList.contains('on') || $('sheet').classList.contains('open') || $('treeView').hidden) return;
    lsSet(TIP_KEY, today);
    const sunday = reviewSunday(d), week = sunday && lsGet(REVIEW_KEY) !== sunday && reviewTip(store.doc, d);
    if (week) lsSet(REVIEW_KEY, sunday);
    say(week || suggestions(store.doc)[0], false);
  }, 4000);
}

function act(a) {
  if (!a) return;
  closeHelper();
  if (a.do === 'open') page.goTo(a.tree, a.focus);
  if (a.do === 'guide') page.guide();
  if (a.do === 'stats') page.stats();
  if (a.do === 'review') reviewUI();
  if (a.do === 'today') page.today();
  if (a.do === 'transfer') page.transfer();
  if (a.do === 'write') writePlan(a.goal);
  if (a.do === 'ai') askAi(a.goal);
  if (a.do === 'build') build(a.plan);
  if (a.do === 'connect') connectUI();
  if (a.do === 'apply') apply(a.proposal);
}

export function reviewUI() {
  const now = new Date(), r = review(store.doc, now), { tree } = page.selected();
  const sunday = reviewSunday(now);
  if (sunday) lsSet(REVIEW_KEY, sunday); // opened by hand: no need to offer it again this week
  modal(reviewView(r, { ai: aiOn() && PREFS.aiShare && PREFS.helper, treeName: tree.name }));
  $('mbox').querySelectorAll('[data-go]').forEach(b => b.onclick = () => { closeModal(); page.goTo(b.dataset.tree, b.dataset.go); });
  if ($('rvAi')) $('rvAi').onclick = () => { closeModal(); page.showTree(); if (!asking) ask(reviewQuestion(r, tree)); };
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
