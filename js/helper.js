// The helper's brain: what it suggests and how it answers. Rules only, worked out on this device; it
// is not an AI model and sends nothing anywhere. With a free AI connected (ai.js), typed questions go there
// first and these rules are the fallback. Pure functions: Node tests import this module.
//
// A reply is { text, actions }, where an action is { label, do, ... } and `do` is one of:
//   open (tree, focus) | edit (tree, focus) | write (goal) | ai (goal) | build (plan) | guide | stats | transfer | review | today

import { byId, status, openNow, dueInfo, dueText, nextDue, taskDone, taskProgress, stats, search, wouldClose, widgetData, review, todayList, TODAY_MAX } from './logic.js';
import { normalize } from './format.js';

const open = (tree, f, label = 'Open it') => ({ label, do: 'open', tree: tree.id, focus: f.id });
const q = s => `\u201c${s}\u201d`;
const firstTask = f => f.tasks.find(k => !k.done && !taskDone(k))?.text;

/** What to work on next: the same order as the home-screen widget. Null when nothing is open. */
function next(doc) {
  const top = widgetData(doc, 1).items[0];
  if (!top) return null;
  const tree = doc.trees.find(t => t.id === top.tree);
  return { tree, focus: byId(tree).get(top.focus) };
}

/** Things worth saying about these trees, most useful first. Each has an id, so a tip isn't repeated. */
export function suggestions(doc, now = new Date()) {
  const out = [], all = openNow(doc);
  const dated = all.map(x => ({ ...x, due: dueInfo(x.focus, now) })).filter(x => x.due && x.due.days <= 1).sort((a, b) => a.due.days - b.due.days);
  if (dated.length) {
    const { tree, focus, due } = dated[0], more = dated.length - 1;
    out.push({ id: 'due', text: `${dueText(due)}: ${q(focus.title)}.${more ? ` ${more} more ${more === 1 ? 'needs' : 'need'} attention soon.` : ''}`, actions: [open(tree, focus)] });
  }
  for (const { tree, focus, st } of all) {
    const left = focus.tasks.filter(k => !taskDone(k));
    if (st === 'active' && focus.tasks.length > 1 && left.length === 1 && !left[0].goal) {
      out.push({ id: 'almost', text: `One task left in ${q(focus.title)}: ${left[0].text}`, actions: [open(tree, focus)] });
      break;
    }
  }
  const empty = all.find(x => !x.focus.tasks.length);
  if (empty) out.push({ id: 'empty', text: `${q(empty.focus.title)} has no tasks, so it can\u2019t be completed yet.`, actions: [{ ...open(empty.tree, empty.focus, 'Add a task') }] });
  const { open: picks } = todayList(doc, now), today = { label: 'Today\u2019s list', do: 'today' };
  if (picks.length) out.push({ id: 'today', text: `On today\u2019s list: ${picks[0].task.text}.${picks.length > 1 ? ` ${picks.length - 1} more after that.` : ''}`, actions: [open(picks[0].tree, picks[0].focus), today] });
  const n = next(doc);
  if (n) {
    const task = firstTask(n.focus);
    const idle = !all.some(x => x.st === 'active');
    out.push({ id: 'next', text: `${idle ? 'Nothing is in progress. You could start with' : 'Next up:'} ${q(n.focus.title)}.${task ? ` First task: ${task}` : ''}`, actions: [open(n.tree, n.focus), ...(picks.length ? [] : [{ ...today, label: 'Plan today' }])] });
  } else out.push({ id: 'clear', text: 'Nothing is open right now. Shall we plan something new?', actions: [{ label: 'Plan something', do: 'write', goal: '' }] });
  return out;
}

/** Sarge's one-line invitation to the weekly review; null while nothing has been started. */
export function reviewTip(doc, now = new Date()) {
  if (!doc.trees.some(t => t.focuses.some(f => f.started))) return null;
  const r = review(doc, now), n = r.finished.length;
  const bits = [`${r.tasks} ${r.tasks === 1 ? 'task' : 'tasks'} ticked`, n && `${n} ${n === 1 ? 'focus' : 'focuses'} completed`, r.stuck.length && `${r.stuck.length} stuck`, r.due.length && `${r.due.length} due soon`].filter(Boolean);
  return { text: `Weekly review time. Last 7 days: ${bits.join(', ')}.`, actions: [{ label: 'Open the review', do: 'review' }] };
}

