// Import and export: the dialog, Copy for AI, the preview, and the reminder to export a backup.
// The merging itself is in sync.js.

import { store, replaceDoc } from './store.js';
import { normalize, parseImport } from './format.js';
import { importPreview, esc } from './views.js';
import { mergeDocs, replaceDocs, diffDocs, aiPrompt, AI_REQUESTS, isOlder, isUntouchedExample } from './sync.js';
import { PREFS } from './prefs.js';
import { $, modal, closeModal, toast } from './dialogs.js';
import { native, plugin, LS, lsGet, lsSet, guessDevice, deviceName, exportText, exportName, DAY } from './device.js';
import { autoBackup, autoText } from './android.js';

// What this needs from the page: tree() is the open tree, onReplaced() redraws after an import.
let page;
export const initTransfer = p => { page = p; };

function markExported() { lsSet(LS.exported, new Date().toISOString()); $('reminder').hidden = true; }

async function shareFile() {
  const text = exportText();
  if (native) {
    // Android app: write the file to the cache folder, then open the system share sheet.
    const { uri } = await plugin('Filesystem').writeFile({ path: exportName('json'), data: text, directory: 'CACHE', encoding: 'utf8' });
    await plugin('Share').share({ title: 'Focus tree backup', files: [uri], dialogTitle: 'Send your focus tree' });
    return true;
  }
  // Browsers only share some file types, so try .json first, then .txt.
  for (const file of [new File([text], exportName('json'), { type: 'application/json' }), new File([text], exportName('txt'), { type: 'text/plain' })]) {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'Focus tree backup' }); return true; }
  }
  return false;
}
function downloadFile() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportText()], { type: 'application/json' }));
  a.download = exportName('json');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function copyText(text, msgEl) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    $('ioText').value = text; $('ioText').select();
    msgEl.textContent = 'Copying was blocked. The text is in the box below: select all and copy it by hand.';
    return false;
  }
}

export function transferUI(prefill = '') {
  const cur = page.tree();
  modal(`<h2>Import and export</h2>
<p class="hint">${esc(store.saved)}. Your trees live only on this device, so send a copy somewhere now and then.</p>
<h3>Export</h3>
<div class="row">${native || navigator.canShare ? '<button class="btn pri" id="ioShare">Share file</button>' : ''}${native ? '' : '<button class="btn" id="ioDown">Download file</button>'}<button class="btn" id="ioCopy">Copy as text</button></div>
<label class="f"><span>This device's name (shown when the file is imported elsewhere)</span><input type="text" id="ioDevice" value="${esc(deviceName())}"></label>
${native ? `<h3>Automatic backup</h3><p class="hint" id="ioAutoText">${esc(autoText())}</p><div class="row"><button class="btn" id="ioAuto">Back up now</button></div>` : ''}
<h3>Copy for AI</h3>
<p class="hint">Copies your trees with instructions that keep the file in order. Paste it into any AI chat, then copy the AI's answer and import it below.</p>
<label class="f"><span>What to copy</span><select id="ioScope"><option value="tree">This tree: ${esc(cur.name)}</option><option value="all">All trees</option></select></label>
<label class="f"><span>What to ask</span><select id="ioAsk">${AI_REQUESTS.map(r => `<option value="${r.id}">${esc(r.label)}</option>`).join('')}</select></label>
<div class="row"><button class="btn" id="ioAi">Copy for AI</button></div>
<h3>Import</h3>
<p class="hint">Pick a file, or paste a file's text or an AI's answer. A backup from the old Life focus tree page works too. You'll see what changes before anything happens.</p>
<input type="file" id="ioFile" accept=".json,.txt,application/json,text/plain">
<textarea id="ioText" placeholder="Or paste here" spellcheck="false"></textarea>
<div id="ioMsg" class="hint" role="status"></div>
<div class="acts"><button class="btn pri" id="ioCheck">Check and preview</button><button class="btn" data-m="close">Close</button></div>`);
  $('ioText').value = prefill;
  const msg = $('ioMsg');
  $('ioDevice').onchange = e => lsSet(LS.device, e.target.value.trim() || guessDevice());
  if ($('ioShare')) $('ioShare').onclick = async () => {
    try { if (await shareFile()) { markExported(); msg.textContent = 'Shared.'; } else { downloadFile(); markExported(); msg.textContent = 'Sharing files is not available here, so the file was downloaded instead.'; } }
    catch (e) { if (e?.name !== 'AbortError' && !/cancel/i.test(e?.message || '')) msg.textContent = 'Sharing failed: ' + (e?.message || e); }
  };
  if ($('ioDown')) $('ioDown').onclick = () => { downloadFile(); markExported(); msg.textContent = 'Downloaded.'; };
  if ($('ioAuto')) $('ioAuto').onclick = async () => {
    const ok = await autoBackup(true);
    $('ioAutoText').textContent = autoText();
    msg.textContent = ok ? 'Saved a copy to Documents/Focus tree.' : 'The copy couldn\u2019t be saved.';
  };
  $('ioCopy').onclick = async () => { if (await copyText(exportText(), msg)) { markExported(); msg.textContent = 'Copied. Paste it somewhere safe, or into the app on your other device.'; } };
  $('ioAi').onclick = async () => {
    const ids = $('ioScope').value === 'tree' ? [page.tree().id] : null;
    const req = AI_REQUESTS.find(r => r.id === $('ioAsk').value) || AI_REQUESTS[0];
    if (!await copyText(aiPrompt(store.doc, ids, req.text), msg)) return;
    msg.textContent = req.id === 'own'
      ? 'Copied. Paste it into an AI chat and replace "WRITE WHAT YOU WANT CHANGED HERE" with your request.'
      : `Copied, asking to "${req.label.toLowerCase()}". Paste it into an AI chat, then import its answer below.`;
  };
  $('ioFile').onchange = async e => { const f = e.target.files[0]; if (f) { $('ioText').value = await f.text(); msg.textContent = `Loaded ${f.name}.`; } };
  $('ioCheck').onclick = () => {
    const text = $('ioText').value.trim();
    if (!text) { msg.textContent = 'Pick a file or paste something first.'; return; }
    const parsed = parseImport(text);
    if (!parsed.ok) { msg.textContent = parsed.error; return; }
    const { doc, errors, fixes } = normalize(parsed.value);
    if (errors.length) { msg.innerHTML = `<b>This file can't be imported:</b><ul>${errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`; return; }
    previewUI(doc, fixes, text);
  };
}

