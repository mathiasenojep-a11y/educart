

/* ---------- 1. Setup & data ---------- */
const $  = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const KEY = 'edusmart-v1';

let S = { subjects: [], assignments: [], grades: [], plans: [], classes: [] };  // all app data
let cur = 'dashboard';                          // current view
let F = { q: '', sub: '', st: '', when: '' };   // assignment filters
let pending = null;                             // action waiting for delete confirmation

try { const r = localStorage.getItem(KEY); if (r) S = Object.assign(S, JSON.parse(r)); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };


/* ---------- 2. Small helpers ---------- */
const uid = () => Math.random().toString(36).slice(2, 9);

const iso = d => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 6e4);
  return z.toISOString().slice(0, 10);
};
const today   = () => iso(new Date());
const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const weekday = () => (new Date().getDay() + 6) % 7;   // Monday = 0
const fmt = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

const pct = g => g.score / g.max * 100;
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const letter = p => p >= 90 ? 'A' : p >= 80 ? 'B' : p >= 70 ? 'C' : p >= 60 ? 'D' : 'F';
const col = p => p >= 80 ? 'var(--ok)' : p >= 60 ? 'var(--acc)' : 'var(--bad)';

const subName = id => {
  const s = S.subjects.find(x => x.id === id);
  return s ? s.name : id ? 'Removed subject' : 'General';
};

// average % per subject (only subjects that have grades)
const stats = () => S.subjects
  .map(s => { const g = S.grades.filter(x => x.sub === s.id).map(pct); return { s, n: s.name, p: avg(g), c: g.length }; })
  .filter(x => x.p !== null);

const find = (k, id) => S[k].find(x => x.id === id);
const rm   = (k, id) => S[k] = S[k].filter(x => x.id !== id);

// DOM helpers
const show = (id, on) => { $('#' + id).hidden = !on; };       // show/hide an element by id
const txt  = (id, v)  => { $('#' + id).textContent = v; };    // set text of an element by id

// Clone a <template> and fill its data-f="..." elements with text.
// If dataId is given, every [data-act] button inside gets data-id="dataId".
function fromTpl(tplId, text = {}, dataId) {
  const node = $('#' + tplId).content.firstElementChild.cloneNode(true);
  for (const k in text) {
    const el = node.querySelector(`[data-f="${k}"]`);
    if (el) el.textContent = text[k];
  }
  if (dataId) node.querySelectorAll('[data-act]').forEach(b => b.dataset.id = dataId);
  return node;
}

function toast(m) {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('on');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove('on'), 1800);
}

// save, redraw the current view, show a message
const commit = m => { save(); go(cur); toast(m); };

// keep every <select data-subjects> in sync with the subject list
function fillSubjectSelects() {
  $$('select[data-subjects]').forEach(sel => {
    const keep = sel.value;
    sel.querySelectorAll('[data-dyn]').forEach(o => o.remove());
    S.subjects.forEach(s => {
      const o = new Option(s.name + ' (' + s.code + ')', s.id);
      o.dataset.dyn = 1;
      sel.add(o);
    });
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
  });
}


/* ---------- 3. Building repeated pieces from the templates ---------- */
function assignmentRow(a) {
  const overdue = !a.done && a.due < today();
  const state = a.done ? 'ok' : overdue ? 'bad' : a.due === today() ? 'acc' : '';
  const status = a.done ? 'Completed'
               : overdue ? 'Overdue since ' + fmt(a.due)
               : a.due === today() ? 'Due today' : 'Due ' + fmt(a.due);

  const el = fromTpl('tpl-assignment', { title: a.title, desc: a.desc, subject: subName(a.sub), status }, a.id);
  el.classList.toggle('dn', !!a.done);
  el.querySelector('[data-f="desc"]').hidden = !a.desc;
  if (state) el.querySelector('[data-f="status"]').classList.add(state);

  const chk = el.querySelector('.chk');
  chk.textContent = a.done ? '✓' : '';
  chk.setAttribute('aria-pressed', !!a.done);
  chk.setAttribute('aria-label', a.done ? 'Mark as pending' : 'Mark as completed');
  return el;
}

