// Discovery PDF: a one-page summary of each discovery call (route, answers, checklists, notes).
// One run (#/discprint?run=ID) or every run on a path (#/discprint?path=ID). Print or "Save as PDF".

import { state } from './store.js';
import { getPath, runs, runStatus, CATEGORIES } from './discovery.js';
import { esc, fmtDate, todayISO, pluralize } from './utils.js';

const ui = { runId: null, pathId: null, status: 'all', latest: true, quiet: false };
let root = null;

export function mount(el, params = {}) {
  root = el;
  ui.runId = params.run || null;
  ui.pathId = params.path || null;
  el.onclick = (e) => { if (e.target.closest('[data-act="print"]')) window.print(); };
  el.onchange = (e) => {
    const t = e.target;
    if (t.id === 'dp-status') ui.status = t.value;
    if (t.id === 'dp-latest') ui.latest = t.checked;
    if (t.id === 'dp-quiet') ui.quiet = t.checked;
    update();
  };
  update();
}

function selected() {
  if (ui.runId) return runs().filter((r) => r.id === ui.runId);
  let list = runs(ui.pathId);
  if (ui.latest) {
    const by = new Map();
    for (const r of list) { const k = r.account.toLowerCase(); const x = by.get(k); if (!x || (r.updatedAt || '') > (x.updatedAt || '')) by.set(k, r); }
    list = [...by.values()];
  }
  if (ui.status !== 'all') list = list.filter((r) => runStatus(r).col === ui.status);
  return list.sort((a, b) => a.account.localeCompare(b.account));
}

const STATUS_TONE = { open: 'dp-s-open', qualified: 'dp-s-qualified', nurture: 'dp-s-nurture', notyet: 'dp-s-notyet' };
const STATUS_NAME = { open: 'In discovery', ...CATEGORIES };

/** The route as rows: each step visited, the answer taken, and that step's notes (once, on its last visit). */
function rows(r, p) {
  const visits = [...(r.path || []).map((x) => ({ id: x.id, a: x.a })), { id: r.at, a: null, current: true }];
  const lastVisit = new Map(visits.map((v, i) => [v.id, i]));
  const notes = r.notes || {};
  const out = visits.map((v, i) => ({ ...v, n: p.nodes[v.id], note: lastVisit.get(v.id) === i ? (notes[v.id] || '').trim() : '' }));
  // Notes on steps the run later backed out of
  const onRoute = new Set(visits.map((v) => v.id));
  const stray = Object.entries(notes).filter(([id, t]) => !onRoute.has(id) && t.trim()).map(([id, t]) => ({ code: p.nodes[id]?.code || id, title: p.nodes[id]?.title || 'Removed step', note: t.trim() }));
  return { out, stray };
}

function checklists(r, p) {
  const out = [];
  for (const [id, n] of Object.entries(p.nodes)) {
    const items = n.kind === 'gate' ? (n.gate || []).map(([t]) => [t, false]) : n.kind === 'action' ? n.checks || [] : null;
    if (!items) continue;
    const reached = r.at === id || (r.path || []).some((x) => x.id === id);
    if (!reached) continue;
    const ticks = r.checks?.[id] || [];
    out.push({ n, items: items.map(([t, rq], i) => ({ t, rq: n.kind === 'action' && rq, on: !!ticks[i] })) });
  }
  return out;
}

