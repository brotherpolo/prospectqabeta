// Light, dark or automatic (follows the device). Saved per browser; index.html applies it before first paint.
const KEY = 'qa-theme';
const OPTIONS = [['auto', 'Auto', 'i-monitor'], ['light', 'Light', 'i-sun'], ['dark', 'Dark', 'i-moon']];

export function getTheme() {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'auto'; } catch { return 'auto'; }
}

export function setTheme(t) {
  try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* private mode: applies for this visit only */ }
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  syncThemeSwitches();
}

export function themeSwitchHTML() {
  const cur = getTheme();
  return `<div class="theme-switch" role="group" aria-label="Theme">${OPTIONS.map(([v, label, ic]) =>
    `<button type="button" data-theme-set="${v}" aria-pressed="${cur === v}" title="${label}${v === 'auto' ? ': match this device' : ''}"><svg class="icon icon-sm" aria-hidden="true"><use href="#${ic}"/></svg><span>${label}</span></button>`).join('')}</div>`;
}

export function syncThemeSwitches() {
  const cur = getTheme();
  document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === cur)));
}

export function initThemeSwitch() {
  document.querySelectorAll('[data-theme-slot]').forEach((el) => { el.innerHTML = themeSwitchHTML(); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-set]');
    if (b) setTheme(b.dataset.themeSet);
  });
}