function barRow(x) {
  const el = fromTpl('tpl-bar', { name: x.n, pct: Math.round(x.p) + '%' });
  const fill = el.querySelector('i');
  fill.style.width = Math.round(x.p) + '%';
  fill.style.background = col(x.p);
  return el;
}

function gradeRow(g) {
  const p = pct(g);
  const el = fromTpl('tpl-grade', {
    title: g.title,
    subject: subName(g.sub),
    score: `${+g.score}/${+g.max}`,
    pct: `${Math.round(p)}% ${letter(p)}`
  }, g.id);
  el.querySelector('.grade-pill').style.background = col(p);
  return el;
}

function classCard(c, removable) {
  const el = fromTpl('tpl-class', { subject: subName(c.sub), time: `${c.start} to ${c.end}`, room: c.room || '' }, c.id);
  el.querySelector('[data-act]').hidden = !removable;
  return el;
}

function planRow(p) {
  const el = fromTpl('tpl-plan', { title: p.title, notes: p.notes, subject: subName(p.sub), mins: p.mins + ' min' }, p.id);
  el.classList.toggle('dn', !!p.done);
  el.querySelector('[data-f="notes"]').hidden = !p.notes;
  const chk = el.querySelector('.chk');
  chk.textContent = p.done ? '✓' : '';
  chk.setAttribute('aria-pressed', !!p.done);
  return el;
}


/* ---------- 4. Views: fill each section of index.html with data ---------- */
function alist() {   // the filtered assignment list
  const t = today(), q = F.q.toLowerCase(), w = addDays(7);
  const r = S.assignments.filter(a =>
    (!q || (a.title + a.desc).toLowerCase().includes(q)) &&
    (!F.sub || a.sub === F.sub) &&
    (!F.st || (F.st === 'done') === !!a.done) &&
    (!F.when || (F.when === 'overdue' ? !a.done && a.due < t
               : F.when === 'today'   ? a.due === t
               : F.when === 'week'    ? a.due >= t && a.due <= w
               : a.due > w))
  ).sort((a, b) => (a.done - b.done) || a.due.localeCompare(b.due));

  $('#alist').replaceChildren(...r.map(assignmentRow));
  show('asg-nomatch', !r.length && S.assignments.length > 0);
  show('asg-none', !S.assignments.length);
}

