// Discovery: a framework of guided discovery paths (one per product or motion). Each path is a
// tree of steps that reps walk live on a call. Risk Intelligence is the first path.
// Paths, runs and settings live in insightConfig.discovery. Only admins (ADMINS in config.js)
// can create, edit or publish paths.

import { state, mutate, userLabel, searchByMeaning, getItem, getObjection } from './store.js';
import { accountOf, isQuestion } from './model.js';
import { ADMINS } from './config.js';
import { toast, toastError, openDialog, confirmDialog } from './ui.js';
import { esc, icon, pluralize, uid, fmtDate, todayISO, addDaysISO, debounce, highlight } from './utils.js';

// ---------- Step types ----------
export const KINDS = {
  q: { label: 'Question', hint: 'Answers, each leading to another step' },
  say: { label: 'Say this', hint: 'A script to read, then the next step' },
  gate: { label: 'Gate', hint: 'A checklist; anything unticked goes back to the step that covers it' },
  action: { label: 'Action', hint: 'A checklist with required items; finishing it is a qualified outcome' },
  end: { label: 'Ending', hint: 'Qualified, nurture or not yet, with an optional revisit' },
};
export const CATEGORIES = { qualified: 'Qualified', nurture: 'Nurture', notyet: 'Not yet' };
/** Answer button colors an admin can pick per answer. Gray is the default and isn't stored. */
export const TONES = { gray: 'Gray', green: 'Green', yellow: 'Yellow', red: 'Red' };
const toneOf = (c) => (TONES[c] && c !== 'gray' ? c : 'gray');

// ---------- The first path: Risk Intelligence ----------
const RI = {
  id: 'ri', name: 'Risk Intelligence', product: 'Flex Risk Intelligence', audience: 'Existing Flex EHS clients',
  description: 'Run on discovery with existing Flex EHS clients before scheduling a Flex Risk Intelligence demo. Built for CAEs, and for net-new AEs who still own the account shortly after the sale.',
  tags: ['risk intelligence', 'existing clients', 'AI'], status: 'published', version: 1, start: 'X1',
  lanes: ['Existing clients · CAE, or AE in the post-sale window', 'G2 · “We already do this with AI”', 'Q · Qualify, then book (or park it)'],
  rules: { language: [['predict', 'anticipate']], text: 'No SE on the opp, no demo · say anticipate, never predict' },
  nodes: {
    X1: { kind: 'q', lane: 0, code: 'X1', title: 'Do you have Near Miss and Hazard Observation / Good Catch reporting set up in Flex?', hint: 'Always ask this first.', opts: [['Yes', 'X2'], ['No', 'X1a']] },
    X1a: { kind: 'q', lane: 0, code: 'X1a', title: 'If no, find out why.', hint: '', opts: [['Using another system: ask why they report there instead of Flex', 'DQ_OUT'], ['Needs help setting it up: bring in the CSM/CAE', 'NURA'], ['Not capturing them at all', 'DQ_CULT']] },
    X2: { kind: 'q', lane: 0, code: 'X2', title: '“How would you describe your current engagement level with those forms?”', hint: 'Listen for how often they’re submitted, which sites lead or lag, and whether frontline workers report or only supervisors. Check usage with the CSM/CAE first.', opts: [['Average or above', 'X3'], ['Strong at a few sites, weak at others (still qualifies; keep coaching the weak sites)', 'X3'], ['Low', 'X2b']] },
    X2b: { kind: 'q', lane: 0, code: 'X2 · low', title: '“Have you implemented the new Hazard Agent in Flex Forms?”', hint: '', opts: [['No: the CSM/CAE rolls it out', 'NURA'], ['Yes, and engagement is still low', 'DQ_CULT']] },
    X3: { kind: 'q', lane: 0, code: 'X3', title: '“What AI or analytics tools are you currently using, if any?”', hint: 'ChatGPT, Copilot, Claude, BI dashboards, an in-house model, or another vendor’s AI connection.', opts: [['Tools they rely on to find risk', 'G21'], ['None, or only for writing reports', 'X4']] },
    X4: { kind: 'q', lane: 0, code: 'X4', title: 'How do you decide which site or risk gets attention first?', hint: 'Which Flex records or reports take the most effort to interpret? Who connects incidents, training gaps and inspection findings today, and how long does it take?', opts: [['Clear pain', 'Q'], ['“We’re fine as is”', 'X4b']] },
    X4b: { kind: 'q', lane: 0, code: 'X4 · dig', title: 'Keep digging.', hint: 'Are priorities set by lagging indicators (TRIR, recordables, lost time) or leading ones (near misses, observations, SIF potential)? What did your last serious incident cost in workers’ comp, downtime and lost time?', why: 'Teams that steer only by lagging indicators rarely see meaningful drops in those costs. Use their numbers; never promise Risk Intelligence will cut them.', opts: [['Pain surfaces', 'Q'], ['Still content', 'DQ_URG']] },
    G21: { kind: 'q', lane: 1, code: 'G2.1', banner: 'Strongest detractor we see. Their AI agents already build dashboards, analyze trends and run workflows, so Risk Intelligence looks less valuable at first. Don’t DQ: tech stack never disqualifies. Keep digging for gaps.', title: 'Learn their setup before you position.', hint: 'What tool, on what data? Who runs the prompts, and how often? What questions does it answer today?', opts: [['Next: find the gaps', 'G22']] },
    G22: { kind: 'q', lane: 1, code: 'G2.2', title: 'Find the gaps.', hint: '', list: ['Data privacy: what do that tool’s terms say about training on your data? How is sensitive incident data protected if it’s ever part of legal action?', 'Does anything surface risk without someone asking?', 'Does it rank by potential severity, or by report volume?', 'Does it connect incidents, near misses, training and inspections, and reconcile site terms?', 'Can you open the source record behind each answer for an auditor?', 'Does every site get the same answer from the same data?', 'Who keeps it running if that person leaves?'], opts: [['Next: what to say', 'SAY']] },
    SAY: { kind: 'say', lane: 1, code: 'Say this', title: 'Position Risk Intelligence against a connection.', say: '“A connection gives a model access to your records. It doesn’t tell it which risks matter. Risk Intelligence ranks by potential severity, surfaces risk on a schedule, and every finding opens its source record in Flex.” On privacy: “It works inside your Flex instance, and access follows each user’s Flex account.”', why: 'Route model-training questions to the SE or Product. Never knock their tools.', opts: [['Next', 'G23']] },
    G23: { kind: 'q', lane: 1, code: 'G2.3', title: 'Did they name at least one gap?', hint: '', opts: [['Yes: invite their AI owner and IT/governance; ask the SE to run the same-question test on that gap', 'Q'], ['Not yet', 'G23b']] },
    G23b: { kind: 'say', lane: 1, code: 'G2.3 · not yet', title: 'Don’t DQ. Raise the common flaws of homegrown agents.', say: '“Who on your team improves this agent full-time?” Few companies in our industries have even one person dedicated to EHS AI. Novara has a large development team improving Risk Intelligence constantly, so a homegrown agent falls further behind over time.', opts: [['Repeat G2.2 with whoever owns their AI setup', 'G22']] },
    Q: { kind: 'gate', lane: 2, code: 'Q', title: 'Is this a qualified Risk Intelligence opportunity?', hint: 'This gate checks culture and tech stack, not MEDDPICC. Tick what you confirmed; anything left open sends you back to the branch that covers it.', to: 'DEMO',
      gate: [['They report near misses and observations in Flex, or will on Flex', 'X1'], ['Engagement is strong at least at some sites', 'X2'], ['Any AI setup they run has a gap Risk Intelligence can win', 'G22'], ['There’s one risk question the demo can answer', 'X4']] },
    DEMO: { kind: 'action', lane: 2, code: 'DEMO', title: 'Book the SE-led demo.', hint: 'Add the SE to the opp first. Send them the risk question, data scope, attendees and which detractor group came up on the next step. The AE opens on the pain and closes on the next step; the SE runs the product.', doneLabel: 'Demo booked',
      checks: [['SE added to the opp', true], ['Risk question sent to the SE', false], ['Data scope sent', false], ['Attendees sent', false], ['Which detractor group came up (culture or tech stack)', false]] },
    NURA: { kind: 'end', lane: 2, code: 'NURTURE A', category: 'nurture', label: 'Nurture A', revisit: 90, title: 'Build the data first.', hint: 'CSM/CAE helps set up and drive near miss and observation reporting, or rolls out Hazard Agent. Come back once it’s live.' },
    DQ_CULT: { kind: 'end', lane: 2, code: 'DQ: CULTURE', category: 'notyet', label: 'Culture', revisit: null, title: 'Not yet: reporting culture first.', hint: 'They don’t capture near misses or observations at all, or forms and Hazard Agent are live but engagement is still low. Don’t create a Risk Intelligence opp; the CSM/CAE coaches on reporting culture and engagement first.' },
    DQ_OUT: { kind: 'end', lane: 2, code: 'DQ: REPORTING OUTSIDE FLEX', category: 'notyet', label: 'Reporting outside Flex', revisit: null, title: 'Not yet: reporting lives elsewhere.', hint: 'Near misses and observations go into another system, so Flex utilization is too low. Note why on the account. No Risk Intelligence opp until the CSM/CAE has moved that reporting into Flex.' },
    DQ_URG: { kind: 'end', lane: 2, code: 'DQ: NO URGENCY', category: 'notyet', label: 'No urgency', revisit: null, title: 'Not yet: no urgency.', hint: 'Still content steering by lagging indicators after the discussion. No interest or urgency right now, so no Risk Intelligence opp.' },
  },
};

