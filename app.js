/* Daily Tracker — phone-first daily log that syncs to a private GitHub repository.
 *
 * Data lives in the private data repo:
 *   config.json            items, colours, dose buttons
 *   days/YYYY-MM.json      { "YYYY-MM-DD": { overall:{c,t}, dose:{k,t}, remedy:"…", <item>:{c,t}, extra:"…", _by, _at } }
 * Every change is queued locally first (works offline) and then written to the repo.
 */
'use strict';

const CFG = window.TRACKER_CONFIG || {};
const APP_VERSION = '1.1.0';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const META_KEYS = new Set(['_by', '_at']);

// ---------------------------------------------------------------- small helpers
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem('gt.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('gt.' + k, JSON.stringify(v)); } catch (e) { console.warn('localStorage full?', e); } },
  del(k) { localStorage.removeItem('gt.' + k); },
};
const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoOf(new Date());
const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return isoOf(d); };
const fmtLong = s => { const d = parseISO(s); return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const fmtShort = s => { const d = parseISO(s); return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };
const fmtTime = iso => { if (!iso) return ''; const d = new Date(iso); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
const fmtWhen = iso => { if (!iso) return ''; const d = new Date(iso); const t = isoOf(d); return (t === todayISO() ? 'today' : t === addDays(todayISO(), -1) ? 'yesterday' : fmtShort(t)) + ' at ' + fmtTime(iso); };
const monthPath = date => `days/${date.slice(0, 7)}.json`;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function debounce(fn, ms) { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.flush = (...a) => { clearTimeout(t); fn(...a); }; return f; }
function toast(msg, ms = 2200) { const t = el(`<div class="toast" role="status">${esc(msg)}</div>`); document.body.appendChild(t); setTimeout(() => t.remove(), ms); }
// Line icons (24x24), drawn in the current text colour.
const ICONS = {
  write: '<path d="M4 20h4.5L19.5 9 15 4.5 4 15.5V20z"/><path d="M13 6.5l4.5 4.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="1"/><path d="M3.5 9.5h17M8 3v4M16 3v4M7.5 13h2M11 13h2M14.5 13h2M7.5 16.5h2M11 16.5h2"/>',
  settings: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 3.5L2.5 20h19L12 3.5z"/><path d="M12 10v4.5M12 17.3v.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  offline: '<path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19h.01M3 3l18 18"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 3.5V8h4.5M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20.5V16h-4.5"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="1"/><path d="M15.5 8.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9.5a1 1 0 0 0 1 1h3.5"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15"/>',
  share: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8M8 11H5.5v9.5h13V11H16"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="1"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="1.5"/><path d="M11 18.5h2"/>',
  sheet: '<rect x="3.5" y="4" width="17" height="16" rx="1"/><path d="M3.5 9h17M3.5 14.5h17M9 4v16"/>',
  left: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  right: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  down: '<path d="M6 9.5l6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
};
const icon = n => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[n] || ''}</svg>`;

function b64encodeUtf8(str) { const bytes = new TextEncoder().encode(str); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); }
function b64decodeUtf8(b64) { const bin = atob(String(b64).replace(/\s/g, '')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); }
const b64ToBytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

// ---------------------------------------------------------------- password vault
// config.js holds { vault: {salt, iv, ct, iter} } made by setup.html. The password decrypts it into the repo + access key.
async function unlockVault(password, vault) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64ToBytes(vault.salt), iterations: vault.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(vault.iv) }, key, b64ToBytes(vault.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}

// ---------------------------------------------------------------- tiny IndexedDB cache (files can grow past localStorage limits)
const Cache = {
  db: null,
  async open() {
    if (this.db || this.failed || !window.indexedDB) return this.db;
    this.db = await new Promise((res) => {
      try {
        const r = indexedDB.open('daily-tracker', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    if (!this.db) this.failed = true;
    return this.db;
  },
  async get(k) { const db = await this.open(); if (!db) return LS.get('cache.' + k); return new Promise(res => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result ?? null); r.onerror = () => res(null); }); },
  async set(k, v) { const db = await this.open(); if (!db) return LS.set('cache.' + k, v); return new Promise(res => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => res(); }); },
  async clear() { const db = await this.open(); if (!db) return; return new Promise(res => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').clear(); tx.oncomplete = () => res(); tx.onerror = () => res(); }); },
};

// ---------------------------------------------------------------- storage back-ends
class HttpError extends Error { constructor(status, msg) { super(msg || ('HTTP ' + status)); this.status = status; } }

class GitHubStore {
  constructor({ owner, repo, branch = 'main', token }) { Object.assign(this, { owner, repo, branch, token }); }
  async api(method, path, body, accept) {
    let r;
    try {
      r = await fetch('https://api.github.com' + path, {
        method, cache: 'no-store',
        headers: { Authorization: 'Bearer ' + this.token, Accept: accept || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) { throw new HttpError(0, 'offline'); }
    if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch { } throw new HttpError(r.status, m); }
    return r;
  }
  enc(p) { return p.split('/').map(encodeURIComponent).join('/'); }
  async listFiles() {
    const j = await (await this.api('GET', `/repos/${this.owner}/${this.repo}/git/trees/${encodeURIComponent(this.branch)}?recursive=1`)).json();
    return j.tree.filter(t => t.type === 'blob').map(t => ({ path: t.path, sha: t.sha }));
  }
  async readBlob(sha) { return (await this.api('GET', `/repos/${this.owner}/${this.repo}/git/blobs/${sha}`, null, 'application/vnd.github.raw+json')).text(); }
  async readFile(path) {
    try { const j = await (await this.api('GET', `/repos/${this.owner}/${this.repo}/contents/${this.enc(path)}?ref=${encodeURIComponent(this.branch)}`)).json(); return { sha: j.sha, text: b64decodeUtf8(j.content) }; }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  async writeFile(path, text, sha, message) {
    const body = { message, content: b64encodeUtf8(text), branch: this.branch }; if (sha) body.sha = sha;
    const j = await (await this.api('PUT', `/repos/${this.owner}/${this.repo}/contents/${this.enc(path)}`, body)).json();
    return j.content.sha;
  }
}

// Test/demo back-end: reads the data folder over plain HTTP, keeps changes in this browser only.
class LocalStore {
  constructor({ base = '../data/' }) { this.base = base; this.over = LS.get('localfs', {}); }
  async hash(t) { const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
  async fetchText(p) { if (this.over[p] != null) return this.over[p]; if (window.__LOCAL_FILES) return window.__LOCAL_FILES[p] ?? null; const r = await fetch(this.base + p, { cache: 'no-store' }).catch(() => null); return r && r.ok ? r.text() : null; }
  async listFiles() {
    const paths = ['config.json']; let m = '2024-11';
    const end = todayISO().slice(0, 7);
    while (m <= end) { paths.push(`days/${m}.json`); const [y, mo] = m.split('-').map(Number); m = mo === 12 ? `${y + 1}-01` : `${y}-${pad(mo + 1)}`; }
    Object.keys(this.over).forEach(p => { if (!paths.includes(p)) paths.push(p); });
    const out = [];
    await Promise.all(paths.map(async p => { const t = await this.fetchText(p); if (t != null) out.push({ path: p, sha: await this.hash(t), _text: t }); }));
    this._last = Object.fromEntries(out.map(f => [f.sha, f._text]));
    return out.map(({ path, sha }) => ({ path, sha }));
  }
  async readBlob(sha) { return this._last[sha]; }
  async readFile(p) { const t = await this.fetchText(p); return t == null ? null : { sha: await this.hash(t), text: t }; }
  async writeFile(p, text, sha) {
    const cur = await this.readFile(p);
    if (cur && sha && cur.sha !== sha) throw new HttpError(409, 'conflict');
    this.over[p] = text; LS.set('localfs', this.over); return this.hash(text);
  }
}

// ---------------------------------------------------------------- data layer
const Data = {
  store: null,
  files: {},          // path -> { sha, obj }
  pending: [],        // [{ id, path, date, patch, by, at }]
  inflight: new Set(),
  days: {},
  config: null,
  status: 'loading',  // loading | saved | saving | pending | offline | error
  error: '',
  lastSync: null,
  listeners: new Set(),
  flushing: false, again: false, retryTimer: null,

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit(what) { this.listeners.forEach(fn => { try { fn(what); } catch (e) { console.error(e); } }); },
  setStatus(s, err = '') { this.status = s; this.error = err; this.emit('status'); },

  async init(store) {
    this.store = store;
    this.pending = LS.get('pending', []);
    const cached = await Cache.get('files');
    if (cached) this.files = cached;
    this.lastSync = LS.get('lastSync');
    this.rebuild();
    if (this.pending.length) this.setStatus('pending');
  },

  rebuild() {
    const days = {};
    for (const [p, f] of Object.entries(this.files)) {
      if (p.startsWith('days/') && f.obj) for (const [d, v] of Object.entries(f.obj)) days[d] = clone(v);
    }
    for (const p of this.pending) applyPatch(days, p);
    this.days = days;
    this.config = normalizeConfig(this.files['config.json'] && this.files['config.json'].obj);
    this.emit('data');
  },

  async refresh() {
    if (!this.store) return;
    try {
      this.setStatus(this.pending.length ? 'saving' : 'loading');
      const list = await this.store.listFiles();
      const wanted = list.filter(f => f.path === 'config.json' || /^days\/\d{4}-\d{2}\.json$/.test(f.path));
      let changed = false;
      await Promise.all(wanted.map(async f => {
        const have = this.files[f.path];
        if (have && have.sha === f.sha) return;
        const text = await this.store.readBlob(f.sha);
        this.files[f.path] = { sha: f.sha, obj: JSON.parse(text) };
        changed = true;
      }));
      const paths = new Set(wanted.map(f => f.path));
      for (const p of Object.keys(this.files)) if (!paths.has(p)) { delete this.files[p]; changed = true; }
      if (changed) { await Cache.set('files', this.files); this.rebuild(); }
      this.lastSync = new Date().toISOString(); LS.set('lastSync', this.lastSync);
      if (this.pending.length) await this.flush(); else this.setStatus('saved');
    } catch (e) { this.handleError(e); }
  },

  handleError(e) {
    console.warn(e);
    this.authFailed = e.status === 401;
    if (e.status === 0 || !navigator.onLine) this.setStatus('offline');
    else if (e.status === 401 || e.status === 403) this.setStatus('error', 'The access key was refused (it may have expired). Ask whoever set up the app to renew it.');
    else if (e.status === 404) this.setStatus('error', 'The shared chart could not be found. Ask whoever set up the app to check it.');
    else this.setStatus('error', 'Could not reach the shared chart (' + (e.message || e.status) + ').');
    clearTimeout(this.retryTimer);
    if (this.pending.length) this.retryTimer = setTimeout(() => this.flush(), 30000);
  },

  // queue a change to one day; value null removes the key
  update(date, patch) {
    const by = LS.get('name', '') || 'someone';
    const last = this.pending[this.pending.length - 1];
    if (last && last.date === date && !this.inflight.has(last.id)) { Object.assign(last.patch, patch); last.at = new Date().toISOString(); last.by = by; }
    else this.pending.push({ id: uid(), path: monthPath(date), date, patch: { ...patch }, by, at: new Date().toISOString() });
    LS.set('pending', this.pending);
    const d = this.days; applyPatch(d, { date, patch, by, at: new Date().toISOString() });
    this.setStatus('pending');
    this.scheduleFlush();
  },

  scheduleFlush: debounce(function () { Data.flush(); }, 2000),

  async flush() {
    if (!this.store || !this.pending.length) { if (!this.pending.length && this.status !== 'error') this.setStatus('saved'); return; }
    if (this.flushing) { this.again = true; return; }
    this.flushing = true; this.setStatus('saving');
    try {
      const batch = this.pending.slice();
      batch.forEach(p => this.inflight.add(p.id));
      const byPath = {};
      batch.forEach(p => (byPath[p.path] = byPath[p.path] || []).push(p));
      let merged = false;
      for (const [path, items] of Object.entries(byPath)) {
        const dates = [...new Set(items.map(i => i.date))].map(fmtShort).join(', ');
        merged = (await this.writeWithRetry(path, obj => { items.forEach(p => applyPatch(obj, p)); }, `${items[items.length - 1].by}: ${dates}`)) || merged;
        const ids = new Set(items.map(i => i.id));
        this.pending = this.pending.filter(p => !ids.has(p.id));
        LS.set('pending', this.pending);
      }
      if (merged) this.rebuild(); // someone else saved in between: show their changes too
      this.lastSync = new Date().toISOString(); LS.set('lastSync', this.lastSync);
      this.setStatus(this.pending.length ? 'pending' : 'saved');
    } catch (e) { this.handleError(e); }
    finally {
      this.inflight.clear(); this.flushing = false;
      if (this.again) { this.again = false; this.flush(); }
    }
  },

  async writeWithRetry(path, mutate, message) {
    let fetched = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      let cur = this.files[path];
      if (!cur || attempt > 0) { const f = await this.store.readFile(path); cur = f ? { sha: f.sha, obj: JSON.parse(f.text) } : { sha: null, obj: {} }; fetched = !!f; }
      const obj = clone(cur.obj || {});
      mutate(obj);
      const text = path === 'config.json' ? JSON.stringify(obj, null, 2) + '\n' : serializeDays(obj);
      try {
        const sha = await this.store.writeFile(path, text, cur.sha, message);
        this.files[path] = { sha, obj };
        await Cache.set('files', this.files);
        if (path === 'config.json') this.rebuild();
        return fetched; // true when we merged onto a fresher copy that may hold someone else's changes
      } catch (e) {
        if (e.status === 409 || e.status === 422) { await new Promise(r => setTimeout(r, 400 + attempt * 600)); continue; }
        throw e;
      }
    }
    throw new HttpError(409, 'Someone else kept saving at the same moment. Will try again.');
  },

  async saveConfig(mutate) {
    this.setStatus('saving');
    try {
      await this.writeWithRetry('config.json', obj => { const c = normalizeConfig(obj); mutate(c); Object.keys(obj).forEach(k => delete obj[k]); Object.assign(obj, c); }, `${LS.get('name', '') || 'someone'}: settings`);
      this.setStatus(this.pending.length ? 'pending' : 'saved');
      return true;
    } catch (e) { this.handleError(e); return false; }
  },

  // ---- queries
  day(date) { return this.days[date] || null; },
  hasContent(day) { return !!day && Object.keys(day).some(k => !META_KEYS.has(k)); },
  prevLogged(date, maxBack = 60) { for (let i = 1; i <= maxBack; i++) { const d = addDays(date, -i); if (this.hasContent(this.days[d])) return d; } return null; },
  currentRemedy(date) {
    const dates = Object.keys(this.days).filter(d => d <= date && this.days[d].remedy).sort();
    const last = dates[dates.length - 1];
    return last ? { name: this.days[last].remedy, since: last } : null;
  },
  quickAnswers(key, date, n = 6) {
    const counts = new Map(); const prev = this.prevLogged(date);
    for (let i = 1; i <= 120; i++) {
      const d = this.days[addDays(date, -i)]; if (!d || !d[key]) continue;
      const t = (d[key].t || '').trim(); if (!t || t.length > 40) continue;
      const k = t.toLowerCase(); const c = counts.get(k) || { t, n: 0 }; c.n++; counts.set(k, c);
    }
    let out = [...counts.values()].filter(c => c.n >= 2).sort((a, b) => b.n - a.n).map(c => c.t);
    const y = prev && this.days[prev][key] && (this.days[prev][key].t || '').trim();
    if (y && y.length <= 60) out = [y, ...out.filter(t => t.toLowerCase() !== y.toLowerCase())];
    return out.slice(0, n);
  },
  recentRemedies(n = 8) { const seen = []; Object.keys(this.days).sort().reverse().forEach(d => { const r = this.days[d].remedy; if (r && !seen.includes(r)) seen.push(r); }); return seen.slice(0, n); },
};

function applyPatch(obj, p) {
  const day = obj[p.date] ? obj[p.date] : {};
  for (const [k, v] of Object.entries(p.patch)) { if (v == null || (typeof v === 'object' && !v.c && !v.k && !(v.t || '').trim()) || (typeof v === 'string' && !v.trim())) delete day[k]; else day[k] = clone(v); }
  if (p.by) day._by = p.by; if (p.at) day._at = p.at;
  if (Object.keys(day).some(k => !META_KEYS.has(k))) obj[p.date] = day; else delete obj[p.date];
}
function serializeDays(obj) { const keys = Object.keys(obj).sort(); return '{\n' + keys.map(k => JSON.stringify(k) + ': ' + JSON.stringify(obj[k])).join(',\n') + '\n}\n'; }
function normalizeConfig(c) {
  c = c ? clone(c) : {};
  c.person = c.person || '';
  c.people = Array.isArray(c.people) ? c.people : [];
  c.scale = c.scale && c.scale.length ? c.scale : [{ id: 'good', label: 'Good' }, { id: 'fair', label: 'Fair' }, { id: 'bad', label: 'Bad' }, { id: 'terrible', label: 'Terrible' }];
  c.doseKinds = c.doseKinds && c.doseKinds.length ? c.doseKinds : [{ id: 'none', label: 'No dose' }, { id: 'cyan', label: 'Dose' }, { id: 'magenta', label: 'Dose' }];
  c.fields = Array.isArray(c.fields) ? c.fields : [];
  c.fields.forEach(f => { f.type = f.type || 'scale'; f.section = f.section || 'main'; });
  return c;
}
const scaleLabel = v => { const s = (Data.config.scale || []).find(x => x.id === v); return s ? s.label : v; };

// ---------------------------------------------------------------- UI state
const UI = {
  view: 'day',
  date: todayISO(),
  histMonth: todayISO().slice(0, 7),
  histKey: 'overall',
  rareOpen: false,
};
const app = () => document.getElementById('app');

function applyTextSize() { const s = LS.get('textSize', 'normal'); document.documentElement.style.fontSize = { normal: '18px', large: '21px', xlarge: '24px' }[s] || '18px'; }

// ---------------------------------------------------------------- start-up
async function boot() {
  applyTextSize();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  const creds = LS.get('creds');
  if (!creds) return CFG.vault ? showLogin() : showNotSetUp();
  await startWith(creds);
}

async function startWith(creds) {
  const store = creds.mode === 'local' ? new LocalStore(creds) : new GitHubStore(creds);
  await Data.init(store);
  if (!LS.get('name')) { showNamePrompt(); } else render();
  Data.on(what => { if (what === 'status') renderStatus(); else if (what === 'data') renderIfSafe(); });
  await Data.refresh();
  // the family-names list may have arrived with the config: show it if nobody has started typing
  const nm = document.getElementById('nm');
  if (!LS.get('name') && Data.config.people.length && nm && !nm.value) showNamePrompt();
  window.addEventListener('online', () => Data.flush());
  setInterval(() => { if (document.visibilityState === 'visible' && !Data.flushing) Data.refresh(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') Data.scheduleFlush.flush();
    else Data.refresh();
  });
}

function showNotSetUp() {
  app().innerHTML = `<div class="center"><div class="login"><img class="logo" src="icons/icon.svg" alt=""><h1>Not set up yet</h1>
  <p>This app needs a <b>config.js</b> file with the family password. Open <a href="setup.html">setup.html</a> to create one.</p></div></div>`;
}

function showLogin() {
  app().innerHTML = `<div class="center"><form class="login" autocomplete="on">
    <img class="logo" src="icons/icon.svg" alt="">
    <h1>Daily Tracker</h1>
    <p>Type the family password to open the chart.</p>
    <input type="text" name="username" value="family" autocomplete="username" class="hidden" aria-hidden="true" tabindex="-1">
    <div class="pw"><input id="pw" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password" required>
    <button type="button" class="show" id="show">Show</button></div>
    <div class="err" id="err" role="alert"></div>
    <button class="btn primary" type="submit" id="go">Open</button>
  </form></div>`;
  const pw = document.getElementById('pw');
  document.getElementById('show').onclick = () => { pw.type = pw.type === 'password' ? 'text' : 'password'; document.getElementById('show').textContent = pw.type === 'password' ? 'Show' : 'Hide'; pw.focus(); };
  app().querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const go = document.getElementById('go'), err = document.getElementById('err');
    go.disabled = true; go.innerHTML = '<span class="spinner"></span> Opening…'; err.textContent = '';
    try {
      const creds = await unlockVault(pw.value.trim(), CFG.vault);
      LS.set('creds', creds);
      await startWith(creds);
    } catch (ex) {
      console.warn(ex);
      err.textContent = 'That password is not right. Please try again.';
      go.disabled = false; go.textContent = 'Open'; pw.select();
    }
  };
  setTimeout(() => pw.focus(), 50);
}

function showNamePrompt() {
  const people = (Data.config && Data.config.people) || [];
  app().innerHTML = `<div class="center"><form class="login">
    <h1>Who is using this phone?</h1>
    <p>Your name is saved with each day you fill in, so everyone can see who wrote what.</p>
    ${people.length ? `<div class="people">${people.map(p => `<button type="button" class="btn block" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div><p style="margin:8px 0">or type a name:</p>` : ''}
    <input id="nm" type="text" placeholder="e.g. Ima" autocomplete="given-name" aria-label="Your name">
    <div class="err"></div>
    <button class="btn primary" type="submit">Continue</button></form></div>`;
  app().querySelectorAll('[data-p]').forEach(b => b.onclick = () => { LS.set('name', b.dataset.p); render(); });
  app().querySelector('form').onsubmit = e => { e.preventDefault(); const v = document.getElementById('nm').value.trim(); if (!v) { app().querySelector('.err').textContent = 'Please type a name.'; return; } LS.set('name', v); render(); };
}

// ---------------------------------------------------------------- render
function render() {
  if (!LS.get('creds') || !LS.get('name')) return;
  const c = app();
  c.innerHTML = '';
  if (UI.view === 'day') renderDay(c);
  else if (UI.view === 'history') renderHistory(c);
  else renderSettings(c);
  c.appendChild(tabbar());
  renderStatus();
}
// Re-render when new data arrives, unless the person is typing.
function renderIfSafe() {
  const a = document.activeElement;
  if (document.querySelector('.sheet-bg')) return;
  if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT' || a.tagName === 'SELECT')) { UI.dirtyRender = true; return; }
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
document.addEventListener('focusout', () => setTimeout(() => { if (UI.dirtyRender && !document.querySelector('.sheet-bg')) { const a = document.activeElement; if (!a || !['TEXTAREA', 'INPUT', 'SELECT'].includes(a.tagName)) { UI.dirtyRender = false; renderIfSafe(); } } }, 300));

function tabbar() {
  const t = el(`<nav class="tabbar" aria-label="Main"><div class="inner">
    <button class="tab ${UI.view === 'day' ? 'on' : ''}" data-v="day">${icon('write')}Write</button>
    <button class="tab ${UI.view === 'history' ? 'on' : ''}" data-v="history">${icon('calendar')}Past days</button>
    <button class="tab ${UI.view === 'settings' ? 'on' : ''}" data-v="settings">${icon('settings')}Settings</button>
  </div></nav>`);
  t.querySelectorAll('.tab').forEach(b => b.onclick = () => { if (b.dataset.v === 'day' && UI.view === 'day') UI.date = todayISO(); UI.view = b.dataset.v; render(); window.scrollTo(0, 0); });
  return t;
}

function statusHTML() {
  const s = Data.status; const n = Data.pending.length;
  if (s === 'loading') return `<div class="status loading"><span class="spinner"></span> Getting the latest from the shared chart…</div>`;
  if (s === 'saving') return `<div class="status saving"><span class="spinner"></span> Saving to the shared chart…</div>`;
  if (s === 'pending') return `<div class="status pending">${icon('clock')} Saved on this phone, sending in a moment…</div>`;
  if (s === 'offline') return `<div class="status offline">${icon('offline')} No internet. ${n ? 'Your changes are kept on this phone and will be sent automatically.' : 'Showing the last saved copy.'}<button class="act" data-act="retry">Try again</button></div>`;
  if (s === 'error' && Data.authFailed && CFG.vault) return `<div class="status error">${icon('alert')} The app needs the family password again (the access key was renewed or has expired). ${n ? 'Your changes are safe on this phone.' : ''}<button class="act" data-act="relogin">Enter password</button></div>`;
  if (s === 'error') return `<div class="status error">${icon('alert')} ${esc(Data.error)} ${n ? 'Your changes are safe on this phone.' : ''}<button class="act" data-act="retry">Try again</button></div>`;
  return `<div class="status saved">${icon('check')} Everything is saved${Data.lastSync ? ' · updated ' + fmtTime(Data.lastSync) : ''}</div>`;
}
function renderStatus() {
  const box = document.getElementById('statusbox'); if (!box) return;
  box.innerHTML = statusHTML();
  const b = box.querySelector('[data-act=retry]'); if (b) b.onclick = () => { Data.flush(); Data.refresh(); };
  // keeps unsent changes ("pending") so they are sent after logging in again
  const r = box.querySelector('[data-act=relogin]'); if (r) r.onclick = () => { LS.del('creds'); location.reload(); };
}

// ---------------------------------------------------------------- DAY view
function renderDay(c) {
  const date = UI.date, today = todayISO();
  const day = Data.day(date) || {};
  const cfg = Data.config;
  const prev = Data.prevLogged(date);

  const top = el(`<header class="topbar"><div class="inner">
      <button class="navbtn" id="prev" aria-label="Previous day">${icon('left')}</button>
      <div class="datebtn pickwrap"><span class="d1">${esc(fmtLong(date))}</span><span class="d2">${date === today ? '<span class="today-tag">Today</span>' : parseISO(date).getFullYear()} · tap to change</span>
        <input type="date" id="dateinput" class="dateover" max="${today}" value="${date}" aria-label="Choose a date"></div>
      <button class="navbtn" id="next" aria-label="Next day" ${date >= today ? 'disabled' : ''}>${icon('right')}</button>
    </div></header>`);
  c.appendChild(top);
  top.querySelector('#prev').onclick = () => goDate(addDays(date, -1));
  top.querySelector('#next').onclick = () => goDate(addDays(date, 1));
  const di = top.querySelector('#dateinput');
  di.addEventListener('click', () => { try { di.showPicker(); } catch { } });
  di.onchange = () => { if (di.value) goDate(di.value > today ? today : di.value); };

  const w = el(`<div class="wrap"></div>`); c.appendChild(w);
  w.appendChild(el(`<div id="statusbox"></div>`));
  if (!Object.keys(Data.files).length && !Object.keys(Data.days).length) { w.appendChild(el(`<div class="big-loading"><span class="spinner"></span><div>Getting the chart for the first time…<br>This can take a few seconds.</div></div>`)); return; }
  if (date !== today) w.appendChild(el(`<div class="row" style="margin-top:8px"><button class="btn block" id="totoday">${icon('back')} Back to today</button></div>`)).querySelector('#totoday').onclick = () => goDate(today);

  // empty day -> offer to copy yesterday
  if (!Data.hasContent(day) && prev) {
    const sc = el(`<section class="card startcard"><h2>Nothing written for this day yet</h2>
      <p>Most items are the same as the day before. Copy them from <b>${esc(fmtLong(prev))}</b>, then change only what's different.</p>
      <button class="btn primary block" id="copyprev">${icon('copy')} Copy the items from ${esc(fmtShort(prev))}</button>
      <p class="hint">The overall rating, notes and medicine are not copied — fill those in for today.</p></section>`);
    sc.querySelector('#copyprev').onclick = () => copyFrom(prev, date);
    w.appendChild(sc);
  }

  // overall
  const ov = day.overall || {};
  const oc = el(`<section class="card"><h2>How was the day overall?</h2>
    <div class="ratings ${ov.c ? 'has-choice' : ''}" id="ovr">${cfg.scale.map(s => `<button class="rbtn ${ov.c === s.id ? 'on' : ''}" data-v="${s.id}" aria-pressed="${ov.c === s.id}"><span class="tick">${icon('check')}</span>${esc(s.label)}</button>`).join('')}</div>
    <label class="lbl" for="ovt">Notes about the day</label>
    <textarea id="ovt" placeholder="What happened? Mood, sleep, anything special…">${esc(ov.t || '')}</textarea>
    <p class="hint">Tip: tap the microphone key on the keyboard to speak instead of typing.</p></section>`);
  w.appendChild(oc);
  wireRating(oc.querySelector('#ovr'), v => { const cur = Data.day(date) || {}; const o = { ...(cur.overall || {}) }; o.c = o.c === v ? null : v; if (!o.c) delete o.c; Data.update(date, { overall: o }); return o.c; });
  wireText(oc.querySelector('#ovt'), t => { const cur = Data.day(date) || {}; const o = { ...(cur.overall || {}) }; o.t = t; Data.update(date, { overall: o }); });

  // medicine
  const dose = day.dose || {};
  const rem = Data.currentRemedy(date);
  const newToday = day.remedy;
  const mc = el(`<section class="card"><h2>Medicine</h2>
    ${newToday ? `<div class="remedy new"><div class="grow"><div class="rs">New remedy started today</div><div class="rn">${esc(newToday)}</div></div><button class="linkbtn" id="remedit">Change</button></div>`
      : rem ? `<div class="remedy"><div class="grow"><div class="rs">Current remedy · since ${esc(fmtShort(rem.since))} ${parseISO(rem.since).getFullYear()}</div><div class="rn">${esc(rem.name)}</div></div><button class="linkbtn" id="remedit">New remedy</button></div>`
        : `<div class="remedy"><div class="grow"><div class="rn">No remedy written yet</div></div><button class="linkbtn" id="remedit">Add remedy</button></div>`}
    <div class="doses ${dose.k ? 'has-choice' : ''}" id="dk">${cfg.doseKinds.map(k => `<button class="dbtn ${dose.k === k.id ? 'on' : ''}" data-v="${k.id}" style="background:${esc(k.color || '#ddd')}" aria-pressed="${dose.k === k.id}"><span class="tick">${icon('check')}</span>${esc(k.label)}</button>`).join('')}</div>
    <label class="lbl" for="dt">Doses — times and details</label>
    <textarea id="dt" style="min-height:70px" placeholder="e.g. 1 dose at 8 am">${esc(dose.t || '')}</textarea>
    <div class="chips" id="dchips"></div></section>`);
  w.appendChild(mc);
  mc.querySelector('#remedit').onclick = () => openRemedySheet(date);
  wireRating(mc.querySelector('#dk'), v => { const cur = Data.day(date) || {}; const o = { ...(cur.dose || {}) }; o.k = o.k === v ? null : v; if (!o.k) delete o.k; if (o.k === 'none' && !(o.t || '').trim()) { o.t = 'no dose'; mc.querySelector('#dt').value = 'no dose'; } Data.update(date, { dose: o }); return o.k; }, '.dbtn');
  const dt = mc.querySelector('#dt');
  wireText(dt, t => { const cur = Data.day(date) || {}; const o = { ...(cur.dose || {}) }; o.t = t; Data.update(date, { dose: o }); });
  const dchips = mc.querySelector('#dchips');
  Data.quickAnswers('dose', date, 5).forEach(t => { const b = el(`<button class="chip">${esc(t)}</button>`); b.onclick = () => { dt.value = t; dt.dispatchEvent(new Event('input')); dt.blur(); }; dchips.appendChild(b); });

  // items
  const fields = cfg.fields.filter(f => f.section !== 'hidden');
  const main = fields.filter(f => f.section !== 'rare'), rare = fields.filter(f => f.section === 'rare');
  const ic = el(`<section class="card"><h2>Items<span class="sub">Tap an item to change it.</span></h2><ul class="items" id="mainlist"></ul></section>`);
  w.appendChild(ic);
  main.forEach(f => ic.querySelector('#mainlist').appendChild(itemRow(f, date, day, prev)));
  if (rare.length) {
    const unchanged = rare.filter(f => !(day[f.id]) || (prev && JSON.stringify(stripMeta(day[f.id])) === JSON.stringify(stripMeta((Data.day(prev) || {})[f.id])))).length;
    const rc = el(`<section class="card"><details class="rare" ${UI.rareOpen ? 'open' : ''}><summary><span class="arrow">${icon('right')}</span><span>Rarely changes<span class="sub"> · ${rare.length} items${Data.hasContent(day) && unchanged === rare.length ? ', all the same as before' : ''}</span></span></summary><ul class="items" id="rarelist"></ul></details></section>`);
    rc.querySelector('details').ontoggle = e => { UI.rareOpen = e.target.open; };
    rare.forEach(f => rc.querySelector('#rarelist').appendChild(itemRow(f, date, day, prev)));
    w.appendChild(rc);
  }

  // other notes
  const xc = el(`<section class="card"><label class="lbl" for="xt" style="margin-top:0">Other notes (anything else)</label><textarea id="xt" style="min-height:70px">${esc(day.extra || '')}</textarea></section>`);
  w.appendChild(xc);
  wireText(xc.querySelector('#xt'), t => Data.update(date, { extra: t }));

  if (day._by && day._by !== 'spreadsheet') w.appendChild(el(`<p class="lastedit">Last changed by ${esc(day._by)}${day._at ? ' · ' + esc(fmtWhen(day._at)) : ''}</p>`));
  else if (day._by === 'spreadsheet') w.appendChild(el(`<p class="lastedit">Imported from the spreadsheet</p>`));
}
const stripMeta = v => v == null ? null : v;

function itemRow(f, date, day, prev) {
  const v = day[f.id];
  const pv = prev ? (Data.day(prev) || {})[f.id] : null;
  const changed = Data.hasContent(day) && prev && v && JSON.stringify(v) !== JSON.stringify(pv);
  const li = el(`<li><button class="item" aria-label="${esc(f.label)}">
    <span class="dot ${f.type === 'text' ? 'text' : ''}" ${v && v.c ? `data-v="${v.c}"` : ''} aria-hidden="true"></span>
    <span class="txt"><span class="name">${esc(f.label)}</span><span class="val ${v && (v.t || v.c) ? '' : 'empty'}">${v ? esc(v.t || (v.c ? scaleLabel(v.c) : '')) || '—' : 'not filled in'}</span></span>
    ${changed ? '<span class="chg">changed</span>' : ''}<span class="chev">${icon('right')}</span></button></li>`);
  li.querySelector('button').onclick = () => openItemSheet(f, date);
  return li;
}

function wireRating(box, onPick, sel = '.rbtn') {
  box.querySelectorAll(sel).forEach(b => b.onclick = () => {
    const now = onPick(b.dataset.v);
    box.querySelectorAll(sel).forEach(x => { const on = x.dataset.v === now; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    box.classList.toggle('has-choice', !!now);
  });
}
function wireText(ta, onChange) {
  const d = debounce(() => onChange(ta.value), 700);
  ta.addEventListener('input', d);
  ta.addEventListener('blur', () => d.flush());
}

function goDate(d) { UI.date = d; UI.view = 'day'; render(); window.scrollTo(0, 0); }

function copyFrom(src, date) {
  const s = Data.day(src) || {}; const patch = {};
  Data.config.fields.forEach(f => { if (s[f.id]) patch[f.id] = clone(s[f.id]); });
  Data.update(date, patch);
  toast('Copied. Now change anything that is different today.', 3000);
  render();
}

// ---------------------------------------------------------------- bottom sheets
function openSheet(inner, onClose) {
  const bg = el(`<div class="sheet-bg" role="dialog" aria-modal="true"><div class="sheet"></div></div>`);
  const sh = bg.querySelector('.sheet'); sh.appendChild(inner);
  let closed = false;
  const onKey = e => { if (e.key === 'Escape') close(); };
  const close = () => { if (closed) return; closed = true; document.removeEventListener('keydown', onKey); const a = document.activeElement; if (a && a.blur) a.blur(); bg.remove(); document.body.style.overflow = ''; onClose && onClose(); };
  bg.addEventListener('click', e => { if (e.target === bg) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(bg); document.body.style.overflow = 'hidden';
  return close;
}

function openItemSheet(f, date) {
  const day = Data.day(date) || {}; const v = day[f.id] || {};
  const prev = Data.prevLogged(date); const pv = prev ? (Data.day(prev) || {})[f.id] : null;
  const cfg = Data.config;
  const inner = el(`<div>
    <div class="sheet-head"><h3>${esc(f.label)}</h3><button class="x" aria-label="Close">${icon('x')}</button></div>
    ${prev ? `<div class="yday"><span class="dot ${f.type === 'text' ? 'text' : ''}" ${pv && pv.c ? `data-v="${pv.c}"` : ''}></span><span><b>${esc(fmtShort(prev))}:</b> ${pv ? esc(pv.t || scaleLabel(pv.c) || '—') : 'not filled in'}</span></div>` : ''}
    ${f.type === 'scale' ? `<div class="ratings four ${v.c ? 'has-choice' : ''}" id="sr">${cfg.scale.map(s => `<button class="rbtn ${v.c === s.id ? 'on' : ''}" data-v="${s.id}" aria-pressed="${v.c === s.id}"><span class="tick">${icon('check')}</span>${esc(s.label)}</button>`).join('')}</div>` : ''}
    <label class="lbl" for="st">What to write</label>
    <textarea id="st" style="min-height:80px">${esc(v.t || '')}</textarea>
    <div class="chips" id="sc"></div>
    <button class="btn primary block done" id="sd">Done</button>
    ${pv && JSON.stringify(pv) !== JSON.stringify(day[f.id] || null) ? `<button class="btn block" style="margin-top:10px" id="same">Same as ${esc(fmtShort(prev))}</button>` : ''}
    <button class="linkbtn nocolor" id="clr">Clear this item</button>
  </div>`);
  const st = inner.querySelector('#st');
  const save = () => { const cur = (Data.day(date) || {})[f.id] || {}; if ((cur.t || '') === st.value) return; const o = { ...cur, t: st.value }; Data.update(date, { [f.id]: o }); };
  if (f.type === 'scale') wireRating(inner.querySelector('#sr'), val => { const cur = (Data.day(date) || {})[f.id] || {}; const o = { ...cur, t: st.value }; o.c = o.c === val ? null : val; if (!o.c) delete o.c; Data.update(date, { [f.id]: o }); return o.c; });
  wireText(st, save);
  Data.quickAnswers(f.id, date, 6).forEach(t => { const b = el(`<button class="chip">${esc(t)}</button>`); b.onclick = () => { st.value = t; save(); }; inner.querySelector('#sc').appendChild(b); });
  const close = openSheet(inner, () => { render(); });
  inner.querySelector('.x').onclick = () => { save(); close(); };
  inner.querySelector('#sd').onclick = () => { save(); close(); };
  const same = inner.querySelector('#same'); if (same) same.onclick = () => { Data.update(date, { [f.id]: clone(pv) }); close(); };
  inner.querySelector('#clr').onclick = () => { Data.update(date, { [f.id]: null }); close(); };
}

function openRemedySheet(date) {
  const day = Data.day(date) || {};
  const recent = Data.recentRemedies(8);
  const inner = el(`<div>
    <div class="sheet-head"><h3>New remedy</h3><button class="x" aria-label="Close">${icon('x')}</button></div>
    <p class="hint">Write the remedy that starts on <b>${esc(fmtLong(date))}</b>. It will show as the current remedy from this day on.</p>
    <label class="lbl" for="rn">Remedy name and potency</label>
    <input type="text" id="rn" value="${esc(day.remedy || '')}" placeholder="Name and strength">
    ${recent.length ? `<p class="hint" style="margin-top:12px">Recent remedies:</p><div class="chips" id="rc"></div>` : ''}
    <button class="btn primary block done" id="rs">Save</button>
    ${day.remedy ? `<button class="btn danger block" style="margin-top:10px" id="rr">No new remedy on this day</button>` : ''}
  </div>`);
  const rn = inner.querySelector('#rn');
  recent.forEach(t => { const b = el(`<button class="chip">${esc(t)}</button>`); b.onclick = () => { rn.value = t; rn.focus(); }; inner.querySelector('#rc').appendChild(b); });
  const close = openSheet(inner, () => render());
  inner.querySelector('.x').onclick = close;
  inner.querySelector('#rs').onclick = () => { Data.update(date, { remedy: rn.value.trim() || null }); close(); if (rn.value.trim()) toast('Remedy saved'); };
  const rr = inner.querySelector('#rr'); if (rr) rr.onclick = () => { Data.update(date, { remedy: null }); close(); };
  setTimeout(() => rn.focus(), 100);
}

// ---------------------------------------------------------------- HISTORY view
function renderHistory(c) {
  const cfg = Data.config; const key = UI.histKey; const ym = UI.histMonth; const today = todayISO();
  const [y, m] = ym.split('-').map(Number);
  const firstDow = new Date(y, m - 1, 1).getDay(); const nDays = new Date(y, m, 0).getDate();
  const thisMonth = today.slice(0, 7);
  const firstLogged = Object.keys(Data.days).filter(d => Data.hasContent(Data.days[d])).sort()[0];
  const firstMonth = [(firstLogged || today).slice(0, 7), ym].sort()[0];
  c.appendChild(el(`<header class="topbar"><div class="inner"><div class="datebtn left"><span class="d1">Past days</span><span class="d2">${MONTHS[m - 1]} ${y}</span></div></div></header>`));
  const goMonth = v => { if (!v || v > thisMonth || v < firstMonth) return; UI.histMonth = v; const sy = window.scrollY; render(); window.scrollTo(0, sy); };
  const monthOf = n => { const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const months = []; // newest first, back to the first month with anything written
  for (let i = 0; i < 600; i++) { const d = new Date(+thisMonth.slice(0, 4), +thisMonth.slice(5) - 1 - i, 1); const v = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; months.push(v); if (v <= firstMonth) break; }
  const prevM = monthOf(-1), nextM = monthOf(1), mName = v => MONTHS[+v.slice(5) - 1];

  const w = el(`<div class="wrap"></div>`); c.appendChild(w);
  w.appendChild(el(`<div id="statusbox"></div>`));
  const fieldOpts = cfg.fields.filter(f => f.section !== 'hidden' && f.type === 'scale');
  const sel = el(`<section class="card"><label class="lbl" for="hk" style="margin-top:0">Colour the calendar by</label>
    <select id="hk"><option value="overall">The overall day</option><option value="dose">Medicine (dose colour)</option>
    <optgroup label="Items">${fieldOpts.map(f => `<option value="${esc(f.id)}">${esc(f.label)}</option>`).join('')}</optgroup></select>
    <div class="monthbar">
      <button class="mbtn" id="pm" aria-label="Previous month, ${mName(prevM)}" ${prevM < firstMonth ? 'disabled' : ''}>${icon('left')}<span>${mName(prevM).slice(0, 3)}</span></button>
      <label class="msel"><span class="mt">${mName(ym)} ${y}</span>${icon('down')}<select id="mp" aria-label="Choose a month">${months.map(v => `<option value="${v}">${mName(v)} ${v.slice(0, 4)}</option>`).join('')}</select></label>
      <button class="mbtn" id="nx" aria-label="Next month, ${mName(nextM)}" ${nextM > thisMonth ? 'disabled' : ''}><span>${mName(nextM).slice(0, 3)}</span>${icon('right')}</button>
    </div>
    <div class="cal" id="cal"></div><div class="legend" id="leg"></div><div class="summary" id="sum"></div></section>`);
  w.appendChild(sel);
  const hk = sel.querySelector('#hk'); hk.value = key; hk.onchange = () => { UI.histKey = hk.value; render(); };
  sel.querySelector('#pm').onclick = () => goMonth(prevM);
  sel.querySelector('#nx').onclick = () => goMonth(nextM);
  const mp = sel.querySelector('#mp'); mp.value = ym; mp.onchange = () => { mp.blur(); goMonth(mp.value); };

  const cal = sel.querySelector('#cal');
  // swipe left / right on the calendar to change month
  let sx = null, sy0 = null;
  cal.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy0 = t.clientY; }, { passive: true });
  cal.addEventListener('touchend', e => { if (sx == null) return; const t = e.changedTouches[0]; const dx = t.clientX - sx, dy = t.clientY - sy0; sx = null; if (Math.abs(dx) > 60 && Math.abs(dy) < 45) goMonth(dx < 0 ? nextM : prevM); }, { passive: true });
  ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(d => cal.appendChild(el(`<div class="wd">${d}</div>`)));
  for (let i = 0; i < firstDow; i++) cal.appendChild(el(`<div class="c blank"></div>`));
  const counts = {}; let logged = 0;
  for (let d = 1; d <= nDays; d++) {
    const iso = `${ym}-${pad(d)}`; const day = Data.day(iso); const fut = iso > today;
    let v = '';
    if (day) { if (key === 'dose') v = day.dose && day.dose.k || ''; else v = day[key] && day[key].c || (day[key] && day[key].t ? 'text' : ''); }
    if (day && Data.hasContent(day)) logged++;
    if (v) counts[v] = (counts[v] || 0) + 1;
    const tip = day ? `${fmtLong(iso)}: ${key === 'dose' ? (day.dose && day.dose.t || '') : (day[key] && (day[key].t || scaleLabel(day[key].c)) || '')}` : fmtLong(iso);
    const b = el(`<button class="c ${fut ? 'future' : ''} ${iso === today ? 'today' : ''}" ${v ? `data-v="${v}"` : ''} ${fut ? 'disabled' : ''} title="${esc(tip)}" aria-label="${esc(tip)}">${d}${day && day.remedy ? '<span class="rem" aria-hidden="true"></span>' : ''}</button>`);
    if (!fut) b.onclick = () => goDate(iso);
    cal.appendChild(b);
  }
  const leg = sel.querySelector('#leg');
  const items = key === 'dose' ? cfg.doseKinds.map(k => [k.id, k.label, k.color]) : cfg.scale.map(s => [s.id, s.label]);
  items.forEach(([id, label, color]) => leg.appendChild(el(`<span><i style="background:${color ? esc(color) : `var(--${id})`}"></i>${esc(label)}</span>`)));
  leg.appendChild(el(`<span><i class="remkey"><span class="rem"></span></i>New remedy</span>`));
  const sum = sel.querySelector('#sum');
  items.forEach(([id, label, color]) => sum.appendChild(el(`<div style="background:${color ? esc(color) : `var(--${id})`}${id === 'terrible' ? ';color:#fff' : ''}"><b>${counts[id] || 0}</b><small>${esc(label)}</small></div>`)));
  sum.style.gridTemplateColumns = `repeat(${items.length}, 1fr)`;
  sel.appendChild(el(`<p class="hint">${logged} of ${Math.min(nDays, ym === today.slice(0, 7) ? +today.slice(8) : nDays)} days written this month. Tap a day to open it.</p>`));

  // remedies in month
  const rems = Object.keys(Data.days).filter(d => d.startsWith(ym) && Data.days[d].remedy).sort();
  const cur = Data.currentRemedy(`${ym}-01`);
  if (rems.length || cur) {
    const rc = el(`<section class="card"><h2>Remedies this month</h2><ul class="remlist"></ul></section>`);
    const ul = rc.querySelector('ul');
    if (cur && !rems.includes(`${ym}-01`)) ul.appendChild(el(`<li><b>${esc(cur.name)}</b><br><span class="hint">continuing from ${esc(fmtShort(cur.since))} ${parseISO(cur.since).getFullYear()}</span></li>`));
    rems.forEach(d => ul.appendChild(el(`<li><b>${esc(Data.days[d].remedy)}</b><br><span class="hint">started ${esc(fmtLong(d))}</span></li>`)));
    w.appendChild(rc);
  }

  // day list
  const dl = el(`<section class="card"><h2>Notes, day by day</h2><ul class="dlist"></ul></section>`);
  const ul = dl.querySelector('ul');
  const dates = Object.keys(Data.days).filter(d => d.startsWith(ym) && Data.hasContent(Data.days[d])).sort().reverse();
  if (!dates.length) ul.appendChild(el(`<li class="hint">Nothing written in this month.</li>`));
  dates.forEach(d => {
    const day = Data.days[d]; const o = day.overall || {};
    const li = el(`<li><button><span class="bar" ${o.c ? `data-v="${o.c}"` : ''}></span><span style="flex:1;min-width:0"><span class="dd">${esc(fmtLong(d))}${o.c ? ' · ' + esc(scaleLabel(o.c)) : ''}</span>
      <span class="dt">${esc(o.t || '(no notes)')}</span>${day.dose && day.dose.t ? `<span class="dm"><b>Medicine:</b> ${esc(day.dose.t)}</span>` : ''}${day.remedy ? `<span class="dm"><span class="sw" style="background:var(--remedy)"></span><b>New remedy:</b> ${esc(day.remedy)}</span>` : ''}</span></button></li>`);
    li.querySelector('button').onclick = () => goDate(d);
    ul.appendChild(li);
  });
  w.appendChild(dl);
}

// ---------------------------------------------------------------- SETTINGS view
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });

function renderSettings(c) {
  const cfg = Data.config;
  c.appendChild(el(`<header class="topbar"><div class="inner"><div class="datebtn"><span class="d1">Settings</span><span class="d2">${esc(cfg.person || '')}</span></div></div></header>`));
  const w = el(`<div class="wrap"></div>`); c.appendChild(w);
  w.appendChild(el(`<div id="statusbox"></div>`));

  // name + text size
  const me = el(`<section class="card"><h2>This phone</h2>
    <label class="lbl" for="myname" style="margin-top:0">Your name</label>
    <div class="row"><input type="text" id="myname" value="${esc(LS.get('name', ''))}" style="flex:2"><button class="btn" id="savename">Save</button></div>
    <label class="lbl">Text size</label>
    <div class="seg">${[['normal', 'Normal'], ['large', 'Large'], ['xlarge', 'Extra large']].map(([k, l]) => `<button class="btn ${LS.get('textSize', 'normal') === k ? 'on' : ''}" data-ts="${k}">${l}</button>`).join('')}</div>
  </section>`);
  w.appendChild(me);
  me.querySelector('#savename').onclick = () => { const v = me.querySelector('#myname').value.trim(); if (v) { LS.set('name', v); toast('Name saved'); } };
  me.querySelectorAll('[data-ts]').forEach(b => b.onclick = () => { LS.set('textSize', b.dataset.ts); applyTextSize(); render(); });

  // sync
  const sy = el(`<section class="card"><h2>Saving</h2>
    <div class="kv"><span>Waiting to be sent</span><b>${Data.pending.length ? Data.pending.length + ' change(s)' : 'nothing'}</b></div>
    <div class="kv"><span>Last contact with the shared chart</span><b>${Data.lastSync ? esc(fmtWhen(Data.lastSync)) : 'never'}</b></div>
    <div class="kv"><span>Days in the chart</span><b>${Object.keys(Data.days).length}</b></div>
    <div class="row" style="margin-top:12px"><button class="btn" id="syncnow">${icon('refresh')} Refresh now</button></div></section>`);
  w.appendChild(sy);
  sy.querySelector('#syncnow').onclick = async () => { await Data.flush(); await Data.refresh(); render(); toast(Data.status === 'saved' ? 'Up to date' : 'Could not reach the shared chart'); };

  // install
  const ins = el(`<section class="card"><h2>Put the app on the home screen</h2>
    ${installPrompt ? `<button class="btn primary block" id="inst">${icon('phone')} Add to home screen</button>` : ''}
    <p class="hint"><b>iPhone:</b> open this page in Safari, tap the Share button (square with an arrow), then <b>Add to Home Screen</b>.</p>
    <p class="hint"><b>Android:</b> open in Chrome, tap the ⋮ menu, then <b>Add to Home screen</b> or <b>Install app</b>.</p></section>`);
  w.appendChild(ins);
  const ib = ins.querySelector('#inst'); if (ib) ib.onclick = async () => { installPrompt.prompt(); installPrompt = null; };

  // items
  const it = el(`<section class="card"><h2>Items<span class="sub">Rename items, move them to "Rarely changes", or hide them. Changes are shared with everyone.</span></h2>
    <div id="flist"></div>
    <label class="lbl" for="newf">Add a new item</label>
    <div class="row"><input type="text" id="newf" placeholder="e.g. Teeth grinding" style="flex:2"><button class="btn" id="addf">Add</button></div>
    <button class="btn primary block" id="savef" style="margin-top:14px">Save item changes</button></section>`);
  w.appendChild(it);
  const fl = it.querySelector('#flist');
  const edits = {};
  cfg.fields.forEach(f => {
    const row = el(`<div class="set-item"><input type="text" value="${esc(f.label)}" aria-label="Name of item"><select aria-label="Where to show it"><option value="main">Daily</option><option value="rare">Rarely changes</option><option value="hidden">Hidden</option></select></div>`);
    row.querySelector('select').value = f.section;
    row.querySelector('input').oninput = e => { (edits[f.id] = edits[f.id] || {}).label = e.target.value; };
    row.querySelector('select').onchange = e => { (edits[f.id] = edits[f.id] || {}).section = e.target.value; };
    fl.appendChild(row);
  });
  const newItems = [];
  it.querySelector('#addf').onclick = () => {
    const inp = it.querySelector('#newf'); const label = inp.value.trim(); if (!label) return;
    let id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'item'; let n = 2; const base = id;
    while (cfg.fields.some(f => f.id === id) || newItems.some(f => f.id === id)) id = base + '_' + n++;
    newItems.push({ id, label, group: 'other', type: 'scale', section: 'main' });
    fl.appendChild(el(`<div class="set-item"><input type="text" value="${esc(label)}" disabled><span class="hint">new — press Save</span></div>`));
    inp.value = '';
  };
  it.querySelector('#savef').onclick = async () => {
    const ok = await Data.saveConfig(c2 => {
      c2.fields.forEach(f => { const e = edits[f.id]; if (!e) return; if (e.label && e.label.trim()) f.label = e.label.trim(); if (e.section) f.section = e.section; });
      newItems.forEach(n => { if (!c2.fields.some(f => f.id === n.id)) c2.fields.push(n); });
    });
    toast(ok ? 'Item changes saved for everyone' : 'Could not save. Check the internet and try again.'); if (ok) render();
  };

  // dose button names
  const dn = el(`<section class="card"><h2>Medicine buttons</h2><p class="hint" style="margin-top:0">The names on the three dose buttons.</p><div id="dlist"></div><button class="btn block" id="saved" style="margin-top:12px">Save button names</button></section>`);
  w.appendChild(dn);
  cfg.doseKinds.forEach(k => dn.querySelector('#dlist').appendChild(el(`<div class="set-item" style="grid-template-columns:40px 1fr"><span style="width:32px;height:32px;border-radius:8px;background:${esc(k.color || '#ddd')}"></span><input type="text" data-k="${esc(k.id)}" value="${esc(k.label)}"></div>`)));
  dn.querySelector('#saved').onclick = async () => {
    const vals = {}; dn.querySelectorAll('input[data-k]').forEach(i => vals[i.dataset.k] = i.value.trim());
    const ok = await Data.saveConfig(c2 => c2.doseKinds.forEach(k => { if (vals[k.id]) k.label = vals[k.id]; }));
    toast(ok ? 'Saved' : 'Could not save. Check the internet and try again.'); if (ok) render();
  };

  // people
  const pp = el(`<section class="card"><h2>Family names</h2><p class="hint" style="margin-top:0">Names offered when someone opens the app on a new phone, separated by commas.</p>
    <div class="row"><input type="text" id="people" value="${esc((cfg.people || []).join(', '))}" placeholder="e.g. Ima, Abba" style="flex:2"><button class="btn" id="savep">Save</button></div></section>`);
  w.appendChild(pp);
  pp.querySelector('#savep').onclick = async () => { const list = pp.querySelector('#people').value.split(',').map(s => s.trim()).filter(Boolean); const ok = await Data.saveConfig(c2 => { c2.people = list; }); toast(ok ? 'Saved' : 'Could not save'); };

  // export + lock
  const ex = el(`<section class="card"><h2>Download the chart</h2>
    <p class="hint" style="margin-top:0">An Excel file laid out and coloured like the old chart spreadsheets: one sheet per year, days from left to right, the dose colours and the yellow columns where a new remedy starts.</p>
    <button class="btn primary block" id="xlsx" style="margin-top:12px">${icon('sheet')} Download spreadsheet (Excel)</button>
    <div id="ready"></div>
    <button class="linkbtn" id="csv" style="margin-top:4px">Plain CSV file instead (no colours)</button></section>`);
  w.appendChild(ex);
  ex.querySelector('#xlsx').onclick = () => downloadXLSX(ex);
  ex.querySelector('#csv').onclick = downloadCSV;
  const lk = el(`<section class="card"><h2>Lock this phone</h2><p class="hint" style="margin-top:0">Removes the password from this phone. You'll need the password to open the app again.</p><button class="btn danger block" id="lock">${icon('lock')} Lock the app on this phone</button>
    <p class="hint" style="text-align:center;margin-top:16px">Daily Tracker ${APP_VERSION}</p></section>`);
  w.appendChild(lk);
  lk.querySelector('#lock').onclick = async () => {
    if (Data.pending.length && !confirm('Some changes have not been sent yet. If you lock now they will be lost. Lock anyway?')) return;
    if (!Data.pending.length && !confirm('Lock the app on this phone?')) return;
    ['creds', 'pending', 'lastSync', 'localfs'].forEach(k => LS.del(k)); await Cache.clear(); location.reload();
  };
}

// Excel file in the old chart's layout and colours (built on the phone by xlsx.js).
async function downloadXLSX(box) {
  const b = box.querySelector('#xlsx'); const ready = box.querySelector('#ready');
  const label = b.innerHTML;
  b.disabled = true; b.innerHTML = '<span class="spinner"></span> Preparing the spreadsheet…';
  try {
    const cfg = Data.config;
    const bytes = await window.XLSX.trackerWorkbook(Data.days, cfg, { today: todayISO() });
    const name = `${cfg.person ? cfg.person + ' ' : ''}chart ${todayISO()}.xlsx`;
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const blob = new Blob([bytes], { type });
    if (UI.xlsxUrl) URL.revokeObjectURL(UI.xlsxUrl);
    const url = UI.xlsxUrl = URL.createObjectURL(blob);
    let file = null; try { file = new File([blob], name, { type }); } catch { }
    const canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
    ready.innerHTML = `<div class="ready"><p><b>${esc(name)}</b> · ${Math.max(1, Math.round(bytes.length / 1024))} KB<br>The file is downloading. If nothing happened, tap Save.</p>
      <div class="row"><a class="btn primary" href="${url}" download="${esc(name)}">${icon('download')} Save</a>${canShare ? `<button class="btn" id="shr">${icon('share')} Send…</button>` : ''}</div></div>`;
    const sh = ready.querySelector('#shr'); if (sh) sh.onclick = () => navigator.share({ files: [file], title: name }).catch(() => { });
    ready.querySelector('a').click();
  } catch (e) {
    console.warn(e); toast('Could not make the spreadsheet. Please try again.', 3000);
  }
  b.disabled = false; b.innerHTML = label;
}

function downloadCSV() {
  const cfg = Data.config; const dates = Object.keys(Data.days).sort();
  const q = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = ['Date', 'Weekday', 'New remedy', 'Dose colour', 'Dose details', 'Overall rating', 'Overall notes'];
  cfg.fields.forEach(f => { if (f.type === 'scale') head.push(f.label + ' (rating)'); head.push(f.label); });
  head.push('Other notes', 'Written by');
  const rows = [head.map(q).join(',')];
  dates.forEach(d => {
    const x = Data.days[d]; const dk = cfg.doseKinds.find(k => k.id === (x.dose && x.dose.k));
    const r = [d, WEEKDAYS[parseISO(d).getDay()], x.remedy || '', dk ? dk.label + ' (' + dk.id + ')' : '', x.dose && x.dose.t || '', x.overall && x.overall.c ? scaleLabel(x.overall.c) : '', x.overall && x.overall.t || ''];
    cfg.fields.forEach(f => { const v = x[f.id] || {}; if (f.type === 'scale') r.push(v.c ? scaleLabel(v.c) : ''); r.push(v.t || ''); });
    r.push(x.extra || '', x._by || '');
    rows.push(r.map(q).join(','));
  });
  const blob = new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `tracker-backup-${todayISO()}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// expose for tests
window.__tracker = { Data, UI, applyPatch, serializeDays, normalizeConfig, unlockVault, GitHubStore, LocalStore, startWith, render };
boot();