const render = {

  dashboard() {
    const has = S.subjects.length > 0;
    show('dash-welcome', !has);
    show('dash-main', has);
    if (!has) return;

    const p  = S.assignments.filter(a => !a.done);
    const od = p.filter(a => a.due < today()).length;
    const av = avg(S.grades.map(pct));

    // 7-day strip
    $('#strip').replaceChildren(...[...Array(7)].map((_, i) => {
      const d = addDays(i), n = p.filter(a => a.due === d).length, dt = new Date(d + 'T00:00');
      const el = fromTpl('tpl-day', {
        weekday: dt.toLocaleDateString(undefined, { weekday: 'short' }),
        date: dt.getDate(),
        count: n ? n + ' due' : 'Clear'
      });
      el.classList.toggle('now', i === 0);
      return el;
    }));

    // tiles
    txt('t-subjects', S.subjects.length);
    txt('t-pending', p.length);
    txt('t-pending-sub', od ? od + ' overdue' : 'None overdue');
    txt('t-done', S.assignments.length - p.length);
    txt('t-avg', av == null ? '–' : Math.round(av) + '%');
    txt('t-avg-sub', av == null ? 'No grades yet' : 'Grade ' + letter(av));

    // due soon
    const soon = [...p].sort((a, b) => a.due.localeCompare(b.due)).slice(0, 5);
    $('#due-soon').replaceChildren(...soon.map(assignmentRow));
    show('due-soon', soon.length > 0);
    show('due-empty', !soon.length);

    // performance bars
    const st = stats();
    $('#perf-bars').replaceChildren(...st.map(barRow));
    show('perf-empty', !st.length);

    // today's classes
    const cl = S.classes.filter(c => +c.day === weekday()).sort((a, b) => a.start.localeCompare(b.start));
    $('#today-classes').replaceChildren(...cl.map(c => classCard(c, false)));
    show('today-empty', !cl.length);
  },

  subjects() {
    const has = S.subjects.length > 0;
    show('subjects-empty', !has);
    show('subjects-grid', has);
    $('#subjects-grid').replaceChildren(...S.subjects.map(s => {
      const g = S.grades.filter(x => x.sub === s.id).map(pct);
      const av = avg(g);
      const n = S.assignments.filter(a => a.sub === s.id && !a.done).length;
      return fromTpl('tpl-subject', {
        code: s.code,
        name: s.name,
        desc: s.desc || 'No description.',
        summary: `${n} pending, average ${av == null ? 'not graded' : Math.round(av) + '%'}`
      }, s.id);
    }));
  },

  assignments() {
    const has = S.subjects.length > 0;
    show('asg-nosub', !has);
    show('asg-main', has);
    if (!has) return;
    $('#q').value = F.q;
    $('#fs').value = F.sub;
    $('#ft').value = F.st;
    $('#fw').value = F.when;
    alist();
  },

  grades() {
    const has = S.subjects.length > 0;
    show('grades-nosub', !has);
    show('grades-empty', has && !S.grades.length);
    show('grades-main', has && S.grades.length > 0);
    if (!has || !S.grades.length) return;

    const st = stats().sort((a, b) => b.p - a.p);
    const av = avg(S.grades.map(pct));
    const lo = st[st.length - 1];

    txt('g-avg', Math.round(av) + '%');
    txt('g-avg-sub', 'Grade ' + letter(av));
    txt('g-best', st[0].n);
    txt('g-best-sub', Math.round(st[0].p) + '%');
    show('g-worst-tile', st.length > 1);
    txt('g-worst', lo.n);
    txt('g-worst-sub', Math.round(lo.p) + '%');
    txt('g-count', S.grades.length);

    $('#g-bars').replaceChildren(...st.map(barRow));
    $('#g-list').replaceChildren(...S.grades.slice().reverse().map(gradeRow));
  },

  timetable() {
    const has = S.subjects.length > 0;
    show('tt-nosub', !has);
    show('tt-empty', has && !S.classes.length);
    show('week', has && S.classes.length > 0);
    if (!has || !S.classes.length) return;

    $$('#week .col').forEach(colEl => {
      const i = +colEl.dataset.day;
      const c = S.classes.filter(x => +x.day === i).sort((a, b) => a.start.localeCompare(b.start));
      colEl.classList.toggle('now', i === weekday());
      colEl.querySelector('.col-body').replaceChildren(...c.map(x => classCard(x, true)));
      colEl.querySelector('.col-none').hidden = c.length > 0;
    });
  },

  planner() {
    show('pl-empty', !S.plans.length);
    show('pl-main', S.plans.length > 0);
    if (!S.plans.length) return;

    const t = today(), w = addDays(7);
    const wk = S.plans.filter(p => p.date >= t && p.date <= w);
    const mins = wk.reduce((s, p) => s + +p.mins, 0);
    const dates = [...new Set(S.plans.map(p => p.date))].sort();

    txt('p-hours', Math.round(mins / 6) / 10 + ' hrs');
    txt('p-hours-sub', wk.length + ' activities planned');
    txt('p-done', S.plans.filter(p => p.done).length);
    txt('p-done-sub', 'of ' + S.plans.length);

    $('#pl-days').replaceChildren(...dates.map(d => {
      const day = fromTpl('tpl-plan-day', { label: d === t ? 'Today' : fmt(d) });
      day.querySelector('ul').replaceChildren(...S.plans.filter(p => p.date === d).map(planRow));
      return day;
    }));
  }
};

// switch to a view
function go(v) {
  if (!render[v]) v = 'dashboard';
  cur = v;
  $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  $$('#nav a').forEach(a => {
    a.classList.toggle('on', a.dataset.v === v);
    a.toggleAttribute('aria-current', a.dataset.v === v);
  });
  fillSubjectSelects();
  render[v]();
}