// A new path starts from this.
const BLANK = (name) => ({
  name, product: '', audience: '', description: '', tags: [], status: 'draft', version: 1, start: 'S1',
  lanes: ['Discovery', 'Qualify'], rules: { language: [], text: '' },
  nodes: {
    S1: { kind: 'q', lane: 0, code: 'S1', title: 'Your first question', hint: '', opts: [['Yes', 'QUAL'], ['No', 'NOTYET']] },
    QUAL: { kind: 'end', lane: 1, code: 'QUALIFIED', category: 'qualified', label: 'Qualified', revisit: null, title: 'Qualified: book the next step.', hint: '' },
    NOTYET: { kind: 'end', lane: 1, code: 'NOT YET', category: 'notyet', label: 'Not yet', revisit: null, title: 'Not yet.', hint: '' },
  },
});

// ---------- Data access ----------
const D = () => state.config.discovery || {};
export const isAdmin = () => !!state.user?.email && (ADMINS || []).map((e) => e.toLowerCase()).includes(state.user.email.toLowerCase());

/** All paths. Before any path is saved, Risk Intelligence comes from the code, with any earlier admin edits applied. */
export function paths() {
  const saved = D().paths;
  if (saved && Object.keys(saved).length) return saved;
  return { ri: legacyRI() };
}
function legacyRI() {
  const p = structuredClone(RI);
  const old = D().tree; // edits made with the first version of Discovery
  if (old?.nodes) {
    for (const [id, n] of Object.entries(old.nodes)) {
      if (!p.nodes[id]) continue;
      for (const k of ['title', 'hint', 'say', 'list']) if (n[k] != null) p.nodes[id][k] = n[k];
      if (n.opts) n.opts.forEach(([label], i) => { if (p.nodes[id].opts?.[i]) p.nodes[id].opts[i][0] = label; });
    }
    p.version = old.version || 1;
  }
  const rv = D().revisit || {};
  for (const [id, days] of Object.entries(rv)) if (p.nodes[id]) p.nodes[id].revisit = days;
  return p;
}
export const getPath = (id) => paths()[id];
const liveRuns = () => (D().runs || []).map(normRun);
/** Runs from the first version (one path, fixed checklists) read as framework runs. */
function normRun(r) {
  if (r.pathId) return r;
  const checks = { ...(r.checks || {}) };
  if (r.gate) checks.Q = r.gate;
  if (r.demo) checks.DEMO = r.demo;
  return { ...r, pathId: 'ri', checks, done: r.done ?? r.booked };
}
export const runs = (pathId) => liveRuns().filter((r) => !pathId || r.pathId === pathId);

function saveDiscovery(fn) {
  return mutate((d) => {
    d.insightConfig ||= {};
    const x = d.insightConfig.discovery ||= {};
    if (!Array.isArray(x.runs)) x.runs = [];
    if (!x.paths || !Object.keys(x.paths).length) x.paths = { ri: legacyRI() };
    x.runs = x.runs.map(normRun);
    fn(x);
  });
}

/** Where a run stands: open, blocked (required check left), a finished action, or an ending's category. */
export function runStatus(r) {
  const p = getPath(r.pathId);
  const n = p?.nodes[r.at];
  if (!n) return { col: 'open', label: 'Step removed from the path' };
  if (n.kind === 'end' && r.outcome === r.at) return { col: n.category, label: n.label || CATEGORIES[n.category] };
  if (n.kind === 'action') {
    const req = (n.checks || []).map(([, rq], i) => rq && !(r.checks?.[r.at] || [])[i]).some(Boolean);
    if (r.done) return { col: 'qualified', label: n.doneLabel || 'Done' };
    return { col: 'qualified', label: req ? 'Blocked: required check open' : 'Checklist in progress', blocked: req };
  }
  return { col: 'open', label: `At ${n.code}` };
}

/** To do cards for discovery: required checks left open on an action step, and endings due for a revisit. */
export function discoveryCards(today) {
  const out = [];
  for (const r of liveRuns()) {
    const p = getPath(r.pathId);
    const n = p?.nodes[r.at];
    if (!n) continue;
    if (n.kind === 'action' && !r.done && runStatus(r).blocked) out.push({ type: 'discblock', key: `discblock:${r.id}`, prio: 1.5, run: r, path: p, node: n });
    if (r.revisitOn && r.revisitOn <= today && r.outcome) out.push({ type: 'discrevisit', key: `discrevisit:${r.id}:${r.revisitOn}`, prio: 2.5, run: r, path: p, node: n });
  }
  return out;
}

/** Problems that stop a path from being published. */
export function validate(p) {
  const errs = [], warns = [];
  const ids = Object.keys(p.nodes || {});
  const has = (id) => ids.includes(id);
  if (!has(p.start)) errs.push('The start step doesn’t exist.');
  const codes = {};
  for (const [id, n] of Object.entries(p.nodes)) {
    codes[n.code] = (codes[n.code] || 0) + 1;
    if (!n.title?.trim()) errs.push(`${n.code || id}: needs a question or heading.`);
    if ((n.kind === 'q' || n.kind === 'say') && !(n.opts || []).length) errs.push(`${n.code}: has no answer or next step.`);
    for (const [label, to] of n.opts || []) {
      if (!label?.trim()) errs.push(`${n.code}: an answer has no label.`);
      if (!has(to)) errs.push(`${n.code}: “${label}” leads nowhere.`);
    }
    if (n.kind === 'gate') {
      if (!has(n.to)) errs.push(`${n.code}: “all confirmed” leads nowhere.`);
      for (const [text, back] of n.gate || []) if (!has(back)) errs.push(`${n.code}: “${text}” has no step to go back to.`);
      if (!(n.gate || []).length) errs.push(`${n.code}: the gate has no checklist items.`);
    }
    if (n.kind === 'action' && !(n.checks || []).length) errs.push(`${n.code}: the action has no checklist items.`);
    if (n.kind === 'end' && !CATEGORIES[n.category]) errs.push(`${n.code}: choose qualified, nurture or not yet.`);
  }
  for (const [c, k] of Object.entries(codes)) if (k > 1) errs.push(`The code “${c}” is used ${k} times.`);
  // Reachability from the start
  const seen = new Set(); const stack = [p.start];
  while (stack.length) {
    const id = stack.pop();
    if (!has(id) || seen.has(id)) continue;
    seen.add(id);
    const n = p.nodes[id];
    (n.opts || []).forEach(([, to]) => stack.push(to));
    if (n.kind === 'gate') { stack.push(n.to); (n.gate || []).forEach(([, b]) => stack.push(b)); }
  }
  for (const id of ids) if (!seen.has(id)) warns.push(`${p.nodes[id].code} can’t be reached from the start.`);
  if (!Object.values(p.nodes).some((n) => n.kind === 'end' || n.kind === 'action')) errs.push('The path has no ending.');
  return { errs, warns };
}

