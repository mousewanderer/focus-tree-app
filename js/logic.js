// Focus rules (plan: "How it works"). Pure functions over focustree data; Node tests import this.
//
// A focus's state is derived from its tasks and links every time, never stored:
//   done    started, at least one task, every task ticked
//   active  started
//   closed  an exclusive partner is started
//   avail   requirements met (all of them, or any one when requireAny)
//   locked  otherwise
// Links resolve within one tree only.

export const LABEL = { locked: 'Locked', avail: 'Available', active: 'In progress', done: 'Completed', closed: 'Path closed' };

export const byId = tree => new Map(tree.focuses.map(f => [f.id, f]));

export const isDone = f => f.started && f.tasks.length > 0 && f.tasks.every(k => k.done);

export function status(f, m) {
  if (isDone(f)) return 'done';
  if (f.started) return 'active';
  if (f.exclusiveWith.some(id => m.get(id)?.started)) return 'closed';
  const req = f.requires.filter(id => m.has(id));
  const met = !req.length || (f.requireAny ? req.some(id => isDone(m.get(id))) : req.every(id => isDone(m.get(id))));
  return met ? 'avail' : 'locked';
}

export function progress(focuses) {
  return { done: focuses.filter(isDone).length, total: focuses.length };
}

export function docProgress(doc) {
  return progress(doc.trees.flatMap(t => t.focuses));
}

/** Every available or in-progress focus across all trees, in tree order (the "Open now" list). */
export function openNow(doc) {
  const out = [];
  for (const tree of doc.trees) {
    const m = byId(tree);
    for (const focus of tree.focuses) {
      const st = status(focus, m);
      if (st === 'avail' || st === 'active') out.push({ tree, focus, st });
    }
  }
  return out;
}

/** Exclusive partners that starting this focus would close. */
export const wouldClose = (f, m) => f.exclusiveWith.map(id => m.get(id)).filter(o => o && !o.started);

/** Focuses that became available because `f` was completed. `beforeDone` = ids done before the change. */
export function unlockedBy(tree, f, beforeDone) {
  const m = byId(tree);
  return tree.focuses.filter(x => x.id !== f.id && !beforeDone.has(x.id) && x.requires.includes(f.id) && status(x, m) === 'avail');
}