function previewUI(incoming, fixes, text) {
  const local = store.doc;
  const inIds = new Set(incoming.trees.map(t => t.id));
  const others = local.trees.filter(t => !inIds.has(t.id));
  // A fresh device's untouched example tree is offered for removal by default.
  let drop = others.length > 0 && others.every(isUntouchedExample);
  const render = () => {
    const opts = { dropMissing: drop };
    const merged = mergeDocs(local, incoming, opts), replaced = replaceDocs(local, incoming, opts);
    modal(importPreview({
      incoming, local, older: isOlder(incoming, local), fixes: [...fixes, ...merged.fixes],
      merge: diffDocs(local, merged.doc), replace: diffDocs(local, replaced.doc),
      others: others.map(t => t.name), drop, renamed: merged.renamed,
    }));
    if ($('impDrop')) $('impDrop').onchange = e => { drop = e.target.checked; render(); };
    $('impBack').onclick = () => transferUI(text);
    // Worked out again from the trees as they are now: another tab or the widget may have changed them since the preview.
    const apply = (combine, label) => {
      closeModal();
      replaceDoc(combine(store.doc, incoming, opts).doc);
      page.onReplaced();
      toast(label, 'Undo brings back what was here before.');
    };
    $('impMerge').onclick = () => apply(mergeDocs, 'Merged');
    $('impReplace').onclick = () => apply(replaceDocs, 'Replaced');
  };
  render();
}

/* ---------- weekly backup reminder (plan: "Open questions and risks") ---------- */

export function checkReminder() {
  const now = Date.now();
  if (!lsGet(LS.since)) lsSet(LS.since, new Date(now).toISOString());
  const changed = store.doc.savedAt, exported = lsGet(LS.exported);
  const lastSafe = Date.parse(exported || lsGet(LS.since));
  const due = PREFS.backupDays && changed && (!exported || exported < changed) && now - lastSafe > PREFS.backupDays * DAY && now > Number(lsGet(LS.snooze) || 0);
  $('reminder').hidden = !due;
  if (due) $('reminderText').textContent = exported ? `No backup for over ${PREFS.backupDays === 7 ? 'a week' : PREFS.backupDays + ' days'}.` : 'You haven\'t backed up your trees yet.';
}
$('reminder').addEventListener('click', e => {
  if (e.target.id === 'remindNow') transferUI();
  if (e.target.id === 'remindLater') { lsSet(LS.snooze, String(Date.now() + 3 * DAY)); $('reminder').hidden = true; }
});
