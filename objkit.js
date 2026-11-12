// Best-responses kit: every objection theme with its best response, most-raised first. Print or save as PDF.

import { state } from './store.js';
import { objectionThemes, accountOf, themeHex } from './model.js';
import { esc, fmtDate, todayISO, pluralize } from './utils.js';

let root = null;

export function mount(el) {
  root = el;
  el.onclick = (e) => { if (e.target.closest('[data-act="print"]')) window.print(); };
  update();
}

export function update() {
  if (!root) return;
  const themes = objectionThemes().filter((t) => t.items.length)
    .map((t) => ({ t, accounts: new Set(t.items.map(accountOf)).size, latest: [...t.items].sort((a, b) => (b.askedAt || '').localeCompare(a.askedAt || ''))[0] }))
    .sort((a, b) => b.accounts - a.accounts || b.t.items.length - a.t.items.length);
  const ready = themes.filter((x) => x.t.best);
  const missing = themes.filter((x) => !x.t.best);
  root.innerHTML = `
    <div class="page print-page">
      <div class="no-print summary-tools">
        <a class="btn" href="#/objections">← Objections</a>
        <button type="button" class="btn btn-primary" data-act="print" ${ready.length ? '' : 'disabled'}>Print or save as PDF</button>
      </div>
      ${missing.length ? `<div class="notice no-print">${pluralize(missing.length, 'objection theme')} ${missing.length === 1 ? 'has' : 'have'} no best response yet, so ${missing.length === 1 ? 'it isn’t' : 'they aren’t'} in the kit: ${missing.slice(0, 5).map((x) => `<a href="#/objections?theme=${encodeURIComponent(x.t.id)}">${esc(x.t.name)}</a>`).join(', ')}${missing.length > 5 ? '…' : ''}</div>` : ''}
      <article class="summary-sheet pr-sheet">
        <header class="summary-head"><div>
          <h1>Best responses to objections</h1>
          <p class="muted">${pluralize(ready.length, 'objection')} · most-raised first · prepared ${esc(fmtDate(todayISO()))}</p>
        </div></header>
        ${ready.length ? ready.map(({ t, accounts, latest }) => `
          <article class="pr-q kit-item">
            <h3><span class="theme-dot" style="--tc:${themeHex(t)}"></span> ${esc(t.name)}</h3>
            <p class="pr-meta">${pluralize(accounts, 'account')} raised it${latest ? ` · e.g. “${esc(latest.question)}”` : ''}</p>
            <p class="pr-a kit-best">${esc(t.best.text)}</p>
            ${t.best.notes ? `<p class="pr-meta"><strong>What worked:</strong> ${esc(t.best.notes)}</p>` : ''}
            ${t.best.owner ? `<p class="pr-meta">Owner: ${esc(t.best.owner)}${t.best.reviewBy ? ` · review by ${esc(fmtDate(t.best.reviewBy))}` : ''}</p>` : ''}
          </article>`).join('')
          : '<p class="muted">No best responses yet. Open an objection theme and choose one.</p>'}
        <footer class="summary-foot muted">Prospect Q&amp;A Hub · ${esc(state.user?.email || '')}</footer>
      </article>
    </div>`;
}
