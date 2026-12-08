// Risk Intelligence Discovery: the discovery tree as a guided run, a map of where accounts go,
// and an accounts board. Runs and settings live in insightConfig.discovery. Only admins
// (ADMINS in config.js) can change the tree or the revisit periods.

import { state, mutate, userLabel, searchByMeaning, getItem, getObjection } from './store.js';
import { accountOf, isQuestion } from './model.js';
import { ADMINS } from './config.js';
import { toast, toastError, openDialog, confirmDialog } from './ui.js';
import { esc, icon, pluralize, uid, fmtDate, todayISO, addDaysISO, debounce } from './utils.js';

// ---------- The tree (your colleague's Risk Intelligence Discovery path) ----------
const C1 = 'Existing clients · CAE, or AE in the post-sale window';
const C2 = 'G2 · “We already do this with AI”';
const C3 = 'Q · Qualify, then book (or park it)';
export const DEFAULT_TREE = {
  version: 1,
  nodes: {
    X1: { kind: 'q', col: C1, code: 'X1', title: 'Do you have Near Miss and Hazard Observation / Good Catch reporting set up in Flex?', hint: 'Always ask this first.', opts: [['Yes', 'X2'], ['No', 'X1a']] },
    X1a: { kind: 'q', col: C1, code: 'X1a', title: 'If no, find out why.', hint: '', opts: [['Using another system: ask why they report there instead of Flex', 'DQ_OUT'], ['Needs help setting it up: bring in the CSM/CAE', 'NURA'], ['Not capturing them at all', 'DQ_CULT']] },
    X2: { kind: 'q', col: C1, code: 'X2', title: '“How would you describe your current engagement level with those forms?”', hint: 'Listen for how often they’re submitted, which sites lead or lag, and whether frontline workers report or only supervisors. Check usage with the CSM/CAE first.', opts: [['Average or above', 'X3'], ['Strong at a few sites, weak at others (still qualifies; keep coaching the weak sites)', 'X3'], ['Low', 'X2b']] },
    X2b: { kind: 'q', col: C1, code: 'X2 · low', title: '“Have you implemented the new Hazard Agent in Flex Forms?”', hint: '', opts: [['No: the CSM/CAE rolls it out', 'NURA'], ['Yes, and engagement is still low', 'DQ_CULT']] },
    X3: { kind: 'q', col: C1, code: 'X3', title: '“What AI or analytics tools are you currently using, if any?”', hint: 'ChatGPT, Copilot, Claude, BI dashboards, an in-house model, or another vendor’s AI connection.', opts: [['Tools they rely on to find risk', 'G21'], ['None, or only for writing reports', 'X4']] },
    X4: { kind: 'q', col: C1, code: 'X4', title: 'How do you decide which site or risk gets attention first?', hint: 'Which Flex records or reports take the most effort to interpret? Who connects incidents, training gaps and inspection findings today, and how long does it take?', opts: [['Clear pain', 'Q'], ['“We’re fine as is”', 'X4b']] },
    X4b: { kind: 'q', col: C1, code: 'X4 · dig', title: 'Keep digging.', hint: 'Are priorities set by lagging indicators (TRIR, recordables, lost time) or leading ones (near misses, observations, SIF potential)? What did your last serious incident cost in workers’ comp, downtime and lost time?', why: 'Teams that steer only by lagging indicators rarely see meaningful drops in those costs. Use their numbers; never promise Risk Intelligence will cut them.', opts: [['Pain surfaces', 'Q'], ['Still content', 'DQ_URG']] },
    G21: { kind: 'q', col: C2, code: 'G2.1', banner: 'Strongest detractor we see. Their AI agents already build dashboards, analyze trends and run workflows, so Risk Intelligence looks less valuable at first. Don’t DQ: tech stack never disqualifies. Keep digging for gaps.', title: 'Learn their setup before you position.', hint: 'What tool, on what data? Who runs the prompts, and how often? What questions does it answer today?', opts: [['Next: find the gaps', 'G22']] },
    G22: { kind: 'q', col: C2, code: 'G2.2', title: 'Find the gaps.', hint: '', list: ['Data privacy: what do that tool’s terms say about training on your data? How is sensitive incident data protected if it’s ever part of legal action?', 'Does anything surface risk without someone asking?', 'Does it rank by potential severity, or by report volume?', 'Does it connect incidents, near misses, training and inspections, and reconcile site terms?', 'Can you open the source record behind each answer for an auditor?', 'Does every site get the same answer from the same data?', 'Who keeps it running if that person leaves?'], opts: [['Next: what to say', 'SAY']] },
    SAY: { kind: 'say', col: C2, code: 'Say this', title: 'Position Risk Intelligence against a connection.', say: '“A connection gives a model access to your records. It doesn’t tell it which risks matter. Risk Intelligence ranks by potential severity, surfaces risk on a schedule, and every finding opens its source record in Flex.” On privacy: “It works inside your Flex instance, and access follows each user’s Flex account.”', why: 'Route model-training questions to the SE or Product. Never knock their tools.', opts: [['Next', 'G23']] },
    G23: { kind: 'q', col: C2, code: 'G2.3', title: 'Did they name at least one gap?', hint: '', opts: [['Yes: invite their AI owner and IT/governance; ask the SE to run the same-question test on that gap', 'Q'], ['Not yet', 'G23b']] },
    G23b: { kind: 'say', col: C2, code: 'G2.3 · not yet', title: 'Don’t DQ. Raise the common flaws of homegrown agents.', say: '“Who on your team improves this agent full-time?” Few companies in our industries have even one person dedicated to EHS AI. Novara has a large development team improving Risk Intelligence constantly, so a homegrown agent falls further behind over time.', opts: [['Repeat G2.2 with whoever owns their AI setup', 'G22']] },
    Q: { kind: 'gate', col: C3, code: 'Q', title: 'Is this a qualified Risk Intelligence opportunity?', hint: 'This gate checks culture and tech stack, not MEDDPICC. Tick what you confirmed; anything left open sends you back to the branch that covers it.',
      gate: [['They report near misses and observations in Flex, or will on Flex', 'X1'], ['Engagement is strong at least at some sites', 'X2'], ['Any AI setup they run has a gap Risk Intelligence can win', 'G22'], ['There’s one risk question the demo can answer', 'X4']] },
    DEMO: { kind: 'demo', col: C3, code: 'DEMO', title: 'Book the SE-led demo.', hint: 'Add the SE to the opp first. Send them the risk question, data scope, attendees and which detractor group came up on the next step. The AE opens on the pain and closes on the next step; the SE runs the product.',
      checks: ['SE added to the opp', 'Risk question sent to the SE', 'Data scope sent', 'Attendees sent', 'Which detractor group came up (culture or tech stack)'] },
    NURA: { kind: 'end', col: C3, code: 'NURTURE A', label: 'Nurture A', title: 'Build the data first.', hint: 'CSM/CAE helps set up and drive near miss and observation reporting, or rolls out Hazard Agent. Come back once it’s live.' },
    DQ_CULT: { kind: 'end', col: C3, code: 'DQ: CULTURE', label: 'Not yet · Culture', title: 'Not yet: reporting culture first.', hint: 'They don’t capture near misses or observations at all, or forms and Hazard Agent are live but engagement is still low. Don’t create a Risk Intelligence opp; the CSM/CAE coaches on reporting culture and engagement first.' },
    DQ_OUT: { kind: 'end', col: C3, code: 'DQ: REPORTING OUTSIDE FLEX', label: 'Not yet · Reporting outside Flex', title: 'Not yet: reporting lives elsewhere.', hint: 'Near misses and observations go into another system, so Flex utilization is too low. Note why on the account. No Risk Intelligence opp until the CSM/CAE has moved that reporting into Flex.' },
    DQ_URG: { kind: 'end', col: C3, code: 'DQ: NO URGENCY', label: 'Not yet · No urgency', title: 'Not yet: no urgency.', hint: 'Still content steering by lagging indicators after the discussion. No interest or urgency right now, so no Risk Intelligence opp.' },
  },
};
// How long before each ending is revisited. Nurture A comes from the tree; the others are the tree's open question.
export const DEFAULT_REVISIT = { NURA: 90, DQ_CULT: null, DQ_OUT: null, DQ_URG: null };
export const ENDINGS = ['NURA', 'DQ_CULT', 'DQ_OUT', 'DQ_URG'];