/** What the AI is asked from the review. It names only focuses of the open tree, which the AI may read. */
export function reviewQuestion(r, tree) {
  const names = rows => rows.filter(x => x.tree.id === tree.id).map(x => x.focus.title).join(', ') || 'none';
  return `Do my weekly review of this tree. Completed in the last 7 days: ${names(r.finished)}. No progress for two weeks or more: ${names(r.stuck)}. What should I focus on this week, and why? If something is stuck, propose smaller tasks for it.`;
}

/* ---------- plans: typed steps to a tree ---------- */

/**
 * Reads a goal and its steps. Either lines (the goal, then one step a line, with "- " for a task under
 * the step above), or one line: "Learn guitar: buy a guitar, learn 3 chords, play a song".
 * Returns { title, steps: [{ title, tasks }] }, or null without at least one step.
 */
export function parsePlan(text) {
  let lines = String(text).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (lines.length === 1) {
    const [, title, rest] = lines[0].match(/^([^:]+):\s*(.+)$/) || [];
    if (!rest) return null;
    lines = [title, ...rest.split(/\s*[,;]\s*|\s+then\s+/i).map(s => s.replace(/^(and|then)\s+/i, '')).filter(Boolean)];
  }
  const title = (lines.shift() || '').replace(/:$/, '').trim(), steps = [];
  for (const line of lines) {
    const task = line.match(/^[-*\u2022]\s*(.+)$/);
    if (task && steps.length) steps.at(-1).tasks.push(task[1]);
    else steps.push({ title: (task ? task[1] : line).replace(/^\d+[.)]\s*/, '').trim(), tasks: [] });
  }
  const real = steps.filter(s => s.title);
  return title && real.length ? { title: cap(title), steps: real.map(s => ({ ...s, title: cap(s.title) })) } : null;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/** A tree from a plan: the steps in one line, each unlocking the next. A step without tasks gets itself as its task. */
export function planTree(plan, id, color) {
  const focuses = plan.steps.map((s, i) => ({
    id: 's' + (i + 1), title: s.title, icon: i === plan.steps.length - 1 ? 'target' : i ? 'star' : 'flag', col: 1, row: i,
    requires: i ? ['s' + i] : [], tasks: (s.tasks.length ? s.tasks : [s.title]).map(text => ({ text, done: false })),
  }));
  return normalize({ trees: [{ id, name: plan.title, color, focuses }] }).doc.trees[0];
}

/** The request for an AI chat. Only the goal is sent along, never the trees on this device. */
export const planRequest = goal => `Make one new tree for this goal: ${goal}. Use 6 to 12 focuses, each with 2 to 4 concrete tasks, from the first small step to the goal itself. Where there is a real choice between two ways, make them exclusive. The file below has no trees yet; reply with a file that has only the new one, with a new "id" that fits the goal.`;

/* ---------- answers ---------- */