/** Keyword search across paths: name, product, audience, tags, description and every step's text. */
export function searchPaths(q, { includeDrafts = false } = {}) {
  const terms = q.toLowerCase().replace(/[^\p{L}\p{N}\s"]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const words = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/);
  const matches = (text) => { const w = words(text); return terms.every((t) => w.some((x) => x.startsWith(t))); };
  const out = [];
  for (const p of Object.values(paths())) {
    if (p.status === 'archived' || (p.status !== 'published' && !includeDrafts)) continue;
    const meta = [p.name, p.product, p.audience, p.description, (p.tags || []).join(' ')].join(' ');
    const steps = Object.entries(p.nodes).filter(([, n]) => matches([n.code, n.title, n.hint, n.say, n.why, n.banner, ...(n.list || []), ...(n.opts || []).map((o) => o[0]), ...(n.gate || []).map((g) => g[0]), ...(n.checks || []).map((c) => c[0]), n.label].join(' ')));
    if (matches(meta) || steps.length) out.push({ path: p, meta: matches(meta), steps: steps.map(([id, n]) => ({ id, n })) });
  }
  return out.map((r) => ({ ...r, terms }));
}

const ruleRe = (p) => (p.rules?.language || []).filter(([a]) => a).map(([avoid, prefer]) => ({ avoid, prefer, re: new RegExp(`\\b${avoid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\w*`, 'i') }));
function languageCheck(p, text) {
  const t = String(text || '').replace(/“[^”]*”|"[^"]*"/g, ' '); // a prospect's own words in quotes are fine
  return ruleRe(p).filter((r) => r.re.test(t));
}

// ---------- Screen state ----------
const ui = { pathId: null, view: 'home', runId: null, nodeSel: null, editNode: null, q: '', edit: null };
let root = null;

export function mount(el, params = {}) {
  root = el;
  ui.runId = params.run || null;
  const r = ui.runId && runs().find((x) => x.id === ui.runId);
  ui.pathId = params.path || r?.pathId || null;
  ui.view = r ? 'run' : ui.pathId ? (params.view || 'board') : 'home';
  if (params.step) { ui.nodeSel = params.step; ui.editNode = params.step; }
  ui.edit = null;
  ui.q = params.q || '';
  el.onclick = onClick;
  el.oninput = debounce(onInput, 350);
  el.onchange = onChange;
  update(true);
}

const setHash = () => {
  const h = ui.view === 'home' ? '#/discovery' : ui.view === 'run' ? `#/discovery?run=${encodeURIComponent(ui.runId)}` : `#/discovery?path=${encodeURIComponent(ui.pathId)}${ui.view === 'board' ? '' : `&view=${ui.view}`}`;
  history.replaceState(null, '', h);
};

export function update(force = false) {
  if (!root) return;
  const a = document.activeElement;
  // Typing call notes or editing a step must not be redrawn under the cursor.
  if (!force && a && root.contains(a) && (a.id === 'disc-note' || a.closest?.('[data-editor]'))) return;
  if (ui.view === 'settings' && !isAdmin()) ui.view = 'board';
  const p = ui.pathId ? getPath(ui.pathId) : null;
  if (ui.view !== 'home' && !p) ui.view = 'home';
  const body = ui.view === 'home' ? homeView() : ui.view === 'run' ? runView(p) : pathView(p);
  root.innerHTML = `<div class="page disc">${body}</div>`;
  if (ui.view === 'run') paintLibrary();
}

// ---------- Home: every path, and search ----------
function homeView() {
  const all = Object.values(paths()).filter((p) => p.status !== 'archived' || isAdmin());
  const q = ui.q.trim();
  const res = q ? searchPaths(q, { includeDrafts: isAdmin() }) : null;
  const card = (p) => {
    const rs = runs(p.id);
    const qual = rs.filter((r) => runStatus(r).col === 'qualified').length;
    return `<a class="card disc-pcard" href="#/discovery?path=${encodeURIComponent(p.id)}">
      <span class="disc-pcard-top"><strong>${esc(p.name)}</strong>${p.status !== 'published' ? `<span class="badge">${esc(p.status === 'draft' ? 'Draft' : 'Archived')}</span>` : ''}</span>
      ${p.product || p.audience ? `<span class="small muted">${esc([p.product, p.audience].filter(Boolean).join(' · '))}</span>` : ''}
      ${p.description ? `<span class="small">${esc(p.description.length > 180 ? `${p.description.slice(0, 178)}…` : p.description)}</span>` : ''}
      <span class="small muted">${pluralize(Object.keys(p.nodes).length, 'step')} · version ${p.version || 1} · ${pluralize(rs.length, 'run')}${rs.length ? ` · ${qual} qualified` : ''}</span>
      ${(p.tags || []).length ? `<span class="disc-tags">${p.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</span>` : ''}</a>`;
  };
  return `
    <header class="page-head">
      <div><h1 class="page-title">Discovery</h1>
        <p class="page-sub">Guided discovery paths to walk live on a call, one per product or motion. Pick a path, or search every path’s questions, scripts and endings.</p></div>
      <div class="page-actions">
        ${isAdmin() ? `<button type="button" class="btn" data-act="new-path">${icon('plus', 'icon-sm')}New path</button>` : ''}
        <button type="button" class="btn btn-primary" data-act="new">${icon('plus', 'icon-sm')}Start a discovery</button></div>
    </header>
    <label class="search">${icon('search')}<span class="visually-hidden">Search paths</span>
      <input type="search" id="disc-search" value="${esc(ui.q)}" placeholder="Search paths, questions, scripts, endings…" autocomplete="off"></label>
    ${res ? `<section class="stack-12" aria-label="Search results">
      <p class="small muted">${res.length ? `${pluralize(res.reduce((a, r) => a + r.steps.length, 0), 'step')} in ${pluralize(res.length, 'path')}` : 'No path matches.'}</p>
      ${res.map((r) => `<div class="card stack-12"><a href="#/discovery?path=${encodeURIComponent(r.path.id)}"><strong>${highlight(r.path.name, r.terms)}</strong></a>
        ${r.meta && !r.steps.length ? `<span class="small">${highlight([r.path.product, r.path.audience, (r.path.tags || []).join(', ')].filter(Boolean).join(' · '), r.terms)}</span>` : ''}
        ${r.steps.map((s) => `<a class="disc-hit" href="#/discovery?path=${encodeURIComponent(r.path.id)}&view=map&step=${encodeURIComponent(s.id)}"><span class="disc-code">${esc(s.n.code)}</span><span>${highlight(s.n.title, r.terms)}${s.n.hint ? `<span class="small muted"> · ${highlight(s.n.hint.length > 140 ? `${s.n.hint.slice(0, 138)}…` : s.n.hint, r.terms)}</span>` : ''}</span></a>`).join('')}</div>`).join('')}
    </section>` : `<div class="disc-pgrid">${all.map(card).join('')}</div>`}`;
}

// ---------- A path: tabs ----------
function pathView(p) {
  const tabs = [['board', 'Accounts'], ['map', 'Map'], ['steps', 'Steps'], ...(isAdmin() ? [['settings', 'Edit path']] : [])];
  const body = ui.view === 'map' ? mapView(p) : ui.view === 'steps' ? stepsView(p) : ui.view === 'settings' ? settingsView(p) : boardView(p);
  return `
    <a class="small" href="#/discovery">← All paths</a>
    <header class="page-head">
      <div><h1 class="page-title">${esc(p.name)} discovery${p.status !== 'published' ? ` <span class="badge">${p.status === 'draft' ? 'Draft' : 'Archived'}</span>` : ''}</h1>
        <p class="page-sub">${esc(p.description || '')}${p.rules?.text ? ` <strong>Rules that never bend:</strong> ${esc(p.rules.text)}.` : ''}</p></div>
      <div class="page-actions">${runs(p.id).length ? `<a class="btn" href="#/discprint?path=${encodeURIComponent(p.id)}">${icon('file', 'icon-sm')}PDF of calls</a>` : ''}<button type="button" class="btn btn-primary" data-act="new" ${p.status === 'published' || isAdmin() ? '' : 'disabled'}>${icon('plus', 'icon-sm')}${p.status === 'published' ? 'Start a discovery' : 'Test run'}</button></div>
    </header>
    <div class="tabs" role="tablist" aria-label="Path views">${tabs.map(([k, l]) => `<button type="button" class="tab" role="tab" data-view="${k}" aria-selected="${ui.view === k}">${l}</button>`).join('')}</div>
    ${body}`;
}

const COLS = [['open', 'In discovery', 'Run started, no ending yet'], ['qualified', 'Qualified', 'Passed the path; next step booked or in progress'], ['nurture', 'Nurture', 'Come back later'], ['notyet', 'Not yet', 'Ended without an opportunity'], ['none', 'Not started', 'Accounts in the hub with no run on this path']];

function latestRuns(pathId) {
  const by = new Map();
  for (const r of runs(pathId)) { const k = r.account.toLowerCase(); const x = by.get(k); if (!x || (r.updatedAt || '') > (x.updatedAt || '')) by.set(k, r); }
  return [...by.values()];
}
const hubAccounts = () => [...new Set(state.items.filter(isQuestion).map(accountOf).concat(state.objections.map(accountOf)))].filter((a) => a && a !== 'Unknown').sort();

function boardView(p) {
  const latest = latestRuns(p.id);
  const today = todayISO();
  const started = new Set(latest.map((r) => r.account.toLowerCase()));
  const notStarted = hubAccounts().filter((a) => !started.has(a.toLowerCase()));
  const card = (r) => {
    const s = runStatus(r);
    const flag = s.blocked ? `<span class="warn-text">Required check open</span>`
      : r.revisitOn ? `<span class="${r.revisitOn <= today ? 'warn-text' : ''}">Revisit ${esc(fmtDate(r.revisitOn))}</span>`
        : (s.col === 'nurture' || s.col === 'notyet') ? '<span class="muted">Revisit: not set</span>' : esc(s.label);
    return `<a class="card disc-card disc-c-${s.col}" href="#/discovery?run=${encodeURIComponent(r.id)}">
      <strong>${esc(r.account)}</strong>
      <span class="small">${esc(s.col === 'open' ? p.nodes[r.at]?.title || '' : s.blocked ? `At ${p.nodes[r.at]?.code}` : s.label)}</span>
      <span class="small">${flag}</span>
      <span class="small muted">${esc(r.owner || r.by || '')} · ${esc(fmtDate((r.updatedAt || r.startedAt || '').slice(0, 10)))}${r.test ? ' · test run' : ''}</span></a>`;
  };
  return `<div class="disc-board">${COLS.map(([k, name, hint]) => {
    const list = k === 'none' ? [] : latest.filter((r) => runStatus(r).col === k).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const n = k === 'none' ? notStarted.length : list.length;
    return `<section class="disc-col" aria-label="${esc(name)}"><header><strong>${esc(name)}</strong><span class="mono muted">${n}</span></header><span class="small muted">${esc(hint)}</span>
      ${k === 'none' ? notStarted.slice(0, 30).map((a) => `<button type="button" class="card disc-card disc-c-none" data-start="${esc(a)}"><strong>${esc(a)}</strong><span class="small muted">Start a discovery</span></button>`).join('') + (notStarted.length > 30 ? `<span class="small muted">${notStarted.length - 30} more</span>` : '')
        : list.map(card).join('') || '<span class="small muted">None yet.</span>'}</section>`;
  }).join('')}</div>`;
}

// ---------- Map ----------
function mapView(p) {
  const all = runs(p.id);
  const reached = (id) => all.filter((r) => r.at === id || (r.path || []).some((x) => x.id === id)).length;
  const sel = ui.nodeSel && p.nodes[ui.nodeSel] ? ui.nodeSel : null;
  const counts = { qualified: 0, nurture: 0, notyet: 0, open: 0 };
  all.forEach((r) => { counts[runStatus(r).col]++; });
  const nodeCard = ([id, n]) => {
    const count = reached(id);
    const splits = (n.opts || []).map(([label, to, color]) => ({ label: label.split(':')[0].replace(/\s*\(.*$/, ''), to, tone: toneOf(color), k: all.filter((r) => (r.path || []).some((x) => x.id === id && x.to === to)).length }));
    return `<button type="button" class="card disc-node disc-k-${n.kind} ${sel === id ? 'is-sel' : ''}" data-node="${id}">
      <span class="disc-node-top"><span class="disc-code">${esc(n.code)}</span><span class="mono">${count}</span></span>
      <span class="disc-node-title">${esc(n.title)}</span>
      ${splits.map((s) => `<span class="disc-split"><span>${esc(s.label)} → <span class="mono">${esc(p.nodes[s.to]?.code || '?')}</span></span><span class="bar-track"><span class="bar-fill disc-bar-${s.tone}" style="width:${count ? Math.round((s.k / count) * 100) : 0}%"></span></span><span class="mono">${s.k}</span></span>`).join('')}
    </button>`;
  };
  const who = sel ? all.filter((r) => r.at === sel || (r.path || []).some((x) => x.id === sel)) : [];
  return `
    <div class="kpis">
      <div class="kpi"><span class="kpi-label">Accounts run</span><span class="kpi-value">${new Set(all.map((r) => r.account.toLowerCase())).size}</span></div>
      <div class="kpi"><span class="kpi-label">Qualified</span><span class="kpi-value">${counts.qualified}</span><span class="kpi-sub">${all.filter((r) => runStatus(r).blocked).length} blocked by a required check</span></div>
      <div class="kpi"><span class="kpi-label">Nurture</span><span class="kpi-value">${counts.nurture}</span></div>
      <div class="kpi"><span class="kpi-label">Not yet</span><span class="kpi-value">${counts.notyet}</span><span class="kpi-sub">${counts.open} still in discovery</span></div>
    </div>
    ${all.length ? '' : '<p class="muted">No runs on this path yet: counts appear as discoveries are run.</p>'}
    <div class="disc-map-wrap">
      <div class="disc-map" style="grid-template-columns:repeat(${Math.max(1, p.lanes.length)},minmax(0,1fr))">${p.lanes.map((lane, li) => `<section class="disc-col"><span class="small muted"><strong>${esc(lane)}</strong></span>${Object.entries(p.nodes).filter(([, n]) => (n.lane ?? 0) === li).map(nodeCard).join('')}</section>`).join('')}</div>
      <aside class="card disc-who">${sel ? `<span class="disc-code">${esc(p.nodes[sel].code)}</span><h2 class="card-title">${esc(p.nodes[sel].title)}</h2>
        ${p.nodes[sel].hint ? `<p class="small">${esc(p.nodes[sel].hint)}</p>` : ''}
        <p class="small muted">${pluralize(who.length, 'run')} reached this step</p>
        ${who.map((r) => `<a class="disc-who-row" href="#/discovery?run=${encodeURIComponent(r.id)}"><strong>${esc(r.account)}</strong><span class="small muted">${esc(runStatus(r).label)}</span></a>`).join('')}`
        : '<p class="muted">Click a step to see its guidance and which accounts reached it.</p>'}</aside>
    </div>`;
}

// ---------- Steps: the whole path, readable (everyone) ----------
function stepsView(p) {
  return `<div class="disc-steps">${p.lanes.map((lane, li) => `<section class="stack-12"><h2 class="card-title">${esc(lane)}</h2>
    ${Object.entries(p.nodes).filter(([, n]) => (n.lane ?? 0) === li).map(([id, n]) => `<article class="card disc-step disc-k-${n.kind}" id="step-${esc(id)}">
      <div class="disc-step-top"><span class="disc-code">${esc(n.code)}</span><span class="small muted">${esc(KINDS[n.kind].label)}${id === p.start ? ' · start' : ''}</span></div>
      <strong>${esc(n.title)}</strong>${n.hint ? `<p class="small">${esc(n.hint)}</p>` : ''}
      ${n.list ? `<ul class="small">${n.list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${n.say ? `<blockquote class="disc-say small">${esc(n.say)}</blockquote>` : ''}
      ${(n.opts || []).map(([l, to, color]) => `<span class="small"><span class="disc-swatch disc-tone-${toneOf(color)}" aria-hidden="true"></span> ${esc(l)}${toneOf(color) !== 'gray' ? ` <span class="muted">(${TONES[color].toLowerCase()})</span>` : ''} → <strong>${esc(p.nodes[to]?.code || '?')}</strong></span>`).join('')}
      ${n.kind === 'gate' ? `${(n.gate || []).map(([t, b]) => `<span class="small">☐ ${esc(t)} <span class="muted">(else back to ${esc(p.nodes[b]?.code || '?')})</span></span>`).join('')}<span class="small">All confirmed → <strong>${esc(p.nodes[n.to]?.code || '?')}</strong></span>` : ''}
      ${n.kind === 'action' ? (n.checks || []).map(([t, rq]) => `<span class="small">☐ ${esc(t)}${rq ? ' <strong class="warn-text">required</strong>' : ''}</span>`).join('') : ''}
      ${n.kind === 'end' ? `<span class="small">${esc(CATEGORIES[n.category] || '')}${n.revisit ? ` · revisit after ${n.revisit} days` : ''}</span>` : ''}
    </article>`).join('')}</section>`).join('')}</div>`;
}

// ---------- A run ----------
const getRun = () => runs().find((r) => r.id === ui.runId);

function runView(p) {
  const r = getRun();
  if (!r) return '<div class="card empty"><strong>This discovery no longer exists</strong><a href="#/discovery">Back to Discovery</a></div>';
  const n = p.nodes[r.at];
  if (!n) return `<a class="small" href="#/discovery?path=${encodeURIComponent(p.id)}">← ${esc(p.name)}</a><div class="card empty"><strong>This run is at a step that was removed from the path</strong><button type="button" class="btn" data-act="back">← Back a step</button></div>`;
  const codeOf = (id) => p.nodes[id]?.code || '?';
  const note = (r.notes || {})[r.at] || '';
  const ended = !!r.outcome && n.kind === 'end';
  const checks = (r.checks || {})[r.at] || [];
  let opts = '';
  if (n.kind === 'gate') {
    const all = (n.gate || []).every((_, i) => checks[i]);
    opts = `<div class="disc-checks">${(n.gate || []).map(([text, back], i) => `<div class="disc-check ${checks[i] ? 'on' : ''}">
      <label><input type="checkbox" data-check="${i}" ${checks[i] ? 'checked' : ''}> ${esc(text)}</label>
      ${checks[i] ? '' : `<button type="button" class="link-btn small" data-go="${esc(back)}" data-a="Back to cover a gap">Back to ${esc(codeOf(back))} →</button>`}</div>`).join('')}</div>
      ${all ? `<button type="button" class="disc-opt" data-go="${esc(n.to)}" data-a="All confirmed"><span>All confirmed</span><span class="disc-to disc-k-${p.nodes[n.to]?.kind}">→ ${esc(codeOf(n.to))}</span></button>` : ''}`;
  } else if (n.kind === 'action') {
    const reqOpen = (n.checks || []).some(([, rq], i) => rq && !checks[i]);
    opts = `<div class="disc-checks">${(n.checks || []).map(([text, rq], i) => `<label class="disc-check ${checks[i] ? 'on' : ''} ${rq && !checks[i] ? 'need' : ''}"><input type="checkbox" data-check="${i}" ${checks[i] ? 'checked' : ''}> ${esc(text)}${rq ? ' <span class="small warn-text">Required</span>' : ''}</label>`).join('')}</div>
      ${r.done ? `<p class="ok-text">${esc(n.doneLabel || 'Done')}.</p>` : reqOpen ? `<div class="notice warn">Required items are still open${p.rules?.text ? ` (${esc(p.rules.text.split('·')[0].trim())})` : ''}. To do reminds you while they are.</div>`
        : `<button type="button" class="btn btn-primary" data-act="done">Mark as ${esc((n.doneLabel || 'done').toLowerCase())}</button>`}`;
  } else if (n.kind === 'end') {
    opts = `<div class="notice">${ended ? `Saved as <strong>${esc(n.label || CATEGORIES[n.category])}</strong>${r.revisitOn ? `. A reminder to revisit appears in To do on ${esc(fmtDate(r.revisitOn))}.` : '. No revisit period is set for this ending (admins set it in Edit path).'}` : `Saving ends this discovery as <strong>${esc(n.label || CATEGORIES[n.category])}</strong>${n.revisit ? `, with a reminder to revisit in ${n.revisit} days` : ''}.`}</div>
      ${ended ? '' : '<button type="button" class="btn btn-primary" data-act="end">Save this ending</button>'}`;
  } else {
    opts = (n.opts || []).map(([label, to, color]) => `<button type="button" class="disc-opt disc-tone-${toneOf(color)}" data-go="${esc(to)}" data-a="${esc(label.split(':')[0].replace(/\s*\(.*$/, '').slice(0, 40))}"><span>${esc(label)}</span><span class="disc-to disc-k-${p.nodes[to]?.kind}">→ ${esc(codeOf(to))}</span></button>`).join('');
  }
  const lang = languageCheck(p, note);
  return `
    <a class="small" href="#/discovery?path=${encodeURIComponent(p.id)}">← ${esc(p.name)} discovery</a>
    <div class="disc-runhead"><h2 class="card-title">${esc(p.name)} · ${esc(r.account)}${r.contact ? ` · ${esc(r.contact)}` : ''}${r.test ? ' <span class="badge">Test run</span>' : ''}</h2>
      <span class="small muted">${esc(r.owner || '')} · started ${esc(fmtDate(r.startedAt?.slice(0, 10)))}${r.pathVersion && r.pathVersion !== p.version ? ` · started on version ${r.pathVersion} of this path (now ${p.version})` : ''}</span></div>
    ${p.rules?.text ? `<p class="small"><strong>Rules that never bend:</strong> ${esc(p.rules.text)}</p>` : ''}
    <nav class="disc-path card" aria-label="Path so far"><span class="small muted">Path</span><span class="disc-crumb">START</span>
      ${(r.path || []).map((x) => `<span aria-hidden="true">→</span><span class="disc-crumb"><span class="mono">${esc(codeOf(x.id))}</span> ${esc(x.a)}</span>`).join('')}
      <span aria-hidden="true">→</span><span class="disc-crumb is-cur mono">${esc(n.code)}</span></nav>
    <div class="disc-run">
      <section class="stack-12">
        ${n.banner ? `<div class="disc-banner">${esc(n.banner)}</div>` : ''}
        <article class="card disc-step disc-k-${n.kind}">
          <div class="disc-step-top"><span class="disc-code">${esc(n.code)}</span><span class="small muted">${esc(p.lanes[n.lane ?? 0] || '')}</span></div>
          <h2 class="disc-q">${esc(n.title)}</h2>
          ${n.hint ? `<p>${esc(n.hint)}</p>` : ''}
          ${n.list ? `<ul>${n.list.map((li) => `<li>${esc(li)}</li>`).join('')}</ul>` : ''}
          ${n.say ? `<blockquote class="disc-say">${esc(n.say)}</blockquote>` : ''}
          ${n.why ? `<p class="small"><strong>Why:</strong> ${esc(n.why)}</p>` : ''}
          <div class="disc-opts">${opts}</div>
        </article>
        <div class="toolbar">
          <button type="button" class="btn" data-act="back" ${(r.path || []).length && !ended && !r.done ? '' : 'disabled'}>← Back a step</button>
          ${ended || r.done ? '<button type="button" class="btn" data-act="reopen">Reopen</button>' : ''}
          <a class="btn" href="#/discprint?run=${encodeURIComponent(r.id)}">${icon('file', 'icon-sm')}PDF summary</a>
          <button type="button" class="link-btn small" data-act="delete-run">Delete this discovery</button>
        </div>
        <div class="card stack-12">
          <label class="field-label" for="disc-note">Call notes for ${esc(n.code)}</label>
          <textarea class="textarea" id="disc-note" rows="3" placeholder="What they said; questions and objections to log afterwards">${esc(note)}</textarea>
          <p class="small" data-lang>${langHTML(lang)}</p>
        </div>
      </section>
      <aside class="card disc-lib" aria-label="From your library"><h3 class="card-title">From your library</h3>
        <p class="small muted">Questions and objections close to this step, by meaning.</p><div data-lib><p class="small muted">Looking…</p></div></aside>
    </div>`;
}

const langHTML = (hits) => (hits.length ? hits.map((h) => `<span class="warn-text">Language check: “${esc(h.avoid)}” is in your notes. Say <strong>${esc(h.prefer)}</strong> instead. (A prospect’s own words in quotes are fine.)</span>`).join('<br>') : '<span class="muted">Saved as you type.</span>');

let libSeq = 0;
async function paintLibrary() {
  const r = getRun();
  const p = r && getPath(r.pathId);
  const el = root?.querySelector('[data-lib]');
  const n = p?.nodes[r.at];
  if (!n || !el) return;
  const seq = ++libSeq;
  const text = [n.title, n.hint, n.say, ...(n.list || [])].filter(Boolean).join(' ');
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

// ---------- Edit path (admins) ----------
function settingsView(p) {
  ui.edit ||= structuredClone(p);
  const e = ui.edit;
  if (!ui.editNode || !e.nodes[ui.editNode]) ui.editNode = e.start in e.nodes ? e.start : Object.keys(e.nodes)[0];
  const v = validate(e);
  const n = e.nodes[ui.editNode];
  const stepOpts = (cur) => Object.entries(e.nodes).map(([id, x]) => `<option value="${esc(id)}" ${id === cur ? 'selected' : ''}>${esc(x.code)} · ${esc(x.title.slice(0, 50))}</option>`).join('');
  const dirty = JSON.stringify(e) !== JSON.stringify(p);
  return `
    <div class="disc-builder" data-editor>
      <section class="card stack-12">
        <div class="section-head"><h2 class="card-title">Path</h2>${dirty ? '<span class="warn-text small">Unsaved changes</span>' : '<span class="small muted">Saved</span>'}</div>
        <div class="form-grid">
          <div class="field"><label class="field-label" for="pe-name">Name</label><input class="input" id="pe-name" data-pf="name" value="${esc(e.name)}"></div>
          <div class="field"><label class="field-label" for="pe-status">Status</label><select class="select" id="pe-status" data-pf="status">${['draft', 'published', 'archived'].map((s) => `<option value="${s}" ${e.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select></div>
          <div class="field"><label class="field-label" for="pe-product">Product</label><input class="input" id="pe-product" data-pf="product" value="${esc(e.product || '')}"></div>
          <div class="field"><label class="field-label" for="pe-aud">Who it’s for</label><input class="input" id="pe-aud" data-pf="audience" value="${esc(e.audience || '')}"></div>
        </div>
        <div class="field"><label class="field-label" for="pe-desc">Description</label><textarea class="textarea" id="pe-desc" rows="2" data-pf="description">${esc(e.description || '')}</textarea></div>
        <div class="field"><label class="field-label" for="pe-tags">Tags, comma-separated</label><input class="input" id="pe-tags" data-pf="tags" value="${esc((e.tags || []).join(', '))}"></div>
        <div class="field"><label class="field-label" for="pe-lanes">Lanes (columns), one per line</label><textarea class="textarea" id="pe-lanes" rows="3" data-pf="lanes">${esc(e.lanes.join('\n'))}</textarea></div>
        <div class="field"><label class="field-label" for="pe-rules">Rules that never bend (shown on every run)</label><input class="input" id="pe-rules" data-pf="rulesText" value="${esc(e.rules?.text || '')}"></div>
        <div class="field"><label class="field-label" for="pe-lang">Language rules, one per line: avoid → say instead</label><textarea class="textarea" id="pe-lang" rows="2" data-pf="language" placeholder="predict → anticipate">${esc((e.rules?.language || []).map(([a, b]) => `${a} → ${b}`).join('\n'))}</textarea></div>
        <div class="field"><label class="field-label" for="pe-start">Start step</label><select class="select" id="pe-start" data-pf="start">${stepOpts(e.start)}</select></div>
      </section>

      <section class="card stack-12">
        <div class="section-head"><h2 class="card-title">Steps</h2>
          <span class="toolbar"><label class="visually-hidden" for="pe-addkind">Type of step to add</label><select class="select select-inline" id="pe-addkind">${Object.entries(KINDS).map(([k, x]) => `<option value="${k}">${x.label}</option>`).join('')}</select><button type="button" class="btn btn-sm" data-act="add-step">${icon('plus', 'icon-sm')}Add step</button></span></div>
        <label class="field-label" for="pe-node">Step to edit</label>
        <select class="select" id="pe-node" data-edit-node>${e.lanes.map((lane, li) => `<optgroup label="${esc(lane)}">${Object.entries(e.nodes).filter(([, x]) => (x.lane ?? 0) === li).map(([id, x]) => `<option value="${esc(id)}" ${id === ui.editNode ? 'selected' : ''}>${esc(x.code)} · ${esc(x.title.slice(0, 60))}</option>`).join('')}</optgroup>`).join('')}</select>
        <div class="stack-12 disc-stepedit">
          <div class="form-grid">
            <div class="field"><label class="field-label" for="se-code">Code</label><input class="input" id="se-code" data-sf="code" value="${esc(n.code)}"></div>
            <div class="field"><label class="field-label" for="se-kind">Type</label><select class="select" id="se-kind" data-sf="kind">${Object.entries(KINDS).map(([k, x]) => `<option value="${k}" ${n.kind === k ? 'selected' : ''}>${x.label}</option>`).join('')}</select></div>
            <div class="field"><label class="field-label" for="se-lane">Lane</label><select class="select" id="se-lane" data-sf="lane">${e.lanes.map((l, i) => `<option value="${i}" ${(n.lane ?? 0) === i ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
          </div>
          <span class="field-hint">${esc(KINDS[n.kind].hint)}</span>
          <div class="field"><label class="field-label" for="se-title">Question or heading</label><textarea class="textarea" id="se-title" rows="2" data-sf="title">${esc(n.title)}</textarea></div>
          <div class="field"><label class="field-label" for="se-hint">Guidance</label><textarea class="textarea" id="se-hint" rows="2" data-sf="hint">${esc(n.hint || '')}</textarea></div>
          <div class="field"><label class="field-label" for="se-banner">Banner above the step (optional)</label><input class="input" id="se-banner" data-sf="banner" value="${esc(n.banner || '')}"></div>
          ${n.kind === 'say' ? `<div class="field"><label class="field-label" for="se-say">What to say</label><textarea class="textarea" id="se-say" rows="3" data-sf="say">${esc(n.say || '')}</textarea></div>` : ''}
          ${n.kind === 'q' || n.kind === 'say' ? `<div class="field"><label class="field-label" for="se-list">Points to cover, one per line (optional)</label><textarea class="textarea" id="se-list" rows="3" data-sf="list">${esc((n.list || []).join('\n'))}</textarea></div>
            <div class="field"><label class="field-label" for="se-why">Why (optional)</label><input class="input" id="se-why" data-sf="why" value="${esc(n.why || '')}"></div>
            <span class="field-label">${n.kind === 'say' ? 'Next' : 'Answers'}</span>
            ${(n.opts || []).map(([l, to, color], i) => `<div class="disc-ansedit">
              <span class="disc-swatch disc-tone-${toneOf(color)}" aria-hidden="true"></span>
              <input class="input" data-opt-l="${i}" value="${esc(l)}" aria-label="Answer ${i + 1}">
              <button type="button" class="icon-btn" data-del-opt="${i}" aria-label="Remove answer ${i + 1}">${icon('x', 'icon-sm')}</button>
              <label class="disc-ans-to"><span class="small muted">Leads to</span><select class="select" data-opt-to="${i}" aria-label="Answer ${i + 1} leads to">${stepOpts(to)}</select></label>
              <label class="disc-ans-c"><span class="small muted">Color</span><select class="select" data-opt-c="${i}" aria-label="Answer ${i + 1} button color">${Object.entries(TONES).map(([k, lab]) => `<option value="${k}" ${toneOf(color) === k ? 'selected' : ''}>${lab}</option>`).join('')}</select></label>
            </div>`).join('')}
            <button type="button" class="link-btn small" data-act="add-opt">+ Add ${n.kind === 'say' ? 'a next step' : 'an answer'}</button>` : ''}
          ${n.kind === 'gate' ? `<span class="field-label">Checklist (each item: what to go back to if it isn’t confirmed)</span>
            ${(n.gate || []).map(([t, b], i) => `<div class="disc-optedit"><input class="input" data-gate-t="${i}" value="${esc(t)}" aria-label="Item ${i + 1}"><span class="small muted">else</span><select class="select select-inline" data-gate-b="${i}" aria-label="Item ${i + 1} goes back to">${stepOpts(b)}</select><button type="button" class="icon-btn" data-del-gate="${i}" aria-label="Remove item ${i + 1}">${icon('x', 'icon-sm')}</button></div>`).join('')}
            <button type="button" class="link-btn small" data-act="add-gate">+ Add an item</button>
            <div class="field"><label class="field-label" for="se-to">All confirmed leads to</label><select class="select" id="se-to" data-sf="to">${stepOpts(n.to)}</select></div>` : ''}
          ${n.kind === 'action' ? `<span class="field-label">Checklist</span>
            ${(n.checks || []).map(([t, rq], i) => `<div class="disc-optedit"><input class="input" data-chk-t="${i}" value="${esc(t)}" aria-label="Item ${i + 1}"><label class="small"><input type="checkbox" data-chk-r="${i}" ${rq ? 'checked' : ''}> Required</label><button type="button" class="icon-btn" data-del-chk="${i}" aria-label="Remove item ${i + 1}">${icon('x', 'icon-sm')}</button></div>`).join('')}
            <button type="button" class="link-btn small" data-act="add-chk">+ Add an item</button>
            <div class="field"><label class="field-label" for="se-done">When finished, it’s recorded as</label><input class="input" id="se-done" data-sf="doneLabel" value="${esc(n.doneLabel || '')}" placeholder="e.g. Demo booked"></div>` : ''}
          ${n.kind === 'end' ? `<div class="form-grid">
            <div class="field"><label class="field-label" for="se-cat">Outcome</label><select class="select" id="se-cat" data-sf="category">${Object.entries(CATEGORIES).map(([k, l]) => `<option value="${k}" ${n.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field"><label class="field-label" for="se-label">Short label</label><input class="input" id="se-label" data-sf="label" value="${esc(n.label || '')}"></div>
            <div class="field"><label class="field-label" for="se-rv">Revisit after (days)</label><input class="input" type="number" min="1" max="730" id="se-rv" data-sf="revisit" value="${n.revisit ?? ''}" placeholder="no reminder"></div></div>` : ''}
          <div class="toolbar"><button type="button" class="link-btn small" data-act="del-step" ${ui.editNode === e.start ? 'disabled' : ''}>Delete this step</button></div>
        </div>
      </section>

      <section class="card stack-12 disc-validate">
        <h2 class="card-title">Check before saving</h2>
        ${v.errs.length ? `<ul class="warn-text small">${v.errs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="ok-text small">✓ No problems found.</p>'}
        ${v.warns.length ? `<p class="small"><strong>Worth a look</strong> (won’t stop you saving):</p><ul class="small muted">${v.warns.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${e.status === 'published' && v.errs.length ? '<p class="small warn-text">Fix the problems above to publish; you can still save it as a draft.</p>' : ''}
        <div class="toolbar">
          <button type="button" class="btn btn-primary" data-act="save-path" ${dirty && !(e.status === 'published' && v.errs.length) ? '' : 'disabled'}>Save${e.status === 'published' ? ' and publish' : ''} (version ${(p.version || 1) + 1})</button>
          ${dirty ? '<button type="button" class="btn" data-act="discard">Discard changes</button>' : ''}
          <button type="button" class="btn" data-act="dup-path">Duplicate path</button>
          <button type="button" class="btn" data-act="export-path">Export JSON</button>
        </div>
        <p class="field-hint">Runs in progress keep their route; the version number shows which one they started on.</p>
      </section>
    </div>`;
}

// Read every builder field into ui.edit (called on each change).
function readBuilder() {
  const e = ui.edit; if (!e) return;
  const $ = (s) => root.querySelector(s);
  const val = (k) => $(`[data-pf="${k}"]`)?.value ?? '';
  e.name = val('name').trim() || e.name; e.status = val('status') || e.status;
  e.product = val('product').trim(); e.audience = val('audience').trim(); e.description = val('description').trim();
  e.tags = val('tags').split(',').map((s) => s.trim()).filter(Boolean);
  const lanes = val('lanes').split('\n').map((s) => s.trim()).filter(Boolean);
  if (lanes.length) { e.lanes = lanes; for (const n of Object.values(e.nodes)) if ((n.lane ?? 0) >= lanes.length) n.lane = lanes.length - 1; }
  e.rules = { text: val('rulesText').trim(), language: val('language').split('\n').map((l) => l.split(/→|->/).map((s) => s.trim())).filter((x) => x[0] && x[1]) };
  if (val('start')) e.start = val('start');
  const n = e.nodes[ui.editNode]; if (!n) return;
  root.querySelectorAll('[data-sf]').forEach((el) => {
    const k = el.dataset.sf; let v = el.value;
    if (k === 'lane') v = Number(v);
    else if (k === 'revisit') v = v ? Math.max(1, Math.round(Number(v))) : null;
    else if (k === 'list') v = v.split('\n').map((s) => s.trim()).filter(Boolean);
    else if (typeof v === 'string' && k !== 'kind') v = v.trim();
    if (k === 'kind' && v !== n.kind) changeKind(n, v);
    else if ((k === 'banner' || k === 'why' || k === 'say' || k === 'hint') && !v) delete n[k];
    else if (k === 'list' && !v.length) delete n.list;
    else n[k] = v;
  });
  root.querySelectorAll('[data-opt-l]').forEach((el) => { n.opts[Number(el.dataset.optL)][0] = el.value; });
  root.querySelectorAll('[data-opt-to]').forEach((el) => { n.opts[Number(el.dataset.optTo)][1] = el.value; });
  root.querySelectorAll('[data-opt-c]').forEach((el) => {
    const o = n.opts[Number(el.dataset.optC)];
    if (el.value === 'gray') o.length = 2; else o[2] = el.value;
  });
  root.querySelectorAll('[data-gate-t]').forEach((el) => { n.gate[Number(el.dataset.gateT)][0] = el.value; });
  root.querySelectorAll('[data-gate-b]').forEach((el) => { n.gate[Number(el.dataset.gateB)][1] = el.value; });
  root.querySelectorAll('[data-chk-t]').forEach((el) => { n.checks[Number(el.dataset.chkT)][0] = el.value; });
  root.querySelectorAll('[data-chk-r]').forEach((el) => { n.checks[Number(el.dataset.chkR)][1] = el.checked; });
}
function changeKind(n, kind) {
  const first = Object.keys(ui.edit.nodes)[0];
  n.kind = kind;
  if ((kind === 'q' || kind === 'say') && !n.opts) n.opts = [['Next', first]];
  if (kind === 'gate') { n.gate ||= [['Confirmed', first]]; n.to ||= first; }
  if (kind === 'action') { n.checks ||= [['Done', true]]; n.doneLabel ||= 'Done'; }
  if (kind === 'end') { n.category ||= 'notyet'; n.label ||= 'Not yet'; }
  if (kind !== 'q' && kind !== 'say') delete n.opts;
  if (kind !== 'gate') { delete n.gate; delete n.to; }
  if (kind !== 'action') { delete n.checks; delete n.doneLabel; }
  if (kind !== 'end') { delete n.category; delete n.revisit; }
}
const rerender = () => update(true);

// ---------- Actions ----------
function patchRun(fn) {
  const id = ui.runId;
  return saveDiscovery((x) => { const r = x.runs.find((y) => y.id === id); if (r) { fn(r); r.updatedAt = new Date().toISOString(); r.updatedBy = userLabel(); } });
}

/** Start a run. With no path given, asks which one. */
export function startDiscovery(prefill = {}) {
  const ps = Object.values(paths()).filter((p) => p.status === 'published' || (isAdmin() && p.status === 'draft'));
  if (!ps.length) { toastError('No discovery path is published yet.'); return; }
  const accounts = hubAccounts();
  openDialog({
    title: 'Start a discovery',
    body: `<div class="stack-12">
      <div class="field"><label class="field-label" for="sd-path">Path</label><select class="select" id="sd-path">${ps.map((p) => `<option value="${esc(p.id)}" ${p.id === (prefill.pathId || ui.pathId) ? 'selected' : ''}>${esc(p.name)}${p.status === 'draft' ? ' (draft: test run)' : ''}</option>`).join('')}</select></div>
      <div class="field"><label class="field-label" for="sd-acct">Account</label><input class="input" id="sd-acct" list="sd-accts" value="${esc(prefill.account || '')}"><datalist id="sd-accts">${accounts.map((a) => `<option value="${esc(a)}">`).join('')}</datalist></div>
      <div class="field"><label class="field-label" for="sd-contact">Contact</label><input class="input" id="sd-contact" value="${esc(prefill.contact || '')}"></div>
      <div class="field"><label class="field-label" for="sd-owner">Who’s running it</label><input class="input" id="sd-owner" value="${esc(prefill.owner || '')}"></div>
    </div>`,
    foot: '<div class="right"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok>Start</button></div>',
    onMount: (d) => {
      d.querySelector('#sd-acct').focus();
      d.querySelector('[data-ok]').addEventListener('click', async () => {
        const account = d.querySelector('#sd-acct').value.trim();
        const p = getPath(d.querySelector('#sd-path').value);
        if (!account) { toastError('Which account?'); return; }
        const now = new Date().toISOString();
        const run = { id: uid('disc'), pathId: p.id, pathVersion: p.version || 1, account, contact: d.querySelector('#sd-contact').value.trim(), owner: d.querySelector('#sd-owner').value.trim(),
          at: p.start, path: [], checks: {}, notes: {}, startedAt: now, updatedAt: now, by: userLabel(), ...(p.status === 'draft' ? { test: true } : {}) };
        if (await saveDiscovery((x) => x.runs.push(run))) { d.close(); location.hash = `#/discovery?run=${encodeURIComponent(run.id)}`; }
      });
    },
  });
}

function newPath() {
  openDialog({
    title: 'New discovery path',
    body: `<div class="stack-12"><div class="field"><label class="field-label" for="np-name">Name</label><input class="input" id="np-name" placeholder="e.g. Contractor Management"></div>
      <div class="field"><label class="field-label" for="np-from">Start from</label><select class="select" id="np-from"><option value="">A blank path (one question, two endings)</option>${Object.values(paths()).map((p) => `<option value="${esc(p.id)}">A copy of ${esc(p.name)}</option>`).join('')}</select></div>
      <p class="field-hint">New paths start as drafts. Admins can test-run a draft; it’s offered to everyone once published.</p></div>`,
    foot: '<div class="right"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok>Create</button></div>',
    onMount: (d) => {
      d.querySelector('#np-name').focus();
      d.querySelector('[data-ok]').addEventListener('click', async () => {
        const name = d.querySelector('#np-name').value.trim();
        if (!name) { toastError('Give the path a name.'); return; }
        const from = d.querySelector('#np-from').value;
        const p = from ? { ...structuredClone(getPath(from)), name, status: 'draft', version: 1 } : BLANK(name);
        p.id = uid('path'); p.createdBy = userLabel(); p.createdAt = new Date().toISOString();
        if (await saveDiscovery((x) => { x.paths[p.id] = p; })) { d.close(); location.hash = `#/discovery?path=${encodeURIComponent(p.id)}&view=settings`; }
      });
    },
  });
}

async function onClick(e) {
  const t = e.target;
  const v = t.closest('[data-view]');
  if (v) { if (ui.view === 'settings' && ui.edit && JSON.stringify(ui.edit) !== JSON.stringify(getPath(ui.pathId)) && !await confirmDialog({ title: 'Leave without saving?', message: 'Your changes to this path will be lost.', confirmLabel: 'Leave' })) return; ui.view = v.dataset.view; ui.edit = null; setHash(); update(); return; }
  const st = t.closest('[data-start]');
  if (st) { startDiscovery({ account: st.dataset.start, pathId: ui.pathId }); return; }
  const nd = t.closest('[data-node]');
  if (nd) { ui.nodeSel = nd.dataset.node; update(); return; }
  const go = t.closest('[data-go]');
  if (go) { const to = go.dataset.go; await patchRun((r) => { r.path = [...(r.path || []), { id: r.at, a: go.dataset.a, to }]; r.at = to; }); return; }
  const ck = t.closest('[data-check]');
  if (ck && ui.view === 'run') { const i = Number(ck.dataset.check); await patchRun((r) => { r.checks ||= {}; const a = [...(r.checks[r.at] || [])]; a[i] = ck.checked; r.checks[r.at] = a; }); return; }

  // Builder edits (admins)
  if (ui.view === 'settings' && ui.edit) {
    const n = ui.edit.nodes[ui.editNode];
    const first = ui.edit.start;
    const del = (attr, arr) => { const b = t.closest(`[${attr}]`); if (b) { readBuilder(); n[arr].splice(Number(b.getAttribute(attr)), 1); rerender(); return true; } return false; };
    if (del('data-del-opt', 'opts') || del('data-del-gate', 'gate') || del('data-del-chk', 'checks')) return;
    const a = t.closest('[data-act]')?.dataset.act;
    if (a === 'add-opt') { readBuilder(); n.opts.push(['New answer', first]); rerender(); return; }
    if (a === 'add-gate') { readBuilder(); n.gate.push(['New item', first]); rerender(); return; }
    if (a === 'add-chk') { readBuilder(); n.checks.push(['New item', false]); rerender(); return; }
    if (a === 'add-step') {
      readBuilder();
      const kind = root.querySelector('#pe-addkind').value;
      const id = `S${Date.now().toString(36).slice(-5)}`;
      const node = { kind: 'q', lane: n?.lane ?? 0, code: id, title: 'New step', hint: '' };
      ui.edit.nodes[id] = node;
      changeKind(node, kind);
      ui.editNode = id; rerender(); toast('Step added. Point an answer at it so it can be reached.'); return;
    }
    if (a === 'del-step') {
      const used = Object.values(ui.edit.nodes).some((x) => (x.opts || []).some((o) => o[1] === ui.editNode) || x.to === ui.editNode || (x.gate || []).some((g) => g[1] === ui.editNode));
      if (!await confirmDialog({ title: `Delete ${n.code}?`, message: used ? 'Other steps lead here; they’ll show as problems until you point them elsewhere.' : 'This step is removed from the path.', confirmLabel: 'Delete step', danger: true })) return;
      delete ui.edit.nodes[ui.editNode]; ui.editNode = null; rerender(); return;
    }
    if (a === 'discard') { ui.edit = null; rerender(); return; }
    if (a === 'save-path') {
      readBuilder();
      const next = structuredClone(ui.edit);
      next.version = (getPath(ui.pathId).version || 1) + 1;
      next.editedAt = new Date().toISOString(); next.editedBy = userLabel();
      if (next.status === 'published' && validate(next).errs.length) { toastError('Fix the problems first, or save as a draft.'); return; }
      if (await saveDiscovery((x) => { x.paths[ui.pathId] = next; })) { ui.edit = null; rerender(); toast(`Saved · version ${next.version}`); }
      return;
    }
    if (a === 'dup-path') { newPath(); return; }
    if (a === 'export-path') {
      const blob = new Blob([JSON.stringify(getPath(ui.pathId), null, 2)], { type: 'application/json' });
      const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `discovery-path-${(getPath(ui.pathId).name || 'path').replace(/[^\w-]+/g, '-')}.json`; link.click();
      return;
    }
  }

  const act = t.closest('[data-act]')?.dataset.act;
  if (act === 'new') startDiscovery({ pathId: ui.pathId });
  else if (act === 'new-path' && isAdmin()) newPath();
  else if (act === 'back') await patchRun((r) => { const last = (r.path || []).pop(); if (last) r.at = last.id; });
  else if (act === 'done') { if (await patchRun((r) => { r.done = true; r.outcome = r.at; r.endedAt = todayISO(); })) toast('Recorded'); }
  else if (act === 'end') {
    const r = getRun(); const days = getPath(r.pathId)?.nodes[r.at]?.revisit;
    if (await patchRun((x) => { x.outcome = x.at; x.endedAt = todayISO(); if (days) x.revisitOn = addDaysISO(todayISO(), days); else delete x.revisitOn; })) toast('Ending saved');
  } else if (act === 'reopen') await patchRun((r) => { delete r.outcome; delete r.revisitOn; delete r.done; delete r.booked; })
  else if (act === 'delete-run') {
    const r = getRun();
    if (!r || !await confirmDialog({ title: `Delete the discovery for ${r.account}?`, message: 'Its route and notes are removed for everyone.', confirmLabel: 'Delete', danger: true })) return;
    const copy = structuredClone(r);
    if (await saveDiscovery((x) => { x.runs = x.runs.filter((y) => y.id !== r.id); })) {
      location.hash = `#/discovery?path=${encodeURIComponent(r.pathId)}`;
      toast('Discovery deleted', { action: { label: 'Undo', run: () => saveDiscovery((x) => x.runs.push(copy)) } });
    }
  }
}

function onChange(e) {
  const t = e.target;
  if (ui.view !== 'settings' || !ui.edit) return;
  if (t.matches('[data-edit-node]')) { readBuilder(); ui.editNode = t.value; rerender(); return; }
  if (t.closest('[data-editor]') && t.id !== 'pe-addkind') { readBuilder(); if (t.matches('select, input[type="checkbox"]') || t.dataset.pf === 'lanes') rerender(); }
}

function onInput(e) {
  const t = e.target;
  if (t.id === 'disc-search') { ui.q = t.value; const pos = t.selectionStart; update(); const s = root.querySelector('#disc-search'); s?.focus(); s?.setSelectionRange(pos, pos); return; }
  if (t.id === 'disc-note') {
    const r = getRun(); const p = r && getPath(r.pathId);
    const el = root.querySelector('[data-lang]');
    if (el && p) el.innerHTML = langHTML(languageCheck(p, t.value)).replace('Saved as you type.', 'Saved.');
    const at = r?.at;
    patchRun((x) => { x.notes = { ...(x.notes || {}), [at]: t.value }; });
    return;
  }
  if (ui.view === 'settings' && t.closest?.('[data-editor]')) readBuilder();
}