const D = () => state.config.discovery || {};
export const tree = () => D().tree || DEFAULT_TREE;
export const revisitDays = () => ({ ...DEFAULT_REVISIT, ...(D().revisit || {}) });
export const runs = () => D().runs || [];
export const isAdmin = () => !!state.user?.email && (ADMINS || []).map((e) => e.toLowerCase()).includes(state.user.email.toLowerCase());
const PREDICT = /\bpredict(s|ed|ing|ion|ions|ive|ively)?\b/i;

function saveDiscovery(fn) {
  return mutate((d) => {
    d.insightConfig ||= {};
    const x = d.insightConfig.discovery ||= {};
    if (!Array.isArray(x.runs)) x.runs = [];
    fn(x);
  });
}

/** Where a run stands for the board: open, demo, a "not yet" ending. */
export function runStatus(r) {
  if (r.outcome === 'DEMO') return r.demo?.[0] ? (r.booked ? 'booked' : 'demo') : 'blocked';
  if (ENDINGS.includes(r.outcome)) return r.outcome;
  return 'open';
}

// ---------- Screen ----------
const ui = { view: 'board', runId: null, nodeSel: null, editNode: 'X1' };
let root = null;

export function mount(el, params = {}) {
  root = el;
  ui.view = params.view || (params.run ? 'run' : 'board');
  ui.runId = params.run || null;
  el.onclick = onClick;
  el.oninput = debounce(onInput, 400);
  update();
}

