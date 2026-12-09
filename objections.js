// Objections: what prospects pushed back on, how each was handled, and the best response to use.
// Objections are records with kind "objection", kept apart from questions everywhere else.

import {
  state, getObjection, saveObjection, importObjections, confirmOutcome, setBestResponse, objectionTypes,
  getObjIndex, addToTheme, removeFromTheme, deleteTheme, renameTheme, deleteQuestions, restoreQuestions, isAdmin,
} from './store.js';
import { OUTCOMES, outcomeLabel, suggestOutcome, objectionThemes, accountOf, themeById, themeHex, repsOf } from './model.js';
import { toast, toastError, openDialog, confirmDialog } from './ui.js';
import { esc, icon, pluralize, uid, fmtDate, todayISO, loadXLSX, debounce, highlight } from './utils.js';

const ui = { q: '', type: '', account: '', rep: '', outcome: '', theme: '', sel: null, themeView: null, limit: 60 };
let root = null;
// On phones and narrow windows the detail panel is a sheet that slides up when a row is tapped.
let sheetOpen = false;
const narrow = () => matchMedia('(max-width: 860px)').matches;
const RANK = { resolved: 0, partly: 1, deferred: 2, unresolved: 3 };

export function mount(el, params = {}) {
  root = el;
  ui.themeView = params.theme || null;
  if (params.id) ui.sel = Number(params.id);
  sheetOpen = !!params.id && narrow();
  el.onclick = onClick;
  el.onchange = onChange;
  el.onkeydown = (e) => { if (e.key === 'Escape' && sheetOpen) { e.stopPropagation(); closeSheet(); } };
  el.oninput = debounce((e) => {
    if (e.target.id === 'obj-search') { ui.q = e.target.value; paint(); }
  }, 150);
  update();
}

export function update() {
  if (!root) return;
  if (ui.themeView) { renderTheme(); return; }
  root.innerHTML = `
    <div class="page">
      <header class="page-head">
        <div>
          <h1 class="page-title">Objections</h1>
          <p class="page-sub" data-sub></p>
        </div>
        <div class="page-actions">
          <a class="btn" href="#/objection-kit">${icon('file', 'icon-sm')}Best-responses kit</a>
          <button type="button" class="btn" data-act="import">${icon('upload', 'icon-sm')}Import</button>
          <button type="button" class="btn btn-primary" data-act="add">${icon('plus', 'icon-sm')}Add objection</button>
        </div>
      </header>
      <label class="search">${icon('search')}<span class="visually-hidden">Search objections</span>
        <input type="search" id="obj-search" value="${esc(ui.q)}" placeholder="Search objections, responses, accounts or reps" autocomplete="off"></label>
      <div class="chips" data-chips></div>
      <div class="filters" data-filters></div>
      <div class="split">
        <div class="results">
          <div class="results-head" data-count></div>
          <div class="list" data-list role="list"></div>
        </div>
        <aside class="detail" data-detail aria-live="polite"></aside>
      </div>
    </div>`;
  paint();
}

