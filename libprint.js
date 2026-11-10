// Library PDF: a clean, print-ready page of exactly what the Library shows. Print or "Save as PDF".

import { state } from './store.js';
import { accountOf, verdictLabel, themeById, themeHex } from './model.js';
import { currentView } from './library.js';
import { esc, fmtDate, todayISO, pluralize } from './utils.js';

const ui = { answers: true, group: 'none' };
let root = null;

export function mount(el) {
  root = el;
  el.onclick = (e) => {
    if (e.target.closest('[data-act="print"]')) window.print();
  };
  el.onchange = (e) => {
    if (e.target.id === 'pr-answers') ui.answers = e.target.checked;
    if (e.target.id === 'pr-group') ui.group = e.target.value;
    update();
  };
  update();
}

const themeName = (i) => (i.themeId ? themeById(i.themeId)?.name : '') || '';

function entry(i, score) {
  const t = i.themeId ? themeById(i.themeId) : null;
  const meta = [
    accountOf(i), i.askedAt ? fmtDate(i.askedAt) : '', i.answeredBy, i.topic,
  ].filter(Boolean).map(esc).join(' · ');
  return `<article class="pr-q">
    <div class="pr-q-head"><span class="pr-id">#${i.id}</span>
      <h3>${esc(i.question)}</h3>
      <span class="pr-tags">${i.verdict ? `<span class="vbadge v-${i.verdict}">${verdictLabel(i.verdict)}</span>` : ''}${i.standard ? '<span class="badge badge-ok">Approved</span>' : ''}${score != null ? `<span class="pr-score">${score}% match</span>` : ''}</span></div>
    ${ui.answers ? `<p class="pr-a">${esc(i.answer)}</p>` : ''}
    <p class="pr-meta">${t ? `<span class="theme-dot" style="--tc:${themeHex(t)}"></span> ${esc(t.name)} · ` : ''}${meta}</p>
  </article>`;
}

function grouped(list, scoreOf = () => null) {
  if (ui.group === 'none') return list.map((i) => entry(i, scoreOf(i))).join('');
  const keyOf = ui.group === 'theme' ? (i) => themeName(i) || 'No theme' : (i) => i.topic || 'No category';
  const groups = new Map();
  list.forEach((i) => { const k = keyOf(i); (groups.get(k) || groups.set(k, []).get(k)).push(i); });
  const keys = [...groups.keys()].sort((a, b) => (a.startsWith('No ') ? 1 : b.startsWith('No ') ? -1 : a.localeCompare(b)));
  return keys.map((k) => `<section class="pr-group"><h2>${esc(k)} <span class="muted">· ${groups.get(k).length}</span></h2>${groups.get(k).map((i) => entry(i, scoreOf(i))).join('')}</section>`).join('');
}

export function update() {
  if (!root) return;
  const v = currentView();
  const scores = new Map(v.meaning.map((m) => [m.item.id, m.score]));
  const n = v.list.length + v.meaning.length;
  root.innerHTML = `
    <div class="page print-page">
      <div class="no-print summary-tools">
        <a class="btn" href="#/library">← Library</a>
        <div class="toolbar">
          <label class="radio-line"><input type="checkbox" id="pr-answers" ${ui.answers ? 'checked' : ''}>Include answers</label>
          <label class="mini-field">Group by
            <select class="select select-inline" id="pr-group">
              ${[['none', 'Nothing'], ['theme', 'Theme'], ['category', 'Category']].map(([k, l]) => `<option value="${k}" ${ui.group === k ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
        </div>
        <button type="button" class="btn btn-primary" data-act="print" ${n ? '' : 'disabled'}>Print or save as PDF</button>
      </div>
      ${n ? '' : '<div class="notice no-print">The Library shows no questions with the current filters. Go back and change them.</div>'}
      <article class="summary-sheet pr-sheet">
        <header class="summary-head">
          <div><h1>Prospect Q&amp;A: questions</h1>
            <p class="muted">${pluralize(v.list.length, 'question')}${v.list.length !== v.total ? ` of ${v.total}` : ''}${v.meaning.length ? ` + ${v.meaning.length} related by meaning` : ''} · sorted ${esc(v.sort || 'newest first')} · prepared ${esc(fmtDate(todayISO()))}</p>
            ${v.filters.length ? `<p class="pr-filters">${v.filters.map(esc).join(' · ')}</p>` : '<p class="pr-filters muted">All questions, no filters</p>'}
          </div>
        </header>
        ${grouped(v.list)}
        ${v.meaning.length ? `<section class="pr-group"><h2>Related by meaning <span class="muted">· not exact matches for the search</span></h2>${grouped(v.meaning.map((m) => m.item), (i) => scores.get(i.id))}</section>` : ''}
        <footer class="summary-foot muted">Prospect Q&amp;A Hub · ${esc(state.user?.email || '')}</footer>
      </article>
    </div>`;
}