/* ---------- 5. Dialogs & form validation ---------- */
// Open one of the <dialog> forms from index.html with starting values.
function openForm(dialogId, title, init, onSave, editId = '') {
  fillSubjectSelects();
  const d = $('#' + dialogId), f = d.querySelector('form');
  f.reset();
  f.querySelectorAll('.err').forEach(e => e.textContent = '');
  d.querySelector('h2').textContent = title;
  for (const k in init) { const el = f.elements.namedItem(k); if (el) el.value = init[k]; }
  d._onSave = onSave;
  d.dataset.editId = editId;
  d.showModal();
}

// Extra checks per form (fields marked "required" in the HTML are checked automatically)
const CHECKS = {
  'dlg-subject':    (d, id) => ({ code: S.subjects.some(s => s.id !== id && s.code.toLowerCase() === d.code.toLowerCase()) ? 'That code is already used.' : '' }),
  'dlg-assignment': d => ({ due: isNaN(new Date(d.due)) ? 'Enter a valid date.' : '' }),
  'dlg-grade':      d => ({
    score: isNaN(d.score) || d.score < 0 ? 'Enter a score of 0 or more.'
         : d.max && +d.score > +d.max ? 'Score can’t be higher than the maximum.' : '',
    max:   isNaN(d.max) || d.max <= 0 ? 'Maximum must be above 0.' : ''
  }),
  'dlg-class':      d => ({ end: d.end <= d.start ? 'End time must be after the start time.' : '' }),
  'dlg-plan':       d => ({ mins: isNaN(d.mins) || d.mins < 5 || d.mins > 600 ? 'Enter between 5 and 600 minutes.' : '' })
};

document.addEventListener('submit', e => {
  const f = e.target, d = f.closest('dialog');
  if (!d || !CHECKS[d.id]) return;
  e.preventDefault();

  const data = Object.fromEntries(new FormData(f));
  for (const k in data) data[k] = data[k].trim();

  const errs = {};
  [...f.elements].forEach(el => { if (el.required && !data[el.name]) errs[el.name] = 'This field is required.'; });
  const extra = CHECKS[d.id](data, d.dataset.editId);
  for (const k in extra) if (extra[k] && !errs[k]) errs[k] = extra[k];

  f.querySelectorAll('.err').forEach(x => x.textContent = errs[x.dataset.e] || '');
  const bad = Object.keys(errs)[0];
  if (bad) { f.elements.namedItem(bad).focus(); return; }

  d._onSave(data);
  d.close();
});

// Delete confirmation dialog
function ask(msg, onConfirm) {
  pending = onConfirm;
  txt('confirm-msg', msg);
  $('#dlg-confirm').showModal();
}

// Grades, classes and assignments need a subject to belong to
function needSubject() {
  if (S.subjects.length) return false;
  go('subjects');
  toast('Add a subject first');
  return true;
}