function filtered() {
  const q = ui.q.trim().toLowerCase();
  return state.objections.filter((o) => {
    if (ui.type && o.topic !== ui.type) return false;
    if (ui.account && accountOf(o) !== ui.account) return false;
    if (ui.rep && !repsOf(o).includes(ui.rep)) return false;
    if (ui.theme && o.themeId !== ui.theme) return false;
    if (ui.outcome === '__confirm' && o.outcomeConfirmed) return false;
    if (ui.outcome && ui.outcome !== '__confirm' && !(o.outcomeConfirmed && o.outcome === ui.outcome)) return false;
    if (q && !`${o.question} ${o.answer} ${accountOf(o)} ${o.answeredBy} ${o.topic}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => (b.askedAt || '').localeCompare(a.askedAt || '') || b.id - a.id);
}

const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;

function outcomeBadge(o) {
  if (!o.outcome) return '<span class="ob-badge ob-none">Outcome not set</span>';
  const v = OUTCOMES[o.outcome];
  return o.outcomeConfirmed
    ? `<span class="ob-badge" style="background:${v.bg};color:${v.ink}">${v.label}</span>`
    : `<span class="ob-badge ob-suggested" style="color:${v.ink};border-color:${v.ink}" title="Suggested, not confirmed yet">${v.label}?</span>`;
}

function paint() {
  const all = state.objections;
  const toConfirm = all.filter((o) => !o.outcomeConfirmed).length;
  const accts = new Set(all.map(accountOf)).size;
  root.querySelector('[data-sub]').textContent = all.length
    ? `${pluralize(all.length, 'objection')} from ${pluralize(accts, 'account')}${toConfirm ? ` · ${pluralize(toConfirm, 'outcome')} to confirm` : ''}`
    : 'What prospects pushed back on, how it was handled, and the best response to use next time.';
  const types = objectionTypes();
  const count = (t) => all.filter((o) => o.topic === t).length;
  root.querySelector('[data-chips]').innerHTML = `
    <button type="button" class="chip" data-type="" aria-pressed="${!ui.type}">All<span class="chip-count">${all.length}</span></button>
    ${types.map((t) => `<button type="button" class="chip" data-type="${esc(t)}" aria-pressed="${ui.type === t}">${esc(t)}<span class="chip-count">${count(t)}</span></button>`).join('')}`;
  const accounts = [...new Set(all.map(accountOf))].sort();
  const reps = [...new Set(all.flatMap(repsOf))].sort();
  const themes = objectionThemes().filter((t) => t.items.length).sort((a, b) => a.name.localeCompare(b.name));
  root.querySelector('[data-filters]').innerHTML = `
    <label class="visually-hidden" for="of-account">Account</label>
    <select class="select select-inline" id="of-account" data-f="account">${opt('', 'All accounts', ui.account)}${accounts.map((a) => opt(a, a, ui.account)).join('')}</select>
    <label class="visually-hidden" for="of-rep">Rep</label>
    <select class="select select-inline" id="of-rep" data-f="rep">${opt('', 'All reps', ui.rep)}${reps.map((a) => opt(a, a, ui.rep)).join('')}</select>
    <label class="visually-hidden" for="of-theme">Objection theme</label>
    <select class="select select-inline" id="of-theme" data-f="theme">${opt('', 'All objection themes', ui.theme)}${themes.map((t) => opt(t.id, t.name, ui.theme)).join('')}</select>
    <label class="visually-hidden" for="of-outcome">Outcome</label>
    <select class="select select-inline" id="of-outcome" data-f="outcome">${opt('', 'Any outcome', ui.outcome)}${opt('__confirm', `Outcome to confirm (${toConfirm})`, ui.outcome)}${Object.entries(OUTCOMES).map(([k, v]) => opt(k, v.label, ui.outcome)).join('')}</select>`;

  const list = filtered();
  const filtersOn = ui.q || ui.type || ui.account || ui.rep || ui.theme || ui.outcome;
  root.querySelector('[data-count]').innerHTML = `<span class="grow"><strong>${list.length}</strong> ${list.length === 1 ? 'objection' : 'objections'}${filtersOn ? ` of ${all.length}` : ''}</span>
    ${filtersOn ? '<button type="button" class="link-btn" data-act="reset">Clear filters</button>' : ''}`;
  const t = ui.q.trim() ? ui.q.trim().split(/\s+/) : [];
  root.querySelector('[data-list]').innerHTML = list.length ? list.slice(0, ui.limit).map((o) => {
    const th = o.themeId ? themeById(o.themeId) : null;
    return `<div class="row${th ? ' has-theme' : ''}" ${th ? `style="--tc:${themeHex(th)}"` : ''} role="listitem" data-row="${o.id}" aria-current="${o.id === ui.sel}">
      <button type="button" class="row-main" data-id="${o.id}">
        <span class="row-id">#${o.id}</span>
        <span class="row-body">
          <span class="row-q">“${highlight(o.question, t)}”</span>
          <span class="row-a">${highlight(o.answer, t)}</span>
          <span class="row-meta"><span>${esc(accountOf(o))}</span>${o.askedAt ? `<span aria-hidden="true">·</span><span>${esc(fmtDate(o.askedAt))}</span>` : ''}<span aria-hidden="true">·</span><span>${esc(o.answeredBy)}</span>
            ${th ? `<span class="theme-tag" style="--tc:${themeHex(th)}"><i aria-hidden="true"></i>${esc(th.name.length > 32 ? `${th.name.slice(0, 30)}…` : th.name)}</span>` : ''}
            <span class="tag">${esc(o.topic || '')}</span>${outcomeBadge(o)}</span>
        </span>
      </button>
    </div>`;
  }).join('') + (list.length > ui.limit ? `<div class="more"><button type="button" class="btn" data-act="more">Show more</button></div>` : '')
    : `<div class="empty"><strong>${all.length ? 'No objections match' : 'No objections yet'}</strong><span>${all.length ? 'Try clearing the filters.' : 'Add one, import a spreadsheet, or paste a call transcript into Claude chat to get a ready-to-import file.'}</span></div>`;
  if (ui.sel && !getObjection(ui.sel)) ui.sel = null;
  if (!ui.sel && list.length && window.matchMedia('(min-width: 1101px)').matches) ui.sel = list[0].id;
  renderDetail();
}

function themeChoices(o) {
  const ids = objectionThemes().filter((t) => t.items.some((x) => x.id !== o.id)).map((t) => t.id).filter((id) => id !== o.themeId);
  const top = getObjIndex().rankThemes(o.id, ids, 3).filter((r) => r.score > 0);
  const all = objectionThemes().sort((a, b) => a.name.localeCompare(b.name));
  return `<option value="">No objection theme</option>
    ${top.length ? `<optgroup label="Suggested">${top.map((r) => `<option value="${esc(r.themeId)}">${esc(themeById(r.themeId)?.name || '')} (${r.score}%)</option>`).join('')}</optgroup><optgroup label="All objection themes">` : ''}
    ${all.map((x) => `<option value="${esc(x.id)}" ${x.id === o.themeId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}${top.length ? '</optgroup>' : ''}
    <option value="__new">New objection theme…</option>`;
}

function closeSheet() { sheetOpen = false; renderDetail(); }

function renderDetail() {
  const el = root.querySelector('[data-detail]');
  const o = ui.sel ? getObjection(ui.sel) : null;
  root.querySelector('.sheet-backdrop')?.remove();
  el.classList.toggle('open', sheetOpen && !!o);
  if (sheetOpen && o) {
    const b = document.createElement('div');
    b.className = 'sheet-backdrop';
    b.addEventListener('click', closeSheet);
    root.appendChild(b);
  }
  if (!o) { el.innerHTML = '<div class="empty"><strong>Select an objection</strong><span>Its response, outcome and best response appear here.</span></div>'; return; }
  const sug = o.outcome && !o.outcomeConfirmed ? { outcome: o.outcome, cue: o.outcomeCue } : (!o.outcome ? suggestOutcome(o.answer) : null);
  const t = o.themeId ? objectionThemes().find((x) => x.id === o.themeId) : null;
  const conf = t ? t.items.filter((x) => x.outcomeConfirmed && x.outcome) : [];
  const rate = conf.length ? Math.round((conf.filter((x) => x.outcome === 'resolved').length / conf.length) * 100) : null;
  el.innerHTML = `
    <div class="detail-head"><span class="mono muted">#${o.id} · ${esc(o.topic || '')}</span>
      <span class="toolbar"><button type="button" class="icon-btn" data-act="edit" aria-label="Edit">${icon('edit', 'icon-sm')}</button><button type="button" class="icon-btn" data-act="delete" aria-label="Delete">${icon('trash', 'icon-sm')}</button>
        <button type="button" class="icon-btn detail-close" data-act="close-sheet" aria-label="Close">${icon('x', 'icon-sm')}</button></span></div>
    <h2 class="detail-q">“${esc(o.question)}”</h2>
    <p class="muted small">${esc(accountOf(o))}${o.contact ? ` · ${esc(o.contact)}` : ''}${o.askedAt ? ` · ${esc(fmtDate(o.askedAt))}` : ''}</p>
    <div class="answer-box"><div class="section-head"><h3 class="section-title">How ${esc(o.answeredBy)} responded</h3></div><p>${esc(o.answer)}</p></div>
    <div class="field">
      <span class="field-label">Outcome · <span class="${o.outcomeConfirmed ? 'ok-text' : 'warn-text'}">${o.outcomeConfirmed ? 'confirmed' : o.outcome ? 'suggested, not confirmed yet' : 'not set'}</span></span>
      <div class="pills" role="radiogroup" aria-label="Outcome">${Object.entries(OUTCOMES).map(([k, v]) => `<button type="button" class="pill ${o.outcome === k ? (o.outcomeConfirmed ? 'pill-on' : 'pill-suggested') : ''}" role="radio" aria-checked="${o.outcome === k}" data-outcome="${k}">${v.label}</button>`).join('')}</div>
      ${!o.outcomeConfirmed && sug ? `<div class="toolbar"><button type="button" class="btn btn-sm btn-primary" data-outcome="${sug.outcome}">Confirm ${esc(outcomeLabel(sug.outcome).toLowerCase())}</button><span class="field-hint">${sug.cue ? `Suggested from “${esc(sug.cue)}”` : 'Suggested'}</span></div>` : ''}
    </div>
    <div class="field"><label class="field-label" for="o-theme">Objection theme</label>
      <div class="theme-dd">${t ? `<span class="theme-dot" style="--tc:${themeHex(t)}" aria-hidden="true"></span>` : ''}<select class="select select-inline" id="o-theme" data-o-theme>${themeChoices(o)}</select></div></div>
    ${t ? `<div class="best-box">
      <p class="small muted">${pluralize(new Set(t.items.map(accountOf)).size, 'account')} raised this${conf.length ? ` · resolved ${conf.length >= 5 ? `${rate}% of the time` : `${conf.filter((x) => x.outcome === 'resolved').length} of ${conf.length} confirmed`}` : ''}</p>
      ${t.best ? `<p class="small ok-text"><strong>Best response</strong></p><p>${esc(t.best.text)}</p>` : '<p class="small warn-text">No best response chosen yet.</p>'}
      <a class="small" href="#/objections?theme=${encodeURIComponent(t.id)}">${t.best ? 'Compare every response' : 'Compare responses and choose one'}</a>
    </div>` : ''}`;
}

// ---------- One objection theme ----------
function renderTheme() {
  const t = objectionThemes().find((x) => x.id === ui.themeView);
  if (!t) { root.innerHTML = '<div class="page"><a href="#/objections">← Objections</a><div class="card empty"><strong>This objection theme no longer exists</strong></div></div>'; return; }
  const items = [...t.items].sort((a, b) => (RANK[a.outcomeConfirmed ? a.outcome : ''] ?? 4) - (RANK[b.outcomeConfirmed ? b.outcome : ''] ?? 4) || (b.askedAt || '').localeCompare(a.askedAt || ''));
  const conf = items.filter((o) => o.outcomeConfirmed && o.outcome);
  const n = (k) => conf.filter((o) => o.outcome === k).length;
  const best = t.best || null;
  const reps = [...new Set([...state.objections, ...state.items].flatMap(repsOf))].sort();
  const firstAsked = items.map((o) => o.askedAt).filter(Boolean).sort()[0];
  root.innerHTML = `
    <div class="page">
      <a class="small" href="#/objections">← Objections</a>
      <header class="page-head">
        <div style="flex:1;min-width:0">
          <label class="visually-hidden" for="ot-name">Objection theme name</label>
          <div class="theme-dd" style="flex-wrap:nowrap"><span class="theme-dot" style="--tc:${themeHex(t)}" aria-hidden="true"></span><input class="input theme-name-input" id="ot-name" ${isAdmin() ? '' : 'readonly title="Only admins can rename themes"'} style="flex:1;min-width:0" value="${esc(t.name)}"></div>
          <p class="page-sub">Raised ${pluralize(items.length, 'time')} by ${pluralize(new Set(items.map(accountOf)).size, 'account')}${conf.length ? ` · resolved ${n('resolved')} of ${conf.length} confirmed` : ''}${firstAsked ? ` · first raised ${esc(fmtDate(firstAsked))}` : ''}</p>
        </div>
        <button type="button" class="btn btn-danger-outline" data-act="delete-theme">Delete theme</button>
      </header>
      <div class="kpis">${Object.entries(OUTCOMES).map(([k, v]) => `<div class="kpi"><span class="kpi-label">${v.label}</span><span class="kpi-value">${n(k)}</span></div>`).join('')}</div>
      <div class="obj-theme-split">
        <section class="stack-12" aria-label="Every response">
          <div class="section-head"><h2 class="card-title">Every response, best outcome first</h2><span class="field-hint">Only confirmed outcomes are ranked</span></div>
          ${items.map((o) => `<article class="card resp-card ${best?.fromId === o.id ? 'resp-best' : ''}">
            <div class="resp-head"><span class="small"><strong>${esc(o.answeredBy)}</strong> · ${esc(accountOf(o))}${o.askedAt ? ` · ${esc(fmtDate(o.askedAt))}` : ''}</span>${outcomeBadge(o)}</div>
            <p class="small muted"><em>Prospect: “${esc(o.question)}”</em></p>
            <p>${esc(o.answer)}</p>
            <div class="toolbar">
              <button type="button" class="btn btn-sm ${best?.fromId === o.id ? '' : ''}" data-use-best="${o.id}">${best?.fromId === o.id ? '✓ Best response' : 'Use as best response'}</button>
              <a class="small" href="#/objections?id=${o.id}">Open</a>
              <button type="button" class="link-btn small" data-remove="${o.id}">Remove from theme</button>
            </div>
          </article>`).join('')}
        </section>
        <aside class="card stack-12 best-editor" aria-label="Best response">
          <h2 class="card-title">Best response</h2>
          <label class="visually-hidden" for="best-text">Best response</label>
          <textarea class="textarea" id="best-text" rows="8" placeholder="Choose a response on the left, then edit it into the version reps should use.">${esc(best?.text || '')}</textarea>
          <span class="field-hint">${best?.fromId ? `Based on #${best.fromId}. ` : ''}It goes into the best-responses kit.</span>
          <div class="form-grid">
            <div class="field"><label class="field-label" for="best-owner">Owner</label>
              <select class="select" id="best-owner">${opt('', 'No owner', best?.owner || '')}${reps.map((r) => opt(r, r, best?.owner || '')).join('')}</select></div>
            <div class="field"><label class="field-label" for="best-review">Review by</label>
              <input class="input" type="date" id="best-review" value="${esc(best?.reviewBy || '')}"></div>
          </div>
          <div class="field"><label class="field-label" for="best-notes">What worked</label>
            <textarea class="textarea" id="best-notes" rows="3" placeholder="e.g. Resolved responses re-priced on the call using tracking-only users.">${esc(best?.notes || '')}</textarea>
            <span class="field-hint">Written by your team; not generated.</span></div>
          <div class="toolbar"><button type="button" class="btn btn-primary" data-act="save-best">Save best response</button>
            ${best ? '<button type="button" class="link-btn" data-act="clear-best">Remove</button>' : ''}</div>
          ${best ? `<p class="field-hint">Saved ${esc(fmtDate(best.at?.slice(0, 10) || todayISO()))} by ${esc(best.by || '')}.</p>` : ''}
        </aside>
      </div>
    </div>`;
  root.dataset.fromId = best?.fromId ?? '';
}

// ---------- Add / edit ----------
function openObjectionDialog(o = null, prefill = {}) {
  const v = { ...prefill, ...(o || {}) };
  const types = objectionTypes();
  openDialog({
    title: o ? `Edit objection #${o.id}` : 'Add an objection',
    body: `<div class="stack-12">
      <div class="field"><label class="field-label" for="od-q">What the prospect said</label>
        <textarea class="textarea" id="od-q" rows="2" placeholder="Close to their words, e.g. “At $14 a user this doesn’t work for 500 hourly workers.”">${esc(v.question || '')}</textarea></div>
      <div class="field"><label class="field-label" for="od-a">How the rep responded</label>
        <textarea class="textarea" id="od-a" rows="3">${esc(v.answer || '')}</textarea></div>
      <div class="field"><span class="field-label">Outcome</span>
        <div class="pills" data-od-outcomes>${Object.entries(OUTCOMES).map(([k, x]) => `<button type="button" class="pill ${v.outcomeConfirmed && v.outcome === k ? 'pill-on' : ''}" data-od-o="${k}">${x.label}</button>`).join('')}</div>
        <span class="field-hint" data-od-sug></span></div>
      <div class="form-grid-3">
        <div class="field"><label class="field-label" for="od-type">Type</label>
          <input class="input" id="od-type" list="od-types" value="${esc(v.topic || types[0])}"><datalist id="od-types">${types.map((t) => `<option value="${esc(t)}">`).join('')}</datalist></div>
        <div class="field"><label class="field-label" for="od-company">Account</label><input class="input" id="od-company" value="${esc(v.company || '')}"></div>
        <div class="field"><label class="field-label" for="od-contact">Contact</label><input class="input" id="od-contact" value="${esc(v.contact || '')}"></div>
        <div class="field"><label class="field-label" for="od-date">Date</label><input class="input" type="date" id="od-date" value="${esc(v.askedAt || todayISO())}"></div>
        <div class="field"><label class="field-label" for="od-rep">Rep</label><input class="input" id="od-rep" value="${esc(v.answeredBy || '')}"></div>
      </div>
    </div>`,
    foot: '<div class="right"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok>Save</button></div>',
    onMount: (d) => {
      let picked = v.outcomeConfirmed ? v.outcome : null;
      const $ = (s) => d.querySelector(s);
      const showSug = () => {
        const s = suggestOutcome($('#od-a').value);
        $('[data-od-sug]').textContent = picked ? 'Confirmed by you.' : s ? `Suggested: ${outcomeLabel(s.outcome)}, from “${s.cue}”. Tap an outcome to confirm it, or leave it as a suggestion.` : 'Tap an outcome if you know it; otherwise it stays unset and appears in To do.';
        d.querySelectorAll('[data-od-o]').forEach((b) => { b.classList.toggle('pill-on', b.dataset.odO === picked); b.classList.toggle('pill-suggested', !picked && s?.outcome === b.dataset.odO); });
      };
      d.querySelectorAll('[data-od-o]').forEach((b) => b.addEventListener('click', () => { picked = picked === b.dataset.odO ? null : b.dataset.odO; showSug(); }));
      $('#od-a').addEventListener('input', debounce(showSug, 200));
      showSug();
      $('#od-q').focus();
      $('[data-ok]').addEventListener('click', async () => {
        const question = $('#od-q').value.trim();
        if (!question) { toastError('Add what the prospect said.'); return; }
        const s = suggestOutcome($('#od-a').value);
        const fields = {
          question, answer: $('#od-a').value, topic: $('#od-type').value.trim() || 'Price',
          company: $('#od-company').value, contact: $('#od-contact').value, askedAt: $('#od-date').value, answeredBy: $('#od-rep').value,
          outcome: picked || s?.outcome || null, outcomeConfirmed: !!picked, outcomeCue: picked ? null : s?.cue || null,
          ...(v.callId ? { callId: v.callId } : {}),
        };
        const id = await saveObjection(fields, o?.id ?? null);
        if (id) { d.close(); ui.sel = o?.id ?? id; toast(o ? 'Objection updated' : 'Objection added'); }
      });
    },
  });
}
export { openObjectionDialog };

// ---------- Import ----------
const ALIASES = {
  question: /^(objection|concern|push ?back|what they said)/i, answer: /^(response|reply|how (it was )?handled|answer)/i,
  outcome: /^outcome|^result/i, topic: /^(type|objection type|category)/i, company: /^(account|company|prospect)/i,
  contact: /^contact/i, askedAt: /^(date|call date|asked)/i, answeredBy: /^(rep|handled by|answered by|owner)/i,
};
const OUTCOME_WORDS = [[/partly|partial/i, 'partly'], [/not|unresolved|no\b/i, 'unresolved'], [/defer|follow|later/i, 'deferred'], [/resolved|yes|done/i, 'resolved']];
const toISO = (v) => {
  if (!v) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

function openImport() {
  openDialog({
    title: 'Import objections',
    body: `<div class="stack-12">
      <p>Use a spreadsheet with the columns <strong>Objection, Response, Outcome, Type, Account, Contact, Date, Rep</strong>. Only Objection is required. Outcomes are imported as <strong>suggestions</strong> and confirmed in To do.</p>
      <p class="field-hint">Have a call transcript? Paste it into Claude chat and ask for a ready-to-import objections file.</p>
      <input type="file" id="oi-file" accept=".xlsx,.xls,.csv">
      <div data-oi-preview></div>
    </div>`,
    foot: '<div class="right"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok disabled>Import</button></div>',
    onMount: (d) => {
      let rows = [];
      d.querySelector('#oi-file').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const XLSX = await loadXLSX();
          const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true, codepage: 65001 });
          const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
          const map = {};
          for (const h of Object.keys(raw[0] || {})) for (const [k, re] of Object.entries(ALIASES)) if (!map[k] && re.test(h.trim())) map[k] = h;
          if (!map.question) throw new Error('No “Objection” column found.');
          const seen = new Set(state.objections.map((o) => `${o.question.trim().toLowerCase()}|${accountOf(o).toLowerCase()}`));
          let dups = 0;
          rows = [];
          for (const r of raw) {
            const q = String(r[map.question] || '').trim();
            if (!q) continue;
            const company = String(r[map.company] || '').trim();
            const key = `${q.toLowerCase()}|${(company || String(r[map.contact] || '')).toLowerCase()}`;
            if (seen.has(key)) { dups++; continue; }
            seen.add(key);
            const answer = String(r[map.answer] || '').trim();
            const given = String(r[map.outcome] || '').trim();
            const fromCol = given ? OUTCOME_WORDS.find(([re]) => re.test(given))?.[1] : null;
            const sug = fromCol ? { outcome: fromCol, cue: `Outcome column: ${given}` } : suggestOutcome(answer);
            rows.push({
              question: q, answer: answer || 'No response recorded', topic: String(r[map.topic] || '').trim() || 'Price',
              company, contact: String(r[map.contact] || '').trim(), askedAt: toISO(r[map.askedAt]), answeredBy: String(r[map.answeredBy] || '').trim() || 'Unassigned',
              outcome: sug?.outcome || null, outcomeCue: sug?.cue || null, outcomeConfirmed: false,
            });
          }
          d.querySelector('[data-oi-preview]').innerHTML = `<div class="notice">${pluralize(rows.length, 'new objection')} to import${dups ? `, ${pluralize(dups, 'duplicate')} skipped` : ''}. Columns found: ${Object.keys(map).map((k) => esc(map[k])).join(', ')}.</div>`;
          d.querySelector('[data-ok]').disabled = !rows.length;
        } catch (err) {
          d.querySelector('[data-oi-preview]').innerHTML = `<p class="warn-text">${esc(err.message)}</p>`;
        }
      });
      d.querySelector('[data-ok]').addEventListener('click', async () => {
        const n = await importObjections(rows, uid('import'));
        if (n) { d.close(); toast(`Imported ${pluralize(n, 'objection')}. Confirm their outcomes in To do.`); }
      });
    },
  });
}