function sheet(r) {
  const p = getPath(r.pathId);
  if (!p) return '';
  const s = runStatus(r);
  const n = p.nodes[r.at];
  const { out, stray } = rows(r, p);
  const shown = ui.quiet ? out.filter((x) => x.note || x.current) : out;
  const lists = checklists(r, p);
  const finished = !!n && ((n.kind === 'end' && r.outcome === r.at) || !!r.done);
  const noteCount = out.filter((x) => x.note).length + stray.length;
  const facts = [
    ['Contact', r.contact], ['Run by', r.owner || r.by],
    ['Started', fmtDate(r.startedAt?.slice(0, 10))], ['Last updated', fmtDate((r.updatedAt || '').slice(0, 10))],
    ...(r.endedAt ? [['Ended', fmtDate(r.endedAt)]] : []),
  ].filter(([, v]) => v);
  return `<article class="dp-page">
    <header class="dp-head">
      <div>
        <p class="dp-kicker">${esc(p.name)} discovery · call summary${r.test ? ' · test run' : ''}</p>
        <h1>${esc(r.account)}</h1>
      </div>
      <span class="dp-status ${STATUS_TONE[s.col] || ''}">${esc(STATUS_NAME[s.col] || s.col)}</span>
    </header>
    <dl class="dp-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>

    <section class="dp-outcome">
      <h2>Where it stands</h2>
      <p><strong>${esc(finished ? s.label : `At ${n?.code || '?'}: ${n?.title || ''}`)}</strong>${n?.hint ? ` · ${esc(n.hint)}` : ''}</p>
      ${r.revisitOn ? `<p>Revisit on <strong>${esc(fmtDate(r.revisitOn))}</strong>.</p>` : ''}
      ${s.blocked ? '<p class="dp-warn">Required checklist items are still open.</p>' : ''}
    </section>

    <section>
      <h2>Route and notes <span class="dp-muted">· ${pluralize(out.length, 'step')}, ${pluralize(noteCount, 'note')}</span></h2>
      <table class="dp-route">
        <thead><tr><th class="dp-c-code">Step</th><th>Question</th><th class="dp-c-ans">Answer</th><th>Notes</th></tr></thead>
        <tbody>${shown.map((x) => `<tr class="${x.current ? 'dp-cur' : ''}">
          <td class="dp-c-code">${esc(x.n?.code || x.id)}</td>
          <td>${esc(x.n?.title || 'Removed step')}</td>
          <td class="dp-c-ans">${x.current ? `<em>${!finished ? 'Current step' : r.done ? esc(n.doneLabel || 'Done') : 'Ended here'}</em>` : esc(x.a || '')}</td>
          <td class="dp-note">${x.note ? esc(x.note) : '<span class="dp-muted">–</span>'}</td></tr>`).join('')}</tbody>
      </table>
      ${ui.quiet && shown.length < out.length ? `<p class="dp-muted">${pluralize(out.length - shown.length, 'step')} without notes hidden.</p>` : ''}
    </section>

    ${stray.length ? `<section><h2>Other notes</h2>${stray.map((x) => `<p class="dp-note"><strong>${esc(x.code)}</strong> ${esc(x.note)}</p>`).join('')}</section>` : ''}

    ${lists.length ? `<section class="dp-checks">${lists.map((l) => `<div><h2>${esc(l.n.code)} checklist</h2><ul>${l.items.map((i) => `<li class="${i.on ? 'on' : ''}"><span class="dp-box" aria-hidden="true">${i.on ? '✓' : ''}</span>${esc(i.t)}${i.rq && !i.on ? ' <span class="dp-warn">required</span>' : ''}</li>`).join('')}</ul></div>`).join('')}</section>` : ''}

    <footer class="dp-foot"><span>${esc(p.name)} path, version ${r.pathVersion || 1}${r.pathVersion && r.pathVersion !== p.version ? ` (now ${p.version})` : ''}</span><span>Prospect Q&amp;A Hub · prepared ${esc(fmtDate(todayISO()))} · ${esc(state.user?.email || '')}</span></footer>
  </article>`;
}

export function update() {
  if (!root) return;
  const list = selected();
  const p = ui.pathId ? getPath(ui.pathId) : list[0] ? getPath(list[0].pathId) : null;
  const back = ui.runId ? `#/discovery?run=${encodeURIComponent(ui.runId)}` : p ? `#/discovery?path=${encodeURIComponent(p.id)}` : '#/discovery';
  root.innerHTML = `
    <div class="page print-page">
      <div class="no-print summary-tools">
        <a class="btn" href="${back}">← Back</a>
        <div class="toolbar">
          ${ui.runId ? '' : `<label class="mini-field">Show
            <select class="select select-inline" id="dp-status">${[['all', 'All calls'], ['open', 'In discovery'], ['qualified', 'Qualified'], ['nurture', 'Nurture'], ['notyet', 'Not yet']].map(([k, l]) => `<option value="${k}" ${ui.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="radio-line"><input type="checkbox" id="dp-latest" ${ui.latest ? 'checked' : ''}>Latest call per account</label>`}
          <label class="radio-line"><input type="checkbox" id="dp-quiet" ${ui.quiet ? 'checked' : ''}>Only steps with notes</label>
        </div>
        <button type="button" class="btn btn-primary" data-act="print" ${list.length ? '' : 'disabled'}>Print or save as PDF</button>
      </div>
      <p class="no-print small muted">${list.length ? `${pluralize(list.length, 'page')}: one per call.` : ''} Very long notes can run onto a second page.</p>
      ${list.length ? list.map(sheet).join('') : '<div class="notice">No discovery calls match.</div>'}
    </div>`;
}