/* ---------- 6. Actions (buttons use data-act="...") ---------- */
const A = {
  'add-sub'()   { openForm('dlg-subject', 'Add subject', {}, d => { S.subjects.push({ id: uid(), ...d }); commit('Subject added'); }); },
  'edit-sub'(id){ const s = find('subjects', id); openForm('dlg-subject', 'Edit subject', s, d => { Object.assign(s, d); commit('Subject updated'); }, id); },
  'del-sub'(id) {
    ask('This also removes the subject’s assignments, grades and classes.', () => {
      rm('subjects', id);
      ['assignments', 'grades', 'classes'].forEach(k => S[k] = S[k].filter(x => x.sub !== id));
      S.plans.forEach(p => { if (p.sub === id) p.sub = ''; });
      commit('Subject deleted');
    });
  },

  'add-asg'()   { if (needSubject()) return; openForm('dlg-assignment', 'Add assignment', { due: today() }, d => { S.assignments.push({ id: uid(), done: false, ...d }); commit('Assignment added'); }); },
  'edit-asg'(id){ const a = find('assignments', id); openForm('dlg-assignment', 'Edit assignment', a, d => { Object.assign(a, d); commit('Assignment updated'); }); },
  'del-asg'(id) { ask('Delete this assignment?', () => { rm('assignments', id); commit('Assignment deleted'); }); },
  'toggle-asg'(id) { const a = find('assignments', id); a.done = !a.done; commit(a.done ? 'Marked as completed' : 'Marked as pending'); },

  'add-grade'() { if (needSubject()) return; openForm('dlg-grade', 'Add grade', { max: 100 }, d => { S.grades.push({ id: uid(), ...d, score: +d.score, max: +d.max }); commit('Grade added'); }); },
  'del-grade'(id){ ask('Delete this grade?', () => { rm('grades', id); commit('Grade deleted'); }); },

  'add-class'() { if (needSubject()) return; openForm('dlg-class', 'Add class', { day: 0 }, d => { S.classes.push({ id: uid(), ...d }); commit('Class added'); }); },
  'del-class'(id){ rm('classes', id); commit('Class removed'); },

  'add-plan'()  { openForm('dlg-plan', 'Add study activity', { date: today(), mins: 45 }, d => { S.plans.push({ id: uid(), done: false, ...d }); commit('Activity added'); }); },
  'toggle-plan'(id){ const p = find('plans', id); p.done = !p.done; commit(p.done ? 'Activity completed' : 'Marked as pending'); },
  'del-plan'(id){ rm('plans', id); commit('Activity deleted'); },

  clear()   { F = { q: '', sub: '', st: '', when: '' }; go('assignments'); },
  close(id, btn) { btn.closest('dialog').close(); },
  confirm() { $('#dlg-confirm').close(); if (pending) pending(); pending = null; },

  sample() {
    const m = uid(), p = uid(), e = uid(), c = uid();
    S.subjects = [
      { id: m, name: 'Mathematics',        code: 'MAT201', desc: 'Calculus and linear algebra.' },
      { id: p, name: 'Physics',            code: 'PHY110', desc: 'Mechanics and waves.' },
      { id: e, name: 'English Literature', code: 'ENG150', desc: 'Modern novels and essay writing.' },
      { id: c, name: 'Chemistry',          code: 'CHE120', desc: 'Organic chemistry basics.' }
    ];
    const a = (t, s, d, x) => ({ id: uid(), title: t, sub: s, due: addDays(d), desc: '', done: !!x });
    S.assignments = [
      a('Problem set 5', m, -1), a('Lab report: pendulum', p, 1), a('Essay draft', e, 3),
      a('Reaction mechanisms quiz', c, 6), a('Integration worksheet', m, -4, 1), a('Reading response', e, -2, 1)
    ];
    const g = (s, t, x, y) => ({ id: uid(), sub: s, title: t, score: x, max: y });
    S.grades = [
      g(m, 'Midterm', 82, 100), g(m, 'Quiz 2', 17, 20), g(p, 'Lab 1', 88, 100), g(p, 'Midterm', 71, 100),
      g(e, 'Essay 1', 45, 50), g(c, 'Quiz 1', 13, 20), g(c, 'Midterm', 64, 100)
    ];
    S.classes = [
      [m, 0, '09:00', '10:30', 'A12'], [p, 0, '11:00', '12:30', 'Lab 3'], [e, 1, '10:00', '11:30', 'B4'],
      [c, 2, '13:00', '14:30', 'Lab 1'], [m, 3, '09:00', '10:30', 'A12'], [p, 4, '10:00', '11:30', 'Lab 3']
    ].map(x => ({ id: uid(), sub: x[0], day: x[1], start: x[2], end: x[3], room: x[4] }));
    S.plans = [
      { id: uid(), title: 'Review integration techniques', sub: m, date: today(),     mins: 45, notes: '', done: false },
      { id: uid(), title: 'Draft essay outline',           sub: e, date: addDays(1), mins: 30, notes: '', done: false },
      { id: uid(), title: 'Practice mechanisms',           sub: c, date: addDays(2), mins: 60, notes: '', done: false }
    ];
    commit('Sample data loaded');
  }
};


/* ---------- 7. Events & start-up ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && A[b.dataset.act]) A[b.dataset.act](b.dataset.id, b);
});

// assignment search + filters
document.addEventListener('input', e => {
  const map = { q: 'q', fs: 'sub', ft: 'st', fw: 'when' };
  if (map[e.target.id]) { F[map[e.target.id]] = e.target.value; alist(); }
});

addEventListener('hashchange', () => { go(location.hash.slice(1)); scrollTo(0, 0); });
go(location.hash.slice(1));