// ---------- Events ----------
async function onClick(e) {
  const t = e.target;
  const row = t.closest('[data-id]');
  if (row && !ui.themeView) { ui.sel = Number(row.dataset.id); sheetOpen = narrow(); root.querySelectorAll('.row').forEach((r) => r.setAttribute('aria-current', String(Number(r.dataset.row) === ui.sel))); renderDetail(); return; }
  const ty = t.closest('[data-type]');
  if (ty) { ui.type = ty.dataset.type; paint(); return; }
  const oc = t.closest('[data-outcome]');
  if (oc && ui.sel) { if (await confirmOutcome(ui.sel, oc.dataset.outcome)) toast(`Outcome: ${outcomeLabel(oc.dataset.outcome)}`); return; }
  const ub = t.closest('[data-use-best]');
  if (ub) {
    const o = getObjection(Number(ub.dataset.useBest));
    root.querySelector('#best-text').value = o.answer;
    root.dataset.fromId = o.id;
    root.querySelector('#best-text').focus();
    toast('Edit it if needed, then Save best response');
    return;
  }
  const rm = t.closest('[data-remove]');
  if (rm) { if (await removeFromTheme(Number(rm.dataset.remove))) toast('Removed from this objection theme'); return; }
  const act = t.closest('[data-act]')?.dataset.act;
  if (act === 'close-sheet') { closeSheet(); return; }
  if (act === 'add') openObjectionDialog();
  else if (act === 'import') openImport();
  else if (act === 'more') { ui.limit += 60; paint(); }
  else if (act === 'reset') { Object.assign(ui, { q: '', type: '', account: '', rep: '', outcome: '', theme: '' }); update(); }
  else if (act === 'edit' && ui.sel) openObjectionDialog(getObjection(ui.sel));
  else if (act === 'delete' && ui.sel) {
    const o = getObjection(ui.sel);
    if (!await confirmDialog({ title: 'Delete this objection?', message: `“${o.question.slice(0, 120)}”`, confirmLabel: 'Delete', danger: true })) return;
    const copies = await deleteQuestions([o.id]);
    if (copies) { ui.sel = null; sheetOpen = false; toast('Objection deleted', { action: { label: 'Undo', run: () => restoreQuestions(copies) } }); }
  } else if (act === 'save-best') {
    const text = root.querySelector('#best-text').value.trim();
    if (!text) { toastError('Write or choose a best response first.'); return; }
    const ok = await setBestResponse(ui.themeView, {
      text, fromId: Number(root.dataset.fromId) || null, owner: root.querySelector('#best-owner').value,
      reviewBy: root.querySelector('#best-review').value, notes: root.querySelector('#best-notes').value,
    });
    if (ok) toast('Best response saved');
  } else if (act === 'clear-best') {
    if (await setBestResponse(ui.themeView, null)) toast('Best response removed');
  } else if (act === 'delete-theme') {
    const th = themeById(ui.themeView);
    if (!await confirmDialog({ title: `Delete “${th?.name}”?`, message: 'Its objections stay; they just leave the theme. The best response is removed.', confirmLabel: 'Delete theme', danger: true })) return;
    if (await deleteTheme(ui.themeView)) { location.hash = '#/objections'; toast('Objection theme deleted'); }
  }
}

