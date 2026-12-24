// The in-app guide: how the tree works and how to do each thing. Text only, no event handling.
// Update it when a feature changes. Sections are closed by default, except the first.

import { badge } from './icons.js';
import { LABEL } from './logic.js';

const STATES = [
  ['avail', 'You can start it now.'],
  ['active', 'You started it. The bar on its plate shows how many tasks are ticked.'],
  ['done', 'Every task is ticked. The focuses below it can open.'],
  ['locked', 'A focus above it has to be completed first.'],
  ['closed', 'You started the other path. To reopen this one, use the undo arrow, or remove the red link in Edit.'],
];
const line = (cls, dash = '') => `<svg class="g-line" viewBox="0 0 56 12" width="56" height="12" aria-hidden="true"><path d="M2 6H54" class="cable-case"${dash}/><path d="M2 6H54" class="cable ${cls}"${dash}/></svg>`;
const DASH = ' stroke-dasharray="8 6"';
const list = items => `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>`;

/** native: running inside the Android app, where backups and reminders work differently. */
export function guideView(native) {
  const sections = [
    ['Start here', `<p>Each medal is a <b>focus</b>: one step of a bigger plan, with a few tasks inside.</p><ol>
<li>Tap a medal to open it.</li><li>Tick a task. The focus starts by itself.</li><li>Tick the last task to complete it and open the focuses below.</li></ol>
<p><b>Open now</b>, at the bottom, lists everything you can work on across all your trees.</p>`],
    ['What the medals mean', `<ul class="g-states">${STATES.map(([st, text]) => `<li>${badge('flag', st, '#2e4450', 48)}<span class="grow"><span class="chip ${st}">${LABEL[st]}</span><span class="g-text">${text}</span></span></li>`).join('')}</ul>`],
    ['What the lines mean', `<ul class="g-lines">
<li>${line('')}<span>Solid: every focus above must be completed. The line turns brass when one is.</span></li>
<li>${line('', DASH)}<span>Dashed: any one of the focuses above is enough.</span></li>
<li>${line('excl')}<span>Red, with swords: you can take only one of the two. Starting one closes the other.</span></li></ul>`],
    ['Move around', list(['Drag to move the map. Pinch, or use the mouse wheel, to zoom.', 'The target button steps through the open focuses in this tree.', 'Drag the handle on the bottom panel up to expand it, or down to close it. A tap on the handle works too.', '<b>Search</b>, in the menu, looks through titles, notes and tasks in every tree.'])],
    ['Add and change things', list(['Type in <b>Add a task</b> under a focus\u2019s tasks to add one quickly.', '<b>Edit</b>, at the top, changes everything else: titles, icons, links and tasks. Drag a medal to move it, or a task\u2019s handle to reorder tasks.', '<b>Add focus below</b>, in Edit, makes the next step already linked.', '<b>New tree</b>, in the menu, starts a blank tree or a ready-made one.', 'The arrow at the top undoes the last change, up to 60 steps.'])],
    ['Due dates and repeating tasks', list([`Set a due date inside a focus. ${native ? 'You get a notification that morning; Settings changes the time.' : 'It shows in Open now and as a clock on the medal. Notifications come only from the Android app.'}`, 'One task can have its own due date: in Edit, use the date box under the task. Open now sorts by whichever date comes first.', 'In Edit, a task can be Daily or Weekly. It unticks itself when a new day or week starts.', 'Give a repeating task a goal to build a habit: with a goal of 14, a daily task is finished after you tick it on 14 days. They don\u2019t have to be in a row.', 'When every task in a focus is finished, the focus is completed and its tasks stop repeating.'])],
    ...(native ? [['Home-screen widget', `<p>It shows one open focus and its next task: due dates first, then what you have in progress. Tap the box to tick the task, or anywhere else to open that focus. The arrow steps to the next one.</p><p>Add it from <b>Settings</b>, or press and hold an empty spot on your home screen and choose Widgets.</p>`]] : []),
    ['Sarge, the helper', `<p>Tap the medal with the cap on the tree. Ask what\u2019s next, how something works, or why a focus is closed.</p><p>Type a plan and Sarge makes the tree: <b>Learn guitar: get one, learn three chords, play a song</b>.</p><p>On its own, Sarge follows simple rules and works offline. In Settings you can <b>give Sarge a real AI</b> for free: then it makes plans from a goal, adds steps to a tree and splits big tasks. It shows what it would add, and nothing changes until you tap Add. Your questions, and the open tree if you allow it, then go to Groq.</p><p>You can also hide Sarge in Settings.</p>`],
    ['Grind timer', `<p>For work that takes longer than one sitting. Open a focus and pick 15, 25 or 50 minutes. The time left shows above the bottom bar, and it goes on while the app is closed${native ? ', with a notification when it ends' : ''}. The minutes are logged to that focus. <b>Stop</b> keeps the ones so far.</p>`],
    ['Streak and rest days', `<p>Tick a task or use the timer each day to build a streak. One missed day a week is a rest day: it doesn\u2019t end the streak. <b>Stats</b> says whether you have used it.</p>`],
    ['XP and levels', `<p>Each tick earns 10 XP, every 25 timer minutes on a focus 10, and each completed focus 50. Your level is at the top of the screen, and <b>Stats</b> shows how far the next one is and the level of each tree.</p><p>XP is counted from your ticks, so unticking a task, clearing progress or deleting a focus takes its XP away.</p>`],
    ['Today', `<p>Pick up to five tasks from any tree and work from one short list. Tap the sun next to a task, or open <b>Today</b> and tap <b>Pick tasks</b>.</p><p>Each day Today also offers up to three <b>daily quests</b>: a quick win, something due or stuck, and a step towards a big goal. Take them all, or swap the ones that don\u2019t suit you.</p><p>Unfinished tasks stay until you tick them or tap their sun again. Ticked ones clear the next day.${native ? ' The home-screen widget shows this list first.' : ''}</p>`],
    ['Weekly review', `<p><b>Weekly review</b>, in the menu, looks back at the last 7 days: what you completed, what\u2019s stuck and what\u2019s due. It suggests three focuses for the week ahead; tap one to open it.</p><p>Sarge offers it once a week, from Sunday. A focus is stuck when it\u2019s in progress but nothing was ticked for two weeks.</p>`],
    ['Start fresh', `<p><b>Clear progress</b>, in the menu, unticks every task and sets every focus back to not started, in this tree or in all of them. Your focuses stay.</p>`],
    ['Keep your trees safe', `<p>Your trees are stored only on this device. There is no account. Only Sarge\u2019s AI, if you connect it, gets to read the open tree.</p>${list([
      native ? 'Once a week, if anything changed, a copy goes to Documents/Focus tree on this phone.' : 'Use <b>Import and export</b> to download a copy now and then. Clearing this site\u2019s data deletes your trees.',
      'Send a copy to another device too, in case this one is lost.'])}`],
    ['Move to another device', `<ol><li>Here, open <b>Import and export</b> and ${native ? 'share' : 'share or download'} the file.</li><li>On the other device, open Import and export and pick the file.</li><li>Choose <b>Merge</b> to keep the progress from both, or <b>Replace</b> to use the file\u2019s version.</li></ol><p>You see what will change before anything happens.</p>`],
    ['Plan with an AI chat', `<ol><li>In Import and export, choose what to ask and tap <b>Copy for AI</b>.</li><li>Paste it into any AI chat.</li><li>Copy the answer, paste it under Import and tap <b>Check and preview</b>.</li><li>Choose <b>Replace</b> to apply the AI\u2019s changes.</li></ol><p>Whatever you paste into a chat goes to that AI service, so leave out anything private.</p>`],
    ...(native ? [] : [['Keyboard shortcuts', `<ul class="g-keys"><li><kbd>/</kbd> or <kbd>Ctrl K</kbd><span>Search</span></li><li><kbd>Ctrl Z</kbd><span>Undo</span></li><li><kbd>?</kbd><span>This guide</span></li><li><kbd>Esc</kbd><span>Close what\u2019s on top</span></li></ul>`]]),
  ];
  return `<h2>Guide</h2><div class="guide">${sections.map(([title, html], i) => `<details${i ? '' : ' open'}><summary>${title}</summary><div>${html}</div></details>`).join('')}</div>
<div class="acts"><button class="btn pri" data-m="close">Close</button></div>`;
}