export function update() {
  if (!root) return;
  // Saving call notes as you type must not redraw the page under the cursor.
  if (ui.view === 'run' && document.activeElement?.id === 'disc-note' && root.contains(document.activeElement)) return;
  if (ui.view === 'settings' && !isAdmin()) ui.view = 'board';
  const tabs = [['board', 'Accounts'], ['map', 'Map'], ...(isAdmin() ? [['settings', 'Settings']] : [])];
  const head = `
    <header class="page-head">
      <div>
        <h1 class="page-title">Risk Intelligence discovery</h1>
        <p class="page-sub">Run it on discovery with existing Flex EHS clients before booking a Risk Intelligence demo. Rules that never bend: no SE on the opp, no demo · say <em>anticipate</em>, never <em>predict</em>.</p>
      </div>
      <div class="page-actions"><button type="button" class="btn btn-primary" data-act="new">${icon('plus', 'icon-sm')}Start a discovery</button></div>
    </header>
    ${ui.view === 'run' ? '' : `<div class="tabs" role="tablist" aria-label="Discovery views">${tabs.map(([k, l]) => `<button type="button" class="tab" role="tab" data-view="${k}" aria-selected="${ui.view === k}">${l}</button>`).join('')}</div>`}`;
  const body = ui.view === 'run' ? runView() : ui.view === 'map' ? mapView() : ui.view === 'settings' ? settingsView() : boardView();
  root.innerHTML = `<div class="page disc">${head}${body}</div>`;
  if (ui.view === 'run') paintLibrary();
}

// ---------- Accounts board ----------
const COLS = [
  ['open', 'In discovery', 'Run started, no ending yet'],
  ['demo', 'Qualified · demo', 'Passed Q; SE-led demo'],
  ['NURA', 'Nurture A', 'Build the data first'],
  ['dq', 'Not yet', 'Ended with a DQ'],
  ['none', 'Not started', 'Accounts in the hub with no discovery'],
];

function latestRuns() {
  const by = new Map();
  for (const r of runs()) { const p = by.get(r.account); if (!p || (r.updatedAt || '') > (p.updatedAt || '')) by.set(r.account, r); }
  return [...by.values()];
}

function boardView() {
  const latest = latestRuns();
  const today = todayISO();
  const col = (r) => { const s = runStatus(r); return s === 'booked' || s === 'blocked' || s === 'demo' ? 'demo' : s.startsWith('DQ') ? 'dq' : s; };
  const started = new Set(latest.map((r) => r.account.toLowerCase()));
  const accounts = [...new Set(state.items.filter(isQuestion).map(accountOf).concat(state.objections.map(accountOf)))].filter((a) => a && a !== 'Unknown' && !started.has(a.toLowerCase())).sort();
  const card = (r) => {
    const n = tree().nodes[r.at];
    const s = runStatus(r);
    const flag = s === 'blocked' ? '<span class="warn-text">Blocked: no SE on the opp</span>'
      : s === 'booked' ? '<span class="ok-text">Demo booked</span>'
        : s === 'demo' ? 'Demo checklist in progress'
          : r.revisitOn ? `<span class="${r.revisitOn <= today ? 'warn-text' : ''}">Revisit ${esc(fmtDate(r.revisitOn))}</span>`
            : ENDINGS.includes(s) ? '<span class="muted">Revisit: not set</span>' : `At ${esc(n?.code || r.at)}`;
    return `<a class="card disc-card disc-${col(r)}" href="#/discovery?run=${encodeURIComponent(r.id)}">
      <strong>${esc(r.account)}</strong>
      <span class="small">${esc(ENDINGS.includes(r.outcome) ? tree().nodes[r.outcome]?.label || r.outcome : n?.title || '')}</span>
      <span class="small">${flag}</span>
      <span class="small muted">${esc(r.owner || r.by || '')} · ${esc(fmtDate((r.updatedAt || r.startedAt || '').slice(0, 10)))}</span></a>`;
  };
  return `
    <div class="disc-board">
      ${COLS.map(([k, name, hint]) => {
        const list = k === 'none' ? [] : latest.filter((r) => col(r) === k).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        const n = k === 'none' ? accounts.length : list.length;
        return `<section class="disc-col" aria-label="${esc(name)}"><header><strong>${esc(name)}</strong><span class="mono muted">${n}</span></header><span class="small muted">${esc(hint)}</span>
          ${k === 'none' ? accounts.slice(0, 30).map((a) => `<button type="button" class="card disc-card disc-none" data-start="${esc(a)}"><strong>${esc(a)}</strong><span class="small muted">Start a discovery</span></button>`).join('') + (accounts.length > 30 ? `<span class="small muted">${accounts.length - 30} more</span>` : '')
            : list.map(card).join('') || '<span class="small muted">None yet.</span>'}
        </section>`;
      }).join('')}
    </div>`;
}