async function onChange(e) {
  const t = e.target;
  if (t.dataset.f) { ui[t.dataset.f] = t.value; paint(); return; }
  if (t.id === 'ot-name') { const v = t.value.trim(); if (v && await renameTheme(ui.themeView, v)) toast('Renamed'); return; }
  if (t.matches('[data-o-theme]')) {
    const o = getObjection(ui.sel);
    const v = t.value;
    if (v === '') { if (await removeFromTheme(o.id)) toast('Removed from its objection theme'); return; }
    if (v === '__new') {
      t.value = o.themeId || '';
      openDialog({
        title: 'New objection theme',
        body: `<div class="field"><label class="field-label" for="nt">Name</label><input class="input" id="nt" value="${esc(`${o.topic || 'Objection'}: `)}"></div>
          <p class="field-hint">A theme is exactly the same objection, however it’s worded. Short names read best, e.g. “Price: hourly workforce”.</p>`,
        foot: '<div class="right"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok>Create</button></div>',
        onMount: (d) => {
          const inp = d.querySelector('#nt'); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
          d.querySelector('[data-ok]').addEventListener('click', async () => {
            const name = inp.value.trim();
            if (!name) return;
            d.close();
            if (await addToTheme([o.id], uid('theme'), { name, kind: 'objection' })) toast(`Created “${name}”`);
          });
        },
      });
      return;
    }
    if (await addToTheme([o.id], v)) toast(`Added to “${themeById(v)?.name}”`);
  }
}