const GUIDE = { label: 'Open the guide', do: 'guide' };
const TOPICS = [
  [/\b(timer|pomodoro|grind|minutes)\b/, 'Open a focus and pick 15, 25 or 50 minutes under Grind timer. It keeps going while the app is closed, and the time is logged to that focus. Stop keeps the minutes so far.'],
  [/\b(streaks?|rest days?|miss(ed)? a day)\b/, 'Tick a task or use the timer each day to keep your streak. One missed day a week is a rest day and doesn\u2019t end it.', { label: 'Open stats', do: 'stats' }],
  [/\b(xp|levels?|experience)\b/, 'Each tick earns 10 XP, 25 timer minutes on a focus 10, and each completed focus 50. Your level is at the top, and Stats shows the level of each tree. Unticking a task takes its XP back.', { label: 'Open stats', do: 'stats' }],
  [/\bquests?\b/, 'Each day, Today offers up to three quests: a quick win, something due or stuck, and a step towards a big goal. Take them all, or swap one you don\u2019t want.', { label: 'Open Today', do: 'today' }],
  [/\btoday'?s? (list|screen|view|tab)\b/, 'Today holds up to five tasks you pick from any tree. Tap the sun next to a task, or open Today and tap Pick tasks. Ticked ones clear the next day.'],
  [/\b(clear|reset|untick|uncheck|start over|fresh start)\b/, 'Clear progress, in the menu, unticks every task and un-starts every focus in this tree or in all of them. The focuses stay.'],
  [/\b(cancel|stop|quit|abandon)\b/, 'A started focus stays started. The undo arrow at the top takes back a mistake. Clear progress, in the menu, resets a whole tree.'],
  [/\b(undo|mistake|reverse|oops)\b/, 'The arrow at the top undoes your last change, up to 60 steps. It starts empty each time the app opens.'],
  [/\b(goal|habit)\b/, 'In Edit, make a task Daily or Weekly, then type a number in its Goal box. With a goal of 14, a daily task is finished after 14 different days.'],
  [/\b(repeat|daily|weekly|every day|every week)\b/, 'In Edit, a task can be Daily or Weekly. It unticks itself when a new day or week starts.'],
  [/\b(due|deadline|date|remind|notification)/, 'Open a focus to set its due date. In Edit, single tasks have a date box too. Open now lists what\u2019s due first.'],
  [/\b(back ?up|export|import|share|another (phone|device)|move to|sync|merge)\b/, 'Import and export saves your trees to a file, and brings one in from another device. Your trees are only on this device, so keep a copy.', { label: 'Open it', do: 'transfer' }],
  [/\b(exclusive|red line|swords|closed|close)\b/, 'Two focuses joined by a red line are a choice: starting one closes the other. In Edit you can remove the link.'],
  [/\b(lock|locked|unlock)\b/, 'A locked focus opens when the focuses above it are completed. With a dashed line, any one of them is enough.'],
  [/\b(tidy|layout|organi[sz]e|messy|move|position)\b/, 'In Edit, drag a medal to move it. Tree settings has Tidy layout, which lines everything up for you.'],
  [/\b(delete|remove)\b/, 'Turn on Edit and open the focus: Delete focus is at the bottom. Tree settings can delete the whole tree.'],
  [/\b(add|new|create|edit|change|rename)\b/, 'Type under a focus\u2019s tasks to add one. Edit, at the top, changes titles, icons, links and everything else.'],
  [/\b(widget|home screen)\b/, 'The Android app has a home-screen widget. Add it from Settings.'],
  [/\b(sound|music|mute|text size|font|animation|settings?|hide you|turn you off)\b/, 'Settings, in the menu, has text size, sound, music and animations. You can hide me there too.'],
];
/** The how-to answers, which the AI gets as its facts about the app. */
export const HELP = TOPICS.map(([, text]) => text);
const NEXT = /\b(what('?s| is| should| do| can| now)?.*\b(next|now|do|start|first)|next|suggest|bored)\b/;
const PLAN = /^(please |can you |could you |help me |i want to |i want a )*(make|build|create|plan|draw up|write|start)\b.*|\b(new|a) (plan|tree) (for|to|about)\b/;
const STRIP = /^((please|can you|could you|help me|i want to|i want a|make|build|create|plan|draw up|write|start|me|a|an|my|new|tree|for|to|about|called)\b\s*)+:?\s*/i;

/** Answers what the person typed. sel: { tree, focus } that is open now, if any. */
export function answer(text, doc, sel = {}, now = new Date()) {
  const raw = String(text).trim(), t = raw.toLowerCase();
  if (!t) return suggestions(doc, now)[0];
  if (/^(hi|hello|hey|yo|good (morning|evening|afternoon))\b/.test(t) && t.length < 20) return { ...suggestions(doc, now)[0], text: 'Hello! ' + suggestions(doc, now)[0].text };
  if (/\b(who|what) are you\b|\bare you (an? )?(ai|bot|real|clippy)/.test(t)) return { text: 'I\u2019m Sarge, a small helper built into this app. On my own I follow simple rules and work offline; I\u2019m not an AI. Connect a free one and I can think up plans too.', actions: [{ label: 'Ask an AI chat', do: 'ai', goal: '' }] };

  const asks = /^(how|where|why|what|when|can i|do i|is there)\b|\?$/.test(t);
  if (/\bwhy\b/.test(t) && sel.focus) return explain(sel.tree, sel.focus);
  const plan = parsePlan(raw.replace(STRIP, ''));
  if (!asks && plan && (PLAN.test(t) || /\n/.test(raw) || plan.steps.length > 1)) return { text: `A tree called ${q(plan.title)} with ${plan.steps.length} ${plan.steps.length === 1 ? 'step' : 'steps'}, each opening the next. Shall I add it?`, actions: [{ label: 'Add the tree', do: 'build', plan }] };
  if (/^(plan|show|open|what'?s (on )?)?\s*(for )?(my )?(day|today)('?s)?( list)?\s*\??$/.test(t)) {
    const { open: picks } = todayList(doc, now);
    return { text: picks.length ? `On today\u2019s list: ${picks.map(x => x.task.text).join('; ')}.` : `Nothing is picked for today yet. Choose up to ${TODAY_MAX} tasks from any tree.`, actions: [{ label: picks.length ? 'Open the list' : 'Pick tasks', do: 'today' }] };
  }
  if (/\b(weekly|week'?s?) review\b|\breview\b.*\bweek\b|^review$|\bhow was my week\b/.test(t)) return reviewTip(doc, now) || { text: 'There\u2019s nothing to review yet. Tick a task or two first.', actions: [] };
  if (/\b(progress|streak|stats|how am i doing|how many)\b/.test(t)) {
    const s = stats(doc, now);
    return { text: `This week: ${s.week.tasks} ${s.week.tasks === 1 ? 'task' : 'tasks'} ticked and ${s.week.focuses} ${s.week.focuses === 1 ? 'focus' : 'focuses'} completed. ${s.streak ? `That\u2019s ${s.streak} ${s.streak === 1 ? 'day' : 'days'} in a row.` : 'Tick one today to start a streak.'}`, actions: [{ label: 'Open stats', do: 'stats' }] };
  }
  if (!asks && PLAN.test(t)) {
    const goal = raw.replace(STRIP, '').replace(/[.!]+$/, '').trim();
    return { text: goal ? `${q(cap(goal))}: good one. On my own I can\u2019t think up the steps. Write them here and I\u2019ll link them, or use a free AI.` : 'What\u2019s the goal? Write it with its steps, or let a free AI suggest them.', actions: [{ label: 'Write the steps', do: 'write', goal: cap(goal) }, { label: 'Ask an AI chat', do: 'ai', goal }] };
  }
  const topic = TOPICS.find(([re]) => re.test(t));
  if (asks && topic) return { text: topic[1], actions: [topic[2] || GUIDE] };
  if (NEXT.test(t)) { const s = suggestions(doc, now); return s.find(x => ['today', 'next', 'clear'].includes(x.id)); }
  const hits = search(doc, raw.replace(/^(find|open|show|search|where is|go to)\s+(me\s+|for\s+)?/i, '').replace(/\?$/, ''), 3);
  if (hits.length) return { text: hits.length === 1 ? 'I found this:' : 'I found these:', actions: hits.map(h => open(h.tree, h.focus, h.focus.title)) };
  if (topic) return { text: topic[1], actions: [topic[2] || GUIDE] };
  return { text: 'I don\u2019t know that one. Try \u201cwhat\u2019s next\u201d, \u201chow do due dates work\u201d or \u201cplan a trip: book, pack, go\u201d.', actions: [GUIDE, { label: 'Ask an AI chat', do: 'ai', goal: raw }] };
}

/** Why the open focus is in the state it's in. */
function explain(tree, f) {
  const m = byId(tree), st = status(f, m), done = id => m.get(id) && status(m.get(id), m) === 'done';
  if (st === 'closed') {
    const o = f.exclusiveWith.map(id => m.get(id)).find(x => x?.started);
    return { text: `${q(f.title)} is closed because you started ${q(o.title)}. To reopen it, use the undo arrow, or remove the link between them in Edit.`, actions: [open(tree, o, 'Open ' + o.title)] };
  }
  if (st === 'locked') {
    const need = f.requires.filter(id => m.has(id) && !done(id)).map(id => m.get(id));
    return { text: `${q(f.title)} needs ${f.requireAny && need.length > 1 ? 'any one of' : ''} ${need.map(x => q(x.title)).join(', ')} first.`.replace('  ', ' '), actions: need.slice(0, 3).map(x => open(tree, x, x.title)) };
  }
  if (st === 'done') return { text: `${q(f.title)} is completed. Well done.`, actions: [] };
  const p = taskProgress(f), shut = wouldClose(f, m), due = nextDue(f) && dueInfo(f);
  return { text: `${q(f.title)} is open, with ${p.done} of ${p.total} tasks finished.${due ? ' ' + dueText(due) + '.' : ''}${st === 'avail' && shut.length ? ` Starting it closes ${shut.map(x => q(x.title)).join(', ')}.` : ''}`, actions: [] };
}