// ---------- Map ----------
function mapView() {
  const t = tree();
  const all = runs();
  if (!all.length) return '<div class="card empty"><strong>No discovery runs yet</strong><span>Start one, and this map shows how many accounts reach each step and where they go next.</span></div>';
  const reached = (id) => all.filter((r) => r.at === id || (r.path || []).some((p) => p.id === id) || r.outcome === id).length;
  const cols = [C1, C2, C3];
  const sel = ui.nodeSel;
  const done = all.filter((r) => r.outcome);
  const qualified = all.filter((r) => r.at === 'Q' || r.at === 'DEMO' || (r.path || []).some((p) => p.id === 'Q')).length;
  const nodeCard = ([id, n]) => {
    const count = reached(id);
    const splits = (n.opts || []).map(([label, to]) => ({ label: label.split(':')[0].replace(/\s*\(.*$/, ''), to, k: all.filter((r) => (r.path || []).some((p) => p.id === id && p.to === to)).length }));
    return `<button type="button" class="card disc-node disc-k-${n.kind} ${sel === id ? 'is-sel' : ''}" data-node="${id}">
      <span class="disc-node-top"><span class="disc-code">${esc(n.code)}</span><span class="mono">${count}</span></span>
      <span class="disc-node-title">${esc(n.title)}</span>
      ${splits.map((s) => `<span class="disc-split"><span>${esc(s.label)} → <span class="mono">${esc(t.nodes[s.to]?.code || s.to)}</span></span><span class="bar-track"><span class="bar-fill" style="width:${count ? Math.round((s.k / count) * 100) : 0}%"></span></span><span class="mono">${s.k}</span></span>`).join('')}
    </button>`;
  };
  const who = sel ? all.filter((r) => r.at === sel || r.outcome === sel || (r.path || []).some((p) => p.id === sel)) : [];
  return `
    <div class="kpis">
      <div class="kpi"><span class="kpi-label">Accounts run</span><span class="kpi-value">${new Set(all.map((r) => r.account)).size}</span></div>
      <div class="kpi"><span class="kpi-label">Reached Q</span><span class="kpi-value">${qualified}</span></div>
      <div class="kpi"><span class="kpi-label">Demos</span><span class="kpi-value">${done.filter((r) => r.outcome === 'DEMO').length}</span><span class="kpi-sub">${all.filter((r) => runStatus(r) === 'blocked').length} blocked: no SE</span></div>
      <div class="kpi"><span class="kpi-label">Not yet</span><span class="kpi-value">${done.filter((r) => ENDINGS.includes(r.outcome)).length}</span><span class="kpi-sub">${ENDINGS.map((e) => `${done.filter((r) => r.outcome === e).length} ${t.nodes[e].label.replace('Not yet · ', '').toLowerCase()}`).join(' · ')}</span></div>
    </div>
    <div class="disc-map-wrap">
      <div class="disc-map">${cols.map((c) => `<section class="disc-col"><span class="small muted"><strong>${esc(c)}</strong></span>${Object.entries(t.nodes).filter(([, n]) => n.col === c).map(nodeCard).join('')}</section>`).join('')}</div>
      <aside class="card disc-who">${sel ? `<span class="disc-code">${esc(t.nodes[sel]?.code)}</span><h2 class="card-title">${esc(t.nodes[sel]?.title)}</h2>
        <p class="small muted">${pluralize(who.length, 'run')} reached this step</p>
        ${who.map((r) => `<a class="disc-who-row" href="#/discovery?run=${encodeURIComponent(r.id)}"><strong>${esc(r.account)}</strong><span class="small muted">${esc(r.outcome ? t.nodes[r.outcome]?.code : `at ${t.nodes[r.at]?.code}`)}</span></a>`).join('')}`
        : '<p class="muted">Click a step to see which accounts reached it.</p>'}</aside>
    </div>`;
}

// ---------- A run ----------
const getRun = () => runs().find((r) => r.id === ui.runId);

function runView() {
  const r = getRun();
  if (!r) return '<div class="card empty"><strong>This discovery no longer exists</strong><a href="#/discovery">Back to Discovery</a></div>';
  const t = tree();
  const n = t.nodes[r.at];
  const codeOf = (id) => t.nodes[id]?.code || id;
  const note = (r.notes || {})[r.at] || '';
  const ended = ENDINGS.includes(r.outcome);
  const gate = r.gate || [];
  const demo = r.demo || [];
  const revisit = revisitDays();
  let opts = '';
  if (n.kind === 'gate') {
    const all = (n.gate || []).every((_, i) => gate[i]);
    opts = `<div class="disc-checks">${(n.gate || []).map(([text, back], i) => `<div class="disc-check ${gate[i] ? 'on' : ''}">
      <label><input type="checkbox" data-gate="${i}" ${gate[i] ? 'checked' : ''}> ${esc(text)}</label>
      ${gate[i] ? '' : `<button type="button" class="link-btn small" data-go="${esc(back)}" data-a="Back to cover a gap">Back to ${esc(codeOf(back))} →</button>`}</div>`).join('')}</div>
      ${all ? '<button type="button" class="disc-opt" data-go="DEMO" data-a="All confirmed"><span>All confirmed: book the demo</span><span class="disc-to disc-k-demo">→ DEMO</span></button>' : ''}`;
  } else if (n.kind === 'demo') {
    opts = `<div class="disc-checks">${(n.checks || []).map((text, i) => `<label class="disc-check ${demo[i] ? 'on' : ''} ${i === 0 && !demo[0] ? 'need' : ''}"><input type="checkbox" data-demo="${i}" ${demo[i] ? 'checked' : ''}> ${esc(text)}${i === 0 ? ' <span class="small warn-text">Required</span>' : ''}</label>`).join('')}</div>
      ${demo[0] ? (r.booked ? '<p class="ok-text">Demo booked.</p>' : '<button type="button" class="btn btn-primary" data-act="book">Mark the SE-led demo as booked</button>')
        : '<div class="notice warn">No SE on the opp, no demo. Add the SE in Salesforce first; To do reminds you while this is open.</div>'}`;
  } else if (n.kind === 'end') {
    const days = revisit[r.at];
    opts = `<div class="notice">${r.outcome === r.at ? `Saved as <strong>${esc(n.label)}</strong>${r.revisitOn ? `. A reminder to revisit appears in To do on ${esc(fmtDate(r.revisitOn))}.` : '. No revisit period is set for this ending yet (an admin sets it in Discovery › Settings).'}` : `Saving ends this discovery as <strong>${esc(n.label)}</strong>${days ? `, with a reminder to revisit in ${days} days` : ''}.`}</div>
      ${r.outcome === r.at ? '' : '<button type="button" class="btn btn-primary" data-act="end">Save this ending</button>'}`;
  } else {
    opts = (n.opts || []).map(([label, to]) => `<button type="button" class="disc-opt" data-go="${esc(to)}" data-a="${esc(label.split(':')[0].replace(/\s*\(.*$/, '').slice(0, 40))}"><span>${esc(label)}</span><span class="disc-to disc-k-${t.nodes[to]?.kind}">→ ${esc(codeOf(to))}</span></button>`).join('');
  }
  return `
    <a class="small" href="#/discovery">← Discovery</a>
    <div class="disc-runhead"><h2 class="card-title">${esc(r.account)}${r.contact ? ` · ${esc(r.contact)}` : ''}</h2>
      <span class="small muted">${esc(r.owner || '')} · started ${esc(fmtDate(r.startedAt?.slice(0, 10)))}${r.treeVersion && r.treeVersion !== t.version ? ' · started on an earlier version of the tree' : ''}</span></div>
    <nav class="disc-path card" aria-label="Path so far"><span class="small muted">Path</span><span class="disc-crumb">START</span>
      ${(r.path || []).map((p) => `<span aria-hidden="true">→</span><span class="disc-crumb"><span class="mono">${esc(codeOf(p.id))}</span> ${esc(p.a)}</span>`).join('')}
      <span aria-hidden="true">→</span><span class="disc-crumb is-cur mono">${esc(n.code)}</span></nav>
    <div class="disc-run">
      <section class="stack-12">
        ${n.banner ? `<div class="disc-banner">${esc(n.banner)}</div>` : ''}
        <article class="card disc-step disc-k-${n.kind}">
          <div class="disc-step-top"><span class="disc-code">${esc(n.code)}</span><span class="small muted">${esc(n.col)}</span></div>
          <h2 class="disc-q">${esc(n.title)}</h2>
          ${n.hint ? `<p>${esc(n.hint)}</p>` : ''}
          ${n.list ? `<ul>${n.list.map((li) => `<li>${esc(li)}</li>`).join('')}</ul>` : ''}
          ${n.say ? `<blockquote class="disc-say">${esc(n.say)}</blockquote>` : ''}
          ${n.why ? `<p class="small"><strong>Why:</strong> ${esc(n.why)}</p>` : ''}
          <div class="disc-opts">${opts}</div>
        </article>
        <div class="toolbar">
          <button type="button" class="btn" data-act="back" ${(r.path || []).length && !ended ? '' : 'disabled'}>← Back a step</button>
          ${ended ? '<button type="button" class="btn" data-act="reopen">Reopen</button>' : ''}
          <button type="button" class="link-btn small" data-act="delete-run">Delete this discovery</button>
        </div>
        <div class="card stack-12">
          <label class="field-label" for="disc-note">Call notes for ${esc(n.code)}</label>
          <textarea class="textarea" id="disc-note" rows="3" placeholder="What they said; questions and objections to log afterwards">${esc(note)}</textarea>
          <p class="small" data-lang>${PREDICT.test(note) ? langWarn() : '<span class="muted">Saved as you type.</span>'}</p>
        </div>
      </section>
      <aside class="card disc-lib" aria-label="From your library"><h3 class="card-title">From your library</h3>
        <p class="small muted">Questions and objections close to this step, by meaning.</p><div data-lib><p class="small muted">Looking…</p></div></aside>
    </div>`;
}

const langWarn = () => '<span class="warn-text">Language check: “predict” is in your notes. If you say it back, Risk Intelligence helps you <strong>anticipate</strong> risk. (A prospect’s own words in quotes are fine.)</span>';

let libSeq = 0;
async function paintLibrary() {
  const r = getRun();
  const el = root?.querySelector('[data-lib]');
  if (!r || !el) return;
  const n = tree().nodes[r.at];
  const seq = ++libSeq;
  const text = [n.title, n.hint, ...(n.list || [])].filter(Boolean).join(' ');
  let hits = null;
  try { hits = await searchByMeaning(text, 6); } catch { hits = null; }
  if (seq !== libSeq || !root?.isConnected) return;
  if (!hits) { el.innerHTML = '<p class="small muted">Matching starts once smart matching has loaded.</p>'; return; }
  const rows = hits.map((h) => getItem(h.id) || getObjection(h.id)).filter(Boolean).slice(0, 4);
  el.innerHTML = rows.length ? rows.map((x) => {
    const obj = x.kind === 'objection';
    return `<a class="disc-libitem ${obj ? 'is-obj' : ''}" href="#/${obj ? `objections?id=${x.id}` : `library/${x.id}`}">
      <span class="small"><strong>${obj ? 'Objection' : 'Question'}${x.standard ? ' · approved' : ''}</strong></span>
      <span class="disc-libq">${obj ? '“' : ''}${esc(x.question)}${obj ? '”' : ''}</span>
      <span class="small">${esc(x.answer.length > 180 ? `${x.answer.slice(0, 178)}…` : x.answer)}</span>
      <span class="small muted">${esc(accountOf(x))}</span></a>`;
  }).join('') : '<p class="small muted">Nothing close to this step in the library yet.</p>';
}

// ---------- Settings (admins only) ----------
function settingsView() {
  const t = tree();
  const rv = revisitDays();
  const n = t.nodes[ui.editNode];
  const customised = !!D().tree;
  return `
    <div class="disc-settings">
      <section class="card stack-12">
        <h2 class="card-title">How long before we revisit?</h2>
        <p class="small muted">Each ending creates a To do reminder this many days later. Leave blank for no reminder.</p>
        ${ENDINGS.map((e) => `<label class="disc-rv"><span>${esc(t.nodes[e].label)}</span><input class="input" type="number" min="1" max="730" data-rv="${e}" value="${rv[e] ?? ''}" placeholder="not set"><span class="small muted">days</span></label>`).join('')}
        <button type="button" class="btn btn-primary" data-act="save-rv">Save revisit periods</button>
      </section>
      <section class="card stack-12">
        <h2 class="card-title">Edit the tree</h2>
        <p class="small muted">Change a step’s wording and answers. Runs in progress keep their path; the tree’s version goes up so you can tell. ${customised ? '<button type="button" class="link-btn small" data-act="reset-tree">Reset to the original tree</button>' : ''}</p>
        <label class="field-label" for="disc-edit-node">Step</label>
        <select class="select" id="disc-edit-node" data-edit-node>${Object.entries(t.nodes).map(([id, x]) => `<option value="${id}" ${id === ui.editNode ? 'selected' : ''}>${esc(x.code)} · ${esc(x.title.slice(0, 60))}</option>`).join('')}</select>
        <label class="field-label" for="en-title">Question or heading</label><textarea class="textarea" id="en-title" rows="2">${esc(n.title)}</textarea>
        <label class="field-label" for="en-hint">Guidance</label><textarea class="textarea" id="en-hint" rows="3">${esc(n.hint || '')}</textarea>
        ${n.say != null ? `<label class="field-label" for="en-say">What to say</label><textarea class="textarea" id="en-say" rows="4">${esc(n.say)}</textarea>` : ''}
        ${n.list ? `<label class="field-label" for="en-list">Points, one per line</label><textarea class="textarea" id="en-list" rows="6">${esc(n.list.join('\n'))}</textarea>` : ''}
        ${n.opts ? `<span class="field-label">Answers</span>${n.opts.map(([label, to], i) => `<div class="disc-optedit"><input class="input" data-opt="${i}" value="${esc(label)}" aria-label="Answer ${i + 1}"><span class="small muted">→ ${esc(t.nodes[to]?.code || to)}</span></div>`).join('')}<span class="small muted">Where each answer leads is fixed here; ask for a change to the tree’s shape.</span>` : ''}
        <button type="button" class="btn btn-primary" data-act="save-node">Save step</button>
      </section>
    </div>`;
}

// ---------- Actions ----------
function patchRun(fn) {
  const id = ui.runId;
  return saveDiscovery((x) => { const r = x.runs.find((y) => y.id === id); if (r) { fn(r); r.updatedAt = new Date().toISOString(); r.updatedBy = userLabel(); } });
}

export function startDiscovery(prefill = {}) {
  const accounts = [...new Set(state.items.filter(isQuestion).map(accountOf).concat(state.objections.map(accountOf)))].filter((a) => a && a !== 'Unknown').sort();
  openDialog({
    title: 'Start a Risk Intelligence discovery',
    body: `<div class="stack-12">
      <div class="field"><label class="field-label" for="sd-acct">Account</label><input class="input" id="sd-acct" list="sd-accts" value="${esc(prefill.account || '')}" placeholder="Existing Flex EHS client"><datalist id="sd-accts">${accounts.map((a) => `<option value="${esc(a)}">`).join('')}</datalist></div>
      <div class="field"><label class="field-label" for="sd-contact">Contact</label><input class="input" id="sd-contact" value="${esc(prefill.contact || '')}"></div>
      <div class="field"><label class="field-label" for="sd-owner">Who’s running it (CAE, or AE in the post-sale window)</label><input class="input" id="sd-owner" value="${esc(prefill.owner || '')}"></div>
    </div>`,
    foot: '<div class="right"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok>Start at X1</button></div>',
    onMount: (d) => {
      d.querySelector('#sd-acct').focus();
      d.querySelector('[data-ok]').addEventListener('click', async () => {
        const account = d.querySelector('#sd-acct').value.trim();
        if (!account) { toastError('Which account?'); return; }
        const now = new Date().toISOString();
        const run = { id: uid('disc'), account, contact: d.querySelector('#sd-contact').value.trim(), owner: d.querySelector('#sd-owner').value.trim(),
          at: 'X1', path: [], gate: [], demo: [], notes: {}, startedAt: now, updatedAt: now, by: userLabel(), treeVersion: tree().version };
        if (await saveDiscovery((x) => x.runs.push(run))) { d.close(); location.hash = `#/discovery?run=${encodeURIComponent(run.id)}`; }
      });
    },
  });
}

async function onClick(e) {
  const t = e.target;
  const v = t.closest('[data-view]');
  if (v) { ui.view = v.dataset.view; history.replaceState(null, '', `#/discovery${ui.view === 'board' ? '' : `?view=${ui.view}`}`); update(); return; }
  const st = t.closest('[data-start]');
  if (st) { startDiscovery({ account: st.dataset.start }); return; }
  const nd = t.closest('[data-node]');
  if (nd) { ui.nodeSel = nd.dataset.node; update(); return; }
  const go = t.closest('[data-go]');
  if (go) {
    const to = go.dataset.go;
    await patchRun((r) => { r.path = [...(r.path || []), { id: r.at, a: go.dataset.a, to }]; r.at = to; });
    return;
  }
  const g = t.closest('[data-gate]');
  if (g) { const i = Number(g.dataset.gate); await patchRun((r) => { r.gate = [...(r.gate || [])]; r.gate[i] = g.checked; }); return; }
  const dm = t.closest('[data-demo]');
  if (dm) {
    const i = Number(dm.dataset.demo);
    await patchRun((r) => { r.demo = [...(r.demo || [])]; r.demo[i] = dm.checked; if (r.at === 'DEMO') r.outcome = 'DEMO'; });
    return;
  }
  const act = t.closest('[data-act]')?.dataset.act;
  if (act === 'new') startDiscovery();
  else if (act === 'back') await patchRun((r) => { const last = (r.path || []).pop(); if (last) r.at = last.id; if (r.at !== 'DEMO' && r.outcome === 'DEMO') delete r.outcome; });
  else if (act === 'book') { if (await patchRun((r) => { r.outcome = 'DEMO'; r.booked = true; r.bookedAt = todayISO(); })) toast('Demo marked as booked'); }
  else if (act === 'end') {
    const days = revisitDays()[getRun()?.at];
    if (await patchRun((r) => { r.outcome = r.at; r.endedAt = todayISO(); if (days) r.revisitOn = addDaysISO(todayISO(), days); else delete r.revisitOn; })) toast('Ending saved');
  } else if (act === 'reopen') await patchRun((r) => { delete r.outcome; delete r.revisitOn; delete r.booked; });
  else if (act === 'delete-run') {
    const r = getRun();
    if (!r || !await confirmDialog({ title: `Delete the discovery for ${r.account}?`, message: 'Its path and notes are removed for everyone.', confirmLabel: 'Delete', danger: true })) return;
    const copy = structuredClone(r);
    if (await saveDiscovery((x) => { x.runs = x.runs.filter((y) => y.id !== r.id); })) {
      location.hash = '#/discovery';
      toast('Discovery deleted', { action: { label: 'Undo', run: () => saveDiscovery((x) => x.runs.push(copy)) } });
    }
  } else if (act === 'save-rv' && isAdmin()) {
    const rv = {};
    root.querySelectorAll('[data-rv]').forEach((i) => { const n = Number(i.value); rv[i.dataset.rv] = i.value && n > 0 ? Math.round(n) : null; });
    if (await saveDiscovery((x) => { x.revisit = rv; })) toast('Revisit periods saved');
  } else if (act === 'save-node' && isAdmin()) {
    const id = ui.editNode;
    const next = structuredClone(tree());
    const n = next.nodes[id];
    n.title = root.querySelector('#en-title').value.trim() || n.title;
    n.hint = root.querySelector('#en-hint').value.trim();
    if (root.querySelector('#en-say')) n.say = root.querySelector('#en-say').value.trim();
    if (root.querySelector('#en-list')) n.list = root.querySelector('#en-list').value.split('\n').map((s) => s.trim()).filter(Boolean);
    root.querySelectorAll('[data-opt]').forEach((i) => { const k = Number(i.dataset.opt); if (i.value.trim()) n.opts[k][0] = i.value.trim(); });
    next.version = (next.version || 1) + 1;
    next.editedAt = new Date().toISOString(); next.editedBy = userLabel();
    if (await saveDiscovery((x) => { x.tree = next; })) toast(`${n.code} saved · tree version ${next.version}`);
  } else if (act === 'reset-tree' && isAdmin()) {
    if (!await confirmDialog({ title: 'Reset to the original tree?', message: 'Every wording change is undone. Runs keep their paths.', confirmLabel: 'Reset' })) return;
    if (await saveDiscovery((x) => { x.tree = { ...structuredClone(DEFAULT_TREE), version: (tree().version || 1) + 1 }; })) toast('Tree reset');
  }
}

function onInput(e) {
  const t = e.target;
  if (t.id === 'disc-note') {
    const text = t.value;
    const at = getRun()?.at;
    const el = root.querySelector('[data-lang]');
    if (el) el.innerHTML = PREDICT.test(text) ? langWarn() : '<span class="muted">Saved.</span>';
    patchRun((r) => { r.notes = { ...(r.notes || {}), [at]: text }; });
  }
  if (t.matches?.('[data-edit-node]')) { ui.editNode = t.value; update(); }
}
