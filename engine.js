/* Pépites — moteur partagé entre la page et le service worker.
   1. Choisit un article Wikipédia dans tes thèmes.
   2. Demande à l'API Gemini gratuite (Gemma 4 / Gemini Hydrogen) d'en tirer des cartes.
   3. Stocke tout sur l'appareil (IndexedDB). Sans clé ou sans quota : extraits Wikipédia bruts. */
(function (G) {
  'use strict';

  const VERSION = '1.0.2';
  const LEVELS = ['anecdote', 'simple', 'moyen', 'complexe'];
  const LIGHT_LEVELS = ['anecdote', 'simple', 'moyen'];
  const LABEL = { anecdote: 'Anecdote', simple: 'Simple', moyen: 'Moyen', complexe: 'Complexe', brut: 'Wikipédia brut' };
  const DEFAULT_LIGHT = ['gemma-4-31b-it', 'gemma-4-26b-a4b-it'];
  const DEFAULT_STRONG = ['gemini-4-hydrogen'];
  const API = 'https://generativelanguage.googleapis.com/v1beta';

  const DEFAULTS = {
    apiKey: '',
    lightModel: '',
    strongModel: '',
    complexFallback: 'wait',
    mix: { anecdote: 2, simple: 2, moyen: 2, complexe: 2 },
    buffer: 16,
    eco: false,
    englishFallback: true,
    bgRefill: true,
    limits: { light: { rpm: 10, rpd: 500 }, strong: { rpm: 4, rpd: 20 } },
    themesOff: [],
    subsOff: [],
    custom: [],
    focus: ''
  };

  const SCHEMA = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        niveau: { type: 'STRING', format: 'enum', enum: LEVELS },
        titre: { type: 'STRING' },
        texte: { type: 'STRING' },
        a_retenir: { type: 'STRING' },
        prudence: { type: 'STRING' }
      },
      required: ['niveau', 'titre', 'texte', 'a_retenir', 'prudence']
    }
  };

  // ---------------------------------------------------------------- outils
  const sleep = (ms, signal) => new Promise((res) => {
    if (signal && signal.aborted) return res();
    const t = setTimeout(res, Math.max(0, ms));
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true });
  });
  const rand = (n) => Math.floor(Math.random() * n);
  const pick = (a) => a[rand(a.length)];
  const shuffle = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = rand(i + 1); const x = b[i]; b[i] = b[j]; b[j] = x; } return b; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function weighted(items, wf) {
    let tot = 0;
    const ws = items.map((x) => { const v = Math.max(0, +wf(x) || 0); tot += v; return v; });
    if (!tot) return items.length ? pick(items) : null;
    let r = Math.random() * tot;
    for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
    return items[items.length - 1];
  }
  function fmtTime(ts) {
    try { return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }
  function modelName(m) {
    if (!m) return '';
    return String(m).replace(/^models\//, '').split('-')
      .filter((w) => w && w !== 'it' && w !== 'latest' && w !== 'preview' && !/^a\d+b$/.test(w))
      .map((w) => (/^e?\d+b$/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ');
  }
  function cutSentences(t, max) {
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const i = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    return i > max * 0.5 ? cut.slice(0, i + 1) : cut.replace(/\s+\S*$/, '') + '…';
  }

  class ApiErr extends Error {
    constructor(kind, msg, extra) { super(msg); this.kind = kind; Object.assign(this, extra || {}); }
  }

  // ---------------------------------------------------------------- événements
  const listeners = {};
  let bc = null;
  try {
    bc = new BroadcastChannel('pepites');
    bc.onmessage = (m) => { const d = m.data || {}; fire(d.ev, d.data, true); };
  } catch (e) { bc = null; }
  function fire(ev, data, remote) {
    (listeners[ev] || []).forEach((f) => { try { f(data, remote); } catch (e) { console.error(e); } });
  }
  function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); }; }
  function emit(ev, data) { fire(ev, data, false); if (bc) { try { bc.postMessage({ ev, data }); } catch (e) { /* rien */ } } }

  const LOG = [];
  let logTimer = 0;
  function log(msg, level) {
    const e = { t: Date.now(), msg: String(msg), level: level || 'info' };
    LOG.push(e); if (LOG.length > 120) LOG.shift();
    fire('log', e, false);
    clearTimeout(logTimer);
    logTimer = setTimeout(async () => {
      try { const old = (await kvGet('log')) || []; await kvSet('log', mergeLog(old, LOG)); } catch (err) { /* rien */ }
    }, 800);
  }
  function mergeLog(a, b) {
    const seen = new Set(); const out = [];
    a.concat(b).sort((x, y) => x.t - y.t).forEach((e) => { const k = e.t + '|' + e.msg; if (!seen.has(k)) { seen.add(k); out.push(e); } });
    return out.slice(-150);
  }
  async function getLog() { return mergeLog((await kvGet('log')) || [], LOG); }

  // ---------------------------------------------------------------- stockage
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('pepites', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('cards')) {
          const c = d.createObjectStore('cards', { keyPath: 'id' });
          c.createIndex('status', 'status');
          c.createIndex('saved', 'saved');
          c.createIndex('norm', 'norm');
          c.createIndex('created', 'created');
        }
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv', { keyPath: 'k' });
        if (!d.objectStoreNames.contains('articles')) d.createObjectStore('articles', { keyPath: 'key' });
      };
      r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); dbp = null; }; res(d); };
      r.onerror = () => { dbp = null; rej(r.error); };
    });
    return dbp;
  }
  const rq = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('transaction annulée')); });
  async function store(name, mode) { const d = await db(); return d.transaction(name, mode || 'readonly').objectStore(name); }
  async function kvGet(k) { const s = await store('kv'); const r = await rq(s.get(k)); return r ? r.v : undefined; }
  async function kvSet(k, v) { const s = await store('kv', 'readwrite'); s.put({ k, v }); await done(s.transaction); }
  async function getArticle(key) { const s = await store('articles'); return rq(s.get(key)); }
  async function putArticle(rec) { const s = await store('articles', 'readwrite'); s.put(rec); await done(s.transaction); }

  async function cardGet(id) { const s = await store('cards'); return rq(s.get(id)); }
  async function cardPut(c) { const s = await store('cards', 'readwrite'); s.put(c); await done(s.transaction); return c; }
  async function cardDel(id) { const s = await store('cards', 'readwrite'); s.delete(id); await done(s.transaction); }
  async function cardsBy(index, value) { const s = await store('cards'); return rq(s.index(index).getAll(value)); }
  async function cardsAll() { const s = await store('cards'); return rq(s.getAll()); }
  async function unread() { return (await cardsBy('status', 'unread')).sort((a, b) => a.created - b.created); }
  async function saved() { return (await cardsBy('saved', 1)).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)); }
  async function history(limit) { return (await cardsBy('status', 'seen')).sort((a, b) => (b.seenAt || 0) - (a.seenAt || 0)).slice(0, limit || 400); }
  async function markSeen(id) {
    const c = await cardGet(id);
    if (!c || c.status === 'seen') return c;
    c.status = 'seen'; c.seenAt = Date.now();
    await cardPut(c); return c;
  }
  async function setSaved(id, yes) {
    const c = await cardGet(id);
    if (!c) return null;
    c.saved = yes ? 1 : 0; c.savedAt = yes ? Date.now() : 0;
    await cardPut(c); emit('saved', { id, on: !!yes }); return c;
  }
  async function unreadCounts() {
    const out = { anecdote: 0, simple: 0, moyen: 0, complexe: 0, brut: 0, ai: 0 };
    for (const c of await cardsBy('status', 'unread')) { out[c.level] = (out[c.level] || 0) + 1; if (c.level !== 'brut') out.ai++; }
    return out;
  }
  async function addCards(list) {
    const d = await db(); const added = [];
    for (const c of list) {
      if (!c || added.some((a) => a.norm === c.norm)) continue;
      const ex = await rq(d.transaction('cards').objectStore('cards').index('norm').get(c.norm));
      if (!ex) added.push(c);
    }
    if (added.length) {
      const t = d.transaction('cards', 'readwrite'); const s = t.objectStore('cards');
      added.forEach((c) => s.put(c));
      await done(t);
      emit('cards', { n: added.length });
    }
    return added;
  }

  // ---------------------------------------------------------------- réglages, thèmes, préférences
  let settingsCache = null;
  function merge(base, over) {
    const o = JSON.parse(JSON.stringify(base));
    if (!over || typeof over !== 'object') return o;
    for (const k of Object.keys(over)) {
      const v = over[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) o[k] = merge(o[k], v);
      else if (v !== undefined) o[k] = v;
    }
    return o;
  }
  async function getSettings(fresh) {
    if (settingsCache && !fresh) return settingsCache;
    settingsCache = merge(DEFAULTS, await kvGet('settings'));
    return settingsCache;
  }
  async function saveSettings(patch) {
    const s = merge(await getSettings(true), patch);
    settingsCache = s;
    await kvSet('settings', s);
    emit('settings', s);
    return s;
  }
  async function setKey(key) { await kvSet('fatal', null); return saveSettings({ apiKey: String(key || '').trim() }); }

  function allThemes(S) { return (G.PEPITES_THEMES || []).concat((S && S.custom) || []); }
  function activeThemes(S) {
    const off = new Set(S.themesOff || []); const offSub = new Set(S.subsOff || []);
    return allThemes(S).filter((t) => !off.has(t.id))
      .map((t) => Object.assign({}, t, { subs: (t.subs || []).filter((s) => !offSub.has(t.id + '/' + s.id)) }))
      .filter((t) => t.subs.length);
  }
  async function getWeights() { return (await kvGet('weights')) || { t: {}, s: {} }; }
  async function nudge(card, delta) {
    if (!card || !card.theme) return null;
    const w = await getWeights(); const sk = card.theme + '/' + (card.sub || '');
    w.t[card.theme] = clamp((w.t[card.theme] == null ? 1 : w.t[card.theme]) + delta, 0.25, 3);
    w.s[sk] = clamp((w.s[sk] == null ? 1 : w.s[sk]) + delta * 1.5, 0.15, 4);
    await kvSet('weights', w);
    return w;
  }

  // ---------------------------------------------------------------- quotas Google (remise à zéro à minuit, heure du Pacifique)
  function ptParts(d) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const o = {}; f.formatToParts(d || new Date()).forEach((p) => { o[p.type] = p.value; }); return o;
  }
  function quotaDay(d) { const o = ptParts(d); return o.year + '-' + o.month + '-' + o.day; }
  function nextReset(d) {
    d = d || new Date();
    const o = ptParts(d);
    const secs = ((+o.hour) % 24) * 3600 + (+o.minute) * 60 + (+o.second);
    return d.getTime() - d.getMilliseconds() + (86400 - secs) * 1000 + 30000;
  }
  async function mstate() { return (await kvGet('mstate')) || {}; }
  function mget(ms, m) {
    const day = quotaDay();
    let s = ms[m];
    if (!s) s = ms[m] = { day, n: 0, tok: 0, last: 0, blockedUntil: 0, bad: '', noJson: false };
    if (s.day !== day) { s.day = day; s.n = 0; s.tok = 0; }
    return s;
  }
  function usable(ms, m, lim) { const s = mget(ms, m); return !s.bad && (s.blockedUntil || 0) <= Date.now() && s.n < (+lim.rpd || 1); }
  function firstUsable(ms, chain, lim) { for (const m of chain) if (usable(ms, m, lim)) return m; return null; }
  function soonest(ms, chain, lim) {
    let t = Infinity;
    for (const m of chain) {
      const s = mget(ms, m); if (s.bad) continue;
      let u = s.blockedUntil || 0;
      if (s.n >= (+lim.rpd || 1)) u = Math.max(u, nextReset());
      t = Math.min(t, u);
    }
    return t === Infinity ? 0 : t;
  }
  function verKey(m) { const x = String(m).match(/(\d+)(?:\.(\d+))?/); return x ? (+x[1]) * 100 + (+(x[2] || 0)) : 0; }
  function sizeKey(m) { const x = String(m).match(/-(\d+)b(?:-|$)/); return x ? +x[1] : 0; }
  async function chains(S) {
    const list = await kvGet('models');
    const names = list && list.names && list.names.length ? list.names : null;
    let light = [S.lightModel].concat(DEFAULT_LIGHT);
    let strong = [S.strongModel].concat(DEFAULT_STRONG);
    if (names) {
      light = light.concat(
        names.filter((n) => /^gemma-4/.test(n)).sort((a, b) => sizeKey(b) - sizeKey(a)),
        names.filter((n) => /flash-lite/.test(n)).sort((a, b) => verKey(b) - verKey(a)));
      strong = strong.concat(
        names.filter((n) => /hydrogen/.test(n)),
        names.filter((n) => /^gemini-[\d.]+-flash$/.test(n)).sort((a, b) => verKey(b) - verKey(a)));
    }
    const keep = (m) => !!m && (!names || names.indexOf(m) >= 0 || m === S.lightModel || m === S.strongModel);
    const uniq = (a) => a.filter((m, i) => keep(m) && a.indexOf(m) === i);
    return { light: uniq(light), strong: uniq(strong), listed: !!names, names: names || [] };
  }

  // ---------------------------------------------------------------- API Gemini
  function classify(status, j) {
    const e = (j && j.error) || {};
    const msg = e.message || ('HTTP ' + status);
    const st = e.status || '';
    const det = e.details || [];
    const reasons = det.map((d) => d.reason || '').join(' ');
    if (status === 429 || st === 'RESOURCE_EXHAUSTED') {
      let perDay = /per ?day|daily/i.test(msg); let retryMs = 0;
      for (const d of det) {
        const ty = d['@type'] || '';
        if (ty.indexOf('QuotaFailure') >= 0) (d.violations || []).forEach((v) => { if (/PerDay/i.test(v.quotaId || '')) perDay = true; });
        if (ty.indexOf('RetryInfo') >= 0) { const s = parseFloat(d.retryDelay); if (!isNaN(s)) retryMs = s * 1000; }
      }
      return new ApiErr(perDay ? 'quota-day' : 'quota-min', msg, { retryMs: retryMs || 60000 });
    }
    if (/API[ _]key|API_KEY_INVALID|UNAUTHENTICATED|has not been used in project|is disabled/i.test(msg + ' ' + st + ' ' + reasons) || status === 401) return new ApiErr('key', msg);
    if (/location is not supported|not available in your (country|region)|unsupported (country|region)/i.test(msg)) return new ApiErr('region', msg);
    if (status === 403 || st === 'PERMISSION_DENIED') return new ApiErr('key', msg);
    if (status === 400 && /mime|schema|json mode|response_?mime|enum/i.test(msg)) return new ApiErr('json', msg);
    if (status === 404 || /is not found|not supported for generatecontent|unknown model/i.test(msg)) return new ApiErr('model', msg);
    if (status >= 500) return new ApiErr('overload', msg, { retryMs: 30000 });
    return new ApiErr('other', msg);
  }
  function timeoutSignal(outer, ms) {
    const c = new AbortController(); let timed = false;
    const t = setTimeout(() => { timed = true; c.abort(); }, ms);
    if (outer) { if (outer.aborted) c.abort(); else outer.addEventListener('abort', () => c.abort(), { once: true }); }
    return { signal: c.signal, clear: () => clearTimeout(t), timedOut: () => timed };
  }
  async function callGemini(S, model, prompt, opts) {
    opts = opts || {};
    const st = mget(await mstate(), model);
    const cfg = { temperature: opts.temperature == null ? 0.7 : opts.temperature, maxOutputTokens: opts.maxTokens || 3072 };
    if (opts.json !== false && !st.noJson) { cfg.responseMimeType = 'application/json'; cfg.responseSchema = SCHEMA; }
    const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: cfg };
    const to = timeoutSignal(opts.signal, opts.timeout || 150000);
    let r, j = null;
    try {
      r = await fetch(API + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(S.apiKey), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: to.signal
      });
      try { j = await r.json(); } catch (e) { j = null; }
    } catch (e) {
      to.clear();
      if (opts.signal && opts.signal.aborted) throw new ApiErr('aborted', 'Arrêté');
      if (to.timedOut()) throw new ApiErr('overload', 'Délai dépassé (' + modelName(model) + ')', { retryMs: 30000 });
      throw new ApiErr('net', 'Connexion impossible à Google (' + ((e && e.message) || e) + ')');
    }
    to.clear();
    if (!r.ok) throw classify(r.status, j);
    const cand = j && j.candidates && j.candidates[0];
    const parts = (cand && cand.content && cand.content.parts) || [];
    const text = parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
    if (!text) {
      const why = (j && j.promptFeedback && j.promptFeedback.blockReason) || (cand && cand.finishReason) || 'vide';
      throw new ApiErr('empty', 'Réponse vide de ' + modelName(model) + ' (' + why + ')');
    }
    return { text, finish: (cand && cand.finishReason) || '', usage: (j && j.usageMetadata) || {} };
  }
  async function noteCall(model, usage, failed) {
    const ms = await mstate(); const s = mget(ms, model);
    s.last = Date.now();
    if (!failed) { s.n++; s.tok += (usage && usage.totalTokenCount) || 0; }
    await kvSet('mstate', ms);
  }
  async function handleErr(model, e) {
    const ms = await mstate(); const s = mget(ms, model);
    s.last = Date.now();
    if (e.kind === 'quota-day') {
      s.blockedUntil = nextReset();
      log('Quota du jour atteint pour ' + modelName(model) + ' — reprise vers ' + fmtTime(s.blockedUntil), 'warn');
    } else if (e.kind === 'quota-min') {
      const w = Math.min(e.retryMs || 60000, 5 * 60000);
      s.blockedUntil = Date.now() + w;
      log('Rythme maximal atteint pour ' + modelName(model) + ' : pause de ' + Math.round(w / 1000) + ' s', 'warn');
    } else if (e.kind === 'overload') {
      s.blockedUntil = Date.now() + (e.retryMs || 30000);
      log(modelName(model) + ' ne répond pas (' + e.message + ') : nouvel essai dans 30 s', 'warn');
    } else if (e.kind === 'model') {
      s.bad = String(e.message).slice(0, 200);
      log('Modèle ' + model + ' indisponible : ' + e.message, 'warn');
    } else if (e.kind === 'json') {
      s.noJson = true;
      log(modelName(model) + ' : réponse en JSON libre (format strict refusé)');
    } else if (e.kind === 'empty') {
      s.blockedUntil = Date.now() + 15000;
    }
    await kvSet('mstate', ms);
  }
  async function waitTurn(model, lim, signal) {
    const s = mget(await mstate(), model);
    const gap = 60000 / Math.max(1, +lim.rpm || 1);
    const wait = (s.last || 0) + gap - Date.now();
    if (wait > 0) { status({ state: 'wait', ms: wait, model }); await sleep(Math.min(wait, 70000), signal); }
  }
  async function listModels(key) {
    const names = []; let token = '';
    for (let i = 0; i < 5; i++) {
      const u = API + '/models?pageSize=1000&key=' + encodeURIComponent(key) + (token ? '&pageToken=' + encodeURIComponent(token) : '');
      let r, j = null;
      try { r = await fetch(u); try { j = await r.json(); } catch (e) { j = null; } } catch (e) { throw new ApiErr('net', 'Connexion impossible à Google'); }
      if (!r.ok) throw classify(r.status, j);
      ((j && j.models) || []).forEach((m) => {
        if ((m.supportedGenerationMethods || []).indexOf('generateContent') >= 0) names.push(String(m.name).replace(/^models\//, ''));
      });
      token = j && j.nextPageToken;
      if (!token) break;
    }
    await kvSet('models', { at: Date.now(), names });
    return names;
  }
  async function testKey(key) {
    const names = await listModels(key);
    const S = Object.assign({}, await getSettings(true), { apiKey: key });
    const ch = await chains(S);
    let live = null; const m = ch.light[0];
    if (m) {
      try {
        const r = await callGemini(S, m, 'Réponds uniquement par le mot OK.', { json: false, maxTokens: 64, temperature: 0 });
        await noteCall(m, r.usage);
        live = { ok: true, model: m, text: r.text.trim().slice(0, 40) };
      } catch (e) {
        if (e.kind === 'key' || e.kind === 'region' || e.kind === 'net') throw e;
        await handleErr(m, e);
        live = { ok: false, model: m, kind: e.kind, message: e.message };
      }
    }
    await kvSet('fatal', null);
    log('Clé testée : ' + names.length + ' modèles disponibles');
    return { names, light: ch.light, strong: ch.strong, live };
  }

  // ---------------------------------------------------------------- Wikipédia
  const BAD_TITLE = /^(liste|chronologie|discographie|filmographie|bibliographie|portail|catégorie|modèle|aide|wikipédia|list of|timeline)\b|\((homonymie|disambiguation)\)|^\d{1,4}( av\. J\.-C\.)?$|^\d{3,4} (en|au|dans) |^\d{1,2}(er)? (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b|pornograph|érotique/i;
  async function wq(lang, params, signal) {
    const u = new URL('https://' + lang + '.wikipedia.org/w/api.php');
    const p = Object.assign({ action: 'query', format: 'json', formatversion: '2', origin: '*' }, params);
    Object.keys(p).forEach((k) => u.searchParams.set(k, p[k]));
    let r;
    try { r = await fetch(u.toString(), { signal }); } catch (e) {
      if (signal && signal.aborted) throw new ApiErr('aborted', 'Arrêté');
      throw new ApiErr('net', 'Wikipédia injoignable');
    }
    if (!r.ok) throw new ApiErr(r.status >= 500 || r.status === 429 ? 'overload' : 'other', 'Wikipédia a répondu ' + r.status, { retryMs: 20000 });
    return r.json();
  }
  async function searchTitles(lang, q, o) {
    o = o || {};
    const j = await wq(lang, { list: 'search', srsearch: q, srnamespace: 0, srlimit: o.limit || 20, sroffset: o.offset || 0, srprop: 'size|wordcount', srinfo: 'totalhits' }, o.signal);
    const res = (j.query && j.query.search) || [];
    return {
      total: (j.query && j.query.searchinfo && j.query.searchinfo.totalhits) || res.length,
      items: res.filter((x) => (x.size || 0) >= (o.minSize || 0) && !BAD_TITLE.test(x.title)).map((x) => x.title)
    };
  }
  async function fetchArticle(lang, title, signal) {
    const j = await wq(lang, {
      prop: 'extracts|info|pageprops|langlinks', explaintext: 1, exsectionformat: 'wiki', redirects: 1,
      ppprop: 'disambiguation', lllang: lang === 'fr' ? 'en' : 'fr', titles: title
    }, signal);
    const p = j.query && j.query.pages && j.query.pages[0];
    if (!p || p.missing || p.invalid) return null;
    return {
      lang, title: p.title, text: String(p.extract || '').replace(/"""/g, '"'), size: p.length || 0,
      disamb: !!(p.pageprops && Object.prototype.hasOwnProperty.call(p.pageprops, 'disambiguation')),
      other: (p.langlinks && p.langlinks[0] && (p.langlinks[0].title || p.langlinks[0]['*'])) || null,
      url: 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_'))
    };
  }
  const SKIP_SEC = /^(notes?|notes et r[ée]f[ée]rences|r[ée]f[ée]rences|bibliographie( s[ée]lective)?|liens? externes?|voir aussi|annexes|articles? connexes|sources?|discographie( s[ée]lective)?|filmographie|ludographie|vid[ée]ographie|galerie|iconographie|liste des .*|œuvres|publications|ouvrages|see also|external links|further reading|bibliography|references|notes and references|works|discography|filmography|gallery)$/iu;
  function sections(text) {
    const out = [{ title: '', level: 1, text: '' }];
    String(text || '').split('\n').forEach((line) => {
      const m = line.match(/^(={2,6})\s*(.+?)\s*\1\s*$/);
      if (m) out.push({ title: m[2], level: m[1].length, text: '' });
      else out[out.length - 1].text += line + '\n';
    });
    const res = []; let skip = 0;
    for (const s of out) {
      if (skip && s.level > skip) continue;
      skip = 0;
      if (s.title && SKIP_SEC.test(s.title.trim())) { skip = s.level; continue; }
      s.text = s.text.replace(/\n{3,}/g, '\n\n').trim();
      res.push(s);
    }
    return res;
  }
  function chunk(secs, start, maxChars) {
    const intro = secs[0] && !secs[0].title ? secs[0] : null;
    const body = secs.filter((s) => s !== intro && s.text.length > 80);
    let txt = ''; const used = [];
    if (intro && intro.text) txt += intro.text.slice(0, start === 0 ? 2500 : 900) + '\n\n';
    let i = start || 0;
    for (; i < body.length; i++) {
      const s = body[i];
      const add = '== ' + s.title + ' ==\n' + s.text + '\n\n';
      if (used.length && txt.length + add.length > maxChars) break;
      txt += add.slice(0, maxChars);
      used.push(s.title);
      if (txt.length >= maxChars) { i++; break; }
    }
    return {
      text: txt.trim().slice(0, Math.round(maxChars * 1.1)),
      next: i, total: body.length,
      label: used.length ? 'sections : ' + used.slice(0, 4).join(', ') + (used.length > 4 ? '…' : '') : 'introduction'
    };
  }

  async function articleOk(lang, title, purpose) {
    const rec = await getArticle(lang + ':' + title);
    if (!rec) return true;
    if ((rec.fails || 0) >= 2) return false;
    if (purpose === 'eco') return (rec.eco || 0) < 2;
    if (rec.exhausted) return false;
    if (purpose === 'strong' && rec.short) return false;
    if (rec.at && Date.now() - rec.at < 12 * 3600000) return false;
    return true;
  }
  async function seedCand(sub, purpose) {
    for (const t of shuffle(sub.seeds || [])) if (await articleOk('fr', t, purpose)) return { lang: 'fr', title: t, seed: true };
    return null;
  }
  async function searchCand(sub, purpose, minSize, signal) {
    const qs = [].concat(sub.q && sub.q.length ? sub.q : [sub.name]);
    const seeds = sub.seeds || [];
    const q = pick(qs);
    const tries = [];
    const r = Math.random();
    // « morelike » : les articles que Wikipédia juge proches d'un article de départ (très pertinent)
    if (seeds.length && r < 0.5) tries.push({ q: 'morelike:' + pick(seeds), offset: 0 });
    // articles labellisés « Article de qualité » ou « Bon article »
    else if (r < 0.65) tries.push({ q: q + ' incategory:"' + pick(['Article de qualité', 'Bon article']) + '"', offset: 0 });
    tries.push({ q, offset: pick([0, 0, 10, 20, 30]) });
    if (tries[tries.length - 1].offset) tries.push({ q, offset: 0 });
    for (const t of tries) {
      const res = await searchTitles('fr', t.q, { offset: t.offset, limit: 20, minSize, signal });
      const ok = [];
      for (const title of shuffle(res.items)) { if (await articleOk('fr', title, purpose)) ok.push(title); if (ok.length >= 5) break; }
      if (ok.length) return { lang: 'fr', title: pick(ok) };
    }
    return null;
  }
  async function loadArticle(S, cand, purpose, signal) {
    let a = await fetchArticle(cand.lang, cand.title, signal);
    if (!a && cand.seed) {
      const r = await searchTitles(cand.lang, cand.title, { limit: 3, signal });
      if (r.items[0]) a = await fetchArticle(cand.lang, r.items[0], signal);
    }
    const aliasKey = cand.lang + ':' + cand.title;
    if (!a || a.disamb || BAD_TITLE.test(a.title)) { await putArticle({ key: aliasKey, fails: 9, at: Date.now() }); return null; }
    if (a.title !== cand.title && !(await articleOk(a.lang, a.title, purpose))) {
      await putArticle({ key: aliasKey, alias: a.lang + ':' + a.title, at: Date.now(), eco: purpose === 'eco' ? 2 : 0 });
      return null;
    }
    if (S.englishFallback && purpose !== 'eco' && a.lang === 'fr' && a.text.length < 3500 && a.other) {
      try {
        const en = await fetchArticle('en', a.other, signal);
        if (en && !en.disamb && en.text.length > a.text.length * 2 && await articleOk('en', en.title, purpose)) a = en;
      } catch (e) { if (e.kind === 'net' || e.kind === 'aborted') throw e; }
    }
    const key = a.lang + ':' + a.title;
    const rec = (await getArticle(key)) || { key, uses: 0, next: 0, titles: [], eco: 0 };
    const minChars = purpose === 'strong' ? 3500 : 1200;
    if (a.text.length < minChars) {
      if (purpose === 'strong') rec.short = true; else { rec.exhausted = true; rec.fails = (rec.fails || 0) + 1; }
      await putArticle(rec);
      return null;
    }
    return { art: a, secs: sections(a.text), rec, aliasKey: aliasKey !== key ? aliasKey : null };
  }
  async function saveRec(rec, aliasKey) {
    await putArticle(rec);
    if (aliasKey) await putArticle({ key: aliasKey, alias: rec.key, exhausted: !!rec.exhausted, at: rec.at, eco: rec.eco || 0, fails: rec.fails || 0, short: !!rec.short });
  }
  async function pickArticle(S, purpose, signal) {
    const themes = activeThemes(S);
    if (!themes.length) throw new ApiErr('config', 'Aucun thème actif');
    const W = await getWeights();
    const minSize = purpose === 'strong' ? 12000 : 3500;
    for (let attempt = 0; attempt < 6; attempt++) {
      let theme = null, sub = null, cand = null;
      const rabbit = (await kvGet('rabbit')) || [];
      if (rabbit.length && Math.random() < 0.35) {
        const it = rabbit.shift(); await kvSet('rabbit', rabbit);
        theme = themes.find((t) => t.id === it.theme) || null;
        sub = theme ? (theme.subs.find((s) => s.id === it.sub) || theme.subs[0]) : null;
        if (theme && await articleOk(it.lang, it.title, purpose)) cand = { lang: it.lang, title: it.title };
      }
      if (!cand) {
        theme = weighted(themes, (t) => (t.weight || 1) * (W.t[t.id] == null ? 1 : W.t[t.id]));
        sub = weighted(theme.subs, (s) => { const k = theme.id + '/' + s.id; return W.s[k] == null ? 1 : W.s[k]; });
        const order = Math.random() < 0.45 ? ['seed', 'search'] : ['search', 'seed'];
        for (const o of order) {
          try { cand = o === 'seed' ? await seedCand(sub, purpose) : await searchCand(sub, purpose, minSize, signal); } catch (e) {
            if (e.kind === 'net' || e.kind === 'aborted') throw e;
            log('Recherche Wikipédia : ' + e.message, 'warn');
          }
          if (cand) break;
        }
      }
      if (!cand) continue;
      const got = await loadArticle(S, cand, purpose, signal);
      if (got) return Object.assign({ theme, sub }, got);
    }
    return null;
  }

  // ---------------------------------------------------------------- consignes et lecture des réponses
  const LEVEL_DEF = {
    anecdote: 'anecdote : un fait surprenant ou une petite histoire vraie racontée dans le texte. Rien à « comprendre », juste à savourer. 45 à 75 mots.',
    simple: 'simple : une seule idée claire, avec un exemple concret tiré du texte, compréhensible sans aucune connaissance préalable. 60 à 95 mots.',
    moyen: "moyen : une idée qui demande un peu de contexte : ce que c'est, pourquoi c'est ainsi, et une limite ou une nuance présente dans le texte. 90 à 140 mots.",
    complexe: 'complexe : une notion qui se construit en plusieurs étapes (constat, mécanisme, puis nuance, débat ou critique présents dans le texte), en expliquant au passage le vocabulaire technique. 140 à 200 mots.'
  };
  function buildPrompt(o) {
    const lv = LEVELS.filter((l) => o.levels[l] > 0);
    const wanted = lv.map((l) => o.levels[l] + ' carte' + (o.levels[l] > 1 ? 's' : '') + ' de niveau « ' + l + ' »').join(', ');
    const prev = (o.previous || []).slice(-12);
    const L = [];
    L.push("Tu écris des « cartes de savoir » en français pour une appli de lecture rapide (dans l'esprit de Deepstash).");
    L.push('À partir du texte ci-dessous, écris exactement : ' + wanted + '.');
    L.push('');
    L.push('Niveaux :');
    lv.forEach((l) => L.push('- ' + LEVEL_DEF[l]));
    L.push('');
    L.push('Règles impératives :');
    L.push("1. N'utilise QUE les informations du texte. N'ajoute aucun fait, nom, date, chiffre ou citation absent du texte. Si la matière manque, écris moins de cartes plutôt que d'inventer.");
    L.push('2. Pas de citation entre guillemets, sauf une phrase recopiée mot pour mot du texte.');
    L.push('3. "titre" : accrocheur mais honnête, 4 à 12 mots ; il annonce l\'idée, pas seulement le nom du sujet. Pas de point final.');
    L.push('4. "texte" : phrases courtes, vivantes et précises ; 1 à 3 paragraphes séparés par une ligne vide. Pas de listes, pas d\'émojis, pas de markdown. Ne parle ni « du texte », ni « de l\'article », ni de Wikipédia.');
    L.push('5. "a_retenir" : une phrase de 8 à 20 mots qui condense l\'idée.');
    L.push('6. "prudence" : si le texte signale un doute, une controverse, une légende ou un résultat contesté sur ce point, résume-le en une phrase ; sinon "".');
    L.push('7. Chaque carte porte sur une idée différente' + (prev.length ? ', et différente des cartes déjà écrites sur ce sujet : ' + prev.map((t) => '« ' + t + ' »').join(' ; ') : '') + '.');
    L.push('8. Écris en français, même si le texte est dans une autre langue.');
    if (o.theme) L.push('9. Le lecteur suit le thème « ' + o.theme.name + (o.sub ? ' › ' + o.sub.name : '') + " » : privilégie les idées liées à ce thème quand le texte s'y prête, sans inventer de lien.");
    L.push('');
    L.push('Réponds uniquement avec un tableau JSON, sans aucun texte autour, de la forme :');
    L.push('[{"niveau":"' + (lv[0] || 'simple') + '","titre":"…","texte":"…","a_retenir":"…","prudence":""}]');
    L.push('');
    L.push('TEXTE — « ' + o.art.title + ' » (Wikipédia' + (o.art.lang === 'en' ? ' en anglais' : '') + (o.art.part ? ', ' + o.art.part : '') + ') :');
    L.push('"""');
    L.push(o.art.text);
    L.push('"""');
    return L.join('\n');
  }
  function promptTemplate() {
    return buildPrompt({
      theme: null, sub: null, previous: [],
      levels: { anecdote: 1, simple: 1, moyen: 1, complexe: 1 },
      art: { title: "TITRE DE L'ARTICLE", lang: 'fr', text: "(colle ici le texte de l'article Wikipédia)" }
    }) + '\n\n---\nPour importer le résultat dans Pépites : Réglages › Données › colle le tableau JSON puis « Importer le texte collé ». '
      + 'Tu peux ajouter à chaque carte "source_title" (titre de l\'article), "source_url" (lien https) et "theme" (ex. "opera", "theatre", "philo").';
  }
  function parseCards(raw) {
    let s = String(raw || '').trim()
      .replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    const unwrap = (v) => (Array.isArray(v) ? v : v && Array.isArray(v.cartes) ? v.cartes : v && Array.isArray(v.cards) ? v.cards : v && typeof v === 'object' ? [v] : []);
    try { return unwrap(JSON.parse(s)); } catch (e) { /* suite */ }
    const a = s.indexOf('['), b = s.lastIndexOf(']');
    if (a >= 0 && b > a) { try { return unwrap(JSON.parse(s.slice(a, b + 1))); } catch (e) { /* suite */ } }
    // réponse tronquée ou bavarde : on récupère chaque objet complet
    const out = []; let depth = 0, start = -1, inStr = false, escp = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) { if (escp) escp = false; else if (c === '\\') escp = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') { inStr = true; continue; }
      if (c === '{') { if (depth === 0) start = i; depth++; } else if (c === '}' && depth > 0) {
        depth--;
        if (depth === 0 && start >= 0) { try { out.push(JSON.parse(s.slice(start, i + 1))); } catch (e) { /* objet illisible */ } start = -1; }
      }
    }
    return out;
  }
  const LEVEL_MAP = { anecdote: 'anecdote', anecdotes: 'anecdote', simple: 'simple', facile: 'simple', easy: 'simple', moyen: 'moyen', moyenne: 'moyen', intermediaire: 'moyen', medium: 'moyen', complexe: 'complexe', complex: 'complexe', avance: 'complexe', difficile: 'complexe', hard: 'complexe', brut: 'brut' };
  function clean(s, multi) {
    s = String(s || '').replace(/\r/g, '').replace(/\*\*|__/g, '').replace(/^#+\s*/gm, '');
    if (!multi) return s.replace(/\s+/g, ' ').trim();
    return s.split(/\n+/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n');
  }
  function srcFrom(x) {
    const s = x.src || x.source || {};
    const url = (typeof s === 'string' ? s : s.url) || x.source_url || x.url || '';
    const title = (s && typeof s === 'object' && s.title) || x.source_title || x.article || '';
    return { lang: (s && s.lang) || x.lang || 'fr', title: String(title).slice(0, 160), url: /^https:\/\//.test(url) ? url : '' };
  }
  function toCard(x, ctx) {
    if (!x || typeof x !== 'object') return null;
    const g = function () { for (let i = 0; i < arguments.length; i++) { const v = x[arguments[i]]; if (typeof v === 'string' && v.trim()) return v.trim(); } return ''; };
    const level = LEVEL_MAP[norm(g('niveau', 'level', 'difficulte', 'difficulty'))] || '';
    const title = clean(g('titre', 'title')).replace(/^["«\s]+|["»\s]+$/g, '').replace(/[.\s]+$/, '').slice(0, 120);
    const text = clean(g('texte', 'text', 'contenu', 'content', 'body'), true);
    if (!level || title.length < 4 || text.length < 80) return null;
    const card = {
      id: uid(), created: Date.now(),
      theme: ctx.theme ? ctx.theme.id : 'import', sub: ctx.sub ? ctx.sub.id : '',
      level, title, text: text.slice(0, 2400),
      keep: clean(g('a_retenir', 'à_retenir', 'retenir', 'takeaway', 'keep')).slice(0, 300),
      caution: clean(g('prudence', 'caution', 'avertissement', 'warning')).slice(0, 400),
      src: ctx.art ? { lang: ctx.art.lang, title: ctx.art.title, url: ctx.art.url } : srcFrom(x),
      origin: ctx.origin || 'ia', model: ctx.model || '',
      status: 'unread', saved: 0, norm: norm(title)
    };
    if (/^(aucune?|rien|n[ée]ant|none|n\/a|-|non)\.?$/i.test(card.caution)) card.caution = '';
    return card;
  }

  // ---------------------------------------------------------------- génération
  let lastStatus = { state: 'idle', at: Date.now() };
  function status(s) { lastStatus = Object.assign({ at: Date.now() }, s); emit('status', lastStatus); }

  async function plan(S, ctx) {
    const c = await unreadCounts();
    const target = clamp(+S.buffer || 16, 6, 60);
    if (!S.apiKey || S.eco) return (c.ai + c.brut) < target ? { kind: 'eco' } : { kind: 'idle', reason: 'full' };
    const focus = LEVELS.indexOf(S.focus) >= 0 ? S.focus : '';
    const mix = focus ? { [focus]: 1 } : (S.mix || DEFAULTS.mix);
    const sumW = LEVELS.reduce((a, l) => a + (+mix[l] || 0), 0);
    if (!sumW) return { kind: 'idle', reason: 'nomix' };
    const have = focus ? (c[focus] || 0) : c.ai;
    if (have >= target) return { kind: 'idle', reason: 'full' };
    const def = {}; LEVELS.forEach((l) => { def[l] = (+mix[l] || 0) / sumW * target - (c[l] || 0); });
    const ms = await mstate(); const ch = await chains(S);
    const lightM = firstUsable(ms, ch.light, S.limits.light);
    const strongM = firstUsable(ms, ch.strong, S.limits.strong);
    const lv = LIGHT_LEVELS.filter((l) => (+mix[l] || 0) > 0);
    const lightDef = lv.length ? Math.max.apply(null, lv.map((l) => def[l])) : -Infinity;
    // au démarrage, d'abord des cartes légères (plus rapides) ; ensuite on alterne selon les manques
    const wantStrong = (+mix.complexe || 0) > 0 && def.complexe >= 1 && !(ctx && ctx.noStrong) &&
      (!lv.length || !lightM || lightDef <= 0 || (c.ai >= 4 && def.complexe >= lightDef));
    if (wantStrong) {
      if (strongM) return { kind: 'strong', levels: { complexe: 2 } };
      const until = soonest(ms, ch.strong, S.limits.strong);
      if (until && until - Date.now() < 120000) return { kind: 'wait', ms: until - Date.now() + 500 };
      if (S.complexFallback === 'light' && lightM) return { kind: 'light', levels: { complexe: 2 } };
    }
    if (!lv.length) return { kind: 'idle', reason: 'strong-wait', until: soonest(ms, ch.strong, S.limits.strong) };
    if (!lightM) {
      const until = soonest(ms, ch.light, S.limits.light);
      if (until && until - Date.now() < 120000) return { kind: 'wait', ms: until - Date.now() + 500 };
      return (c.ai + c.brut) < target ? { kind: 'eco', reason: 'quota', until } : { kind: 'idle', reason: 'light-wait', until };
    }
    let want = lv.filter((l) => def[l] > 0).sort((a, b) => def[b] - def[a]).slice(0, 3);
    if (!want.length) want = lv.slice().sort((a, b) => (+mix[b] || 0) - (+mix[a] || 0)).slice(0, 2);
    const levels = {};
    for (let i = 0; i < 4; i++) { const l = want[i % want.length]; levels[l] = (levels[l] || 0) + 1; }
    return { kind: 'light', levels };
  }

  async function genAI(S, kind, levels, signal) {
    const lim = S.limits[kind === 'strong' ? 'strong' : 'light'];
    const ch = await chains(S);
    const model = firstUsable(await mstate(), kind === 'strong' ? ch.strong : ch.light, lim);
    if (!model) return { kind: 'blocked' };
    await waitTurn(model, lim, signal);
    if (signal.aborted) throw new ApiErr('aborted', 'Arrêté');
    status({ state: 'search', kind, model });
    const got = await pickArticle(S, kind === 'strong' ? 'strong' : 'light', signal);
    if (!got) return { kind: 'noarticle' };
    const theme = got.theme, sub = got.sub, art = got.art, rec = got.rec;
    const ck = chunk(got.secs, rec.next || 0, kind === 'strong' ? 11000 : 7000);
    const prompt = buildPrompt({ theme, sub, levels, previous: rec.titles || [], art: Object.assign({}, art, { text: ck.text, part: ck.label }) });
    status({ state: 'gen', model, kind, title: art.title, theme: theme.name, sub: sub.name });
    const t0 = Date.now();
    let res;
    try {
      res = await callGemini(S, model, prompt, { maxTokens: kind === 'strong' ? 8192 : 3072, temperature: 0.7, signal });
    } catch (e) {
      if (e.kind !== 'aborted' && e.kind !== 'net') await handleErr(model, e);
      throw e;
    }
    await noteCall(model, res.usage);
    const cards = parseCards(res.text).map((x) => toCard(x, { theme, sub, art, model, origin: 'ia' })).filter(Boolean);
    const added = await addCards(cards);
    rec.uses = (rec.uses || 0) + 1; rec.next = ck.next; rec.exhausted = ck.next >= ck.total; rec.at = Date.now();
    rec.theme = theme.id; rec.sub = sub.id;
    rec.titles = (rec.titles || []).concat(added.map((x) => x.title)).slice(-24);
    await saveRec(rec, got.aliasKey);
    const dt = Math.round((Date.now() - t0) / 1000);
    if (added.length) log(added.length + ' carte(s) · ' + modelName(model) + ' · ' + art.title + ' (' + dt + ' s)');
    else log('Réponse inexploitable de ' + modelName(model) + ' pour ' + art.title + (res.finish ? ' (' + res.finish + ')' : ''), 'warn');
    return { kind: 'ok', n: added.length };
  }

  async function genEco(S, signal, p) {
    status(p && p.reason === 'quota' ? { state: 'eco-quota', until: p.until || 0 } : { state: 'eco' });
    const got = await pickArticle(S, 'eco', signal);
    if (!got) return { kind: 'noarticle' };
    const theme = got.theme, sub = got.sub, art = got.art, rec = got.rec;
    const paras = [];
    got.secs.forEach((s, si) => {
      s.text.split(/\n+/).forEach((t) => {
        t = t.trim();
        if (t.length >= 220 && t.length <= 1600 && !/^[-•*·]/.test(t) && /[.!?»)]$/.test(t)) paras.push({ s, t, si });
      });
    });
    const used = new Set(); const chosen = [];
    for (const x of shuffle(paras)) { if (used.has(x.si)) continue; used.add(x.si); chosen.push(x); if (chosen.length >= 2) break; }
    const cards = chosen.map((x) => toCard({ niveau: 'brut', titre: x.s.title ? art.title + ' — ' + x.s.title : art.title, texte: cutSentences(x.t, 720) },
      { theme, sub, art, model: '', origin: 'brut' })).filter(Boolean);
    const added = await addCards(cards);
    rec.eco = (rec.eco || 0) + 1; rec.at = Date.now(); rec.theme = theme.id; rec.sub = sub.id;
    await saveRec(rec, got.aliasKey);
    if (added.length) log(added.length + ' extrait(s) Wikipédia · ' + art.title);
    return added.length ? { kind: 'ok', n: added.length } : { kind: 'noarticle' };
  }

  function withLock(fn) {
    try {
      if (G.navigator && G.navigator.locks && G.navigator.locks.request) return G.navigator.locks.request('pepites-engine', () => fn());
    } catch (e) { /* verrous indisponibles */ }
    return fn();
  }

  let running = false, ctl = null;
  async function refill(opts) {
    opts = opts || {};
    if (running) return 'busy';
    running = true; ctl = new AbortController();
    const signal = ctl.signal;
    const t0 = Date.now(); let steps = 0, errors = 0, misses = 0, strongMiss = 0, result = 'idle';
    try {
      while (!signal.aborted) {
        if (steps >= (opts.maxSteps || 40) || Date.now() - t0 > (opts.budgetMs || 20 * 60000)) { result = 'budget'; break; }
        if (G.navigator && G.navigator.onLine === false) { status({ state: 'offline' }); result = 'offline'; break; }
        const S = await getSettings(true);
        const fatal = await kvGet('fatal');
        if (fatal && S.apiKey && fatal.key === S.apiKey && !S.eco) { status({ state: 'fatal', kind: fatal.kind, message: fatal.message }); result = 'fatal'; break; }
        const p = await plan(S, { noStrong: strongMiss >= 2 });
        if (p.kind === 'idle') { status({ state: 'idle', reason: p.reason, until: p.until || 0 }); result = 'idle'; break; }
        if (p.kind === 'wait') { status({ state: 'wait', ms: p.ms }); await sleep(Math.min(p.ms, 120000), signal); continue; }
        let r = null;
        try {
          r = await withLock(() => (p.kind === 'eco' ? genEco(S, signal, p) : genAI(S, p.kind, p.levels, signal)));
        } catch (e) {
          const k = e && e.kind;
          if (k === 'aborted') { result = 'stopped'; break; }
          if (k === 'net') { status({ state: 'offline', message: e.message }); log(e.message, 'warn'); result = 'offline'; break; }
          if (k === 'key' || k === 'region') {
            const f = { kind: k, message: e.message, key: S.apiKey, at: Date.now() };
            await kvSet('fatal', f);
            status({ state: 'fatal', kind: k, message: e.message });
            log((k === 'key' ? 'Clé API refusée : ' : 'Accès refusé depuis cette région : ') + e.message, 'error');
            result = 'fatal'; break;
          }
          if (k === 'config') { status({ state: 'idle', reason: 'nothemes' }); result = 'idle'; break; }
          errors++;
          if (['quota-day', 'quota-min', 'overload', 'json', 'model'].indexOf(k) < 0) log('Erreur : ' + ((e && e.message) || e), 'warn');
          if (errors >= 5) { status({ state: 'error', message: (e && e.message) || String(e) }); result = 'error'; break; }
          if (k !== 'json' && k !== 'model' && k !== 'quota-day') await sleep(k === 'quota-min' ? 2000 : 4000, signal);
          continue;
        }
        if (!r || r.kind === 'noarticle') {
          if (p.kind === 'strong' && ++strongMiss >= 2) log('Pas d’article assez long pour une carte complexe : niveaux plus légers en attendant', 'warn');
          if (++misses >= 4) { status({ state: 'error', message: 'Aucun article exploitable trouvé : vérifie tes thèmes.' }); result = 'error'; break; }
          continue;
        }
        if (r.kind === 'blocked') { if (++misses >= 4) break; continue; }
        steps++; misses = 0; errors = Math.max(0, errors - 1);
      }
    } finally {
      running = false; ctl = null;
    }
    return result;
  }
  function stop() { if (ctl) ctl.abort(); }

  // ---------------------------------------------------------------- « terrier de lapin », import, export
  async function rabbitFrom(card) {
    if (!card || !card.src || !card.src.title || card.theme === 'import') return 0;
    const lang = card.src.lang || 'fr';
    try {
      const r = await searchTitles(lang, 'morelike:' + card.src.title, { limit: 12, minSize: 3500 });
      const list = (await kvGet('rabbit')) || [];
      const fresh = [];
      for (const t of shuffle(r.items).slice(0, 6)) {
        if (t === card.src.title || list.some((x) => x.title === t)) continue;
        if (await articleOk(lang, t, 'light')) fresh.push({ lang, title: t, theme: card.theme, sub: card.sub });
        if (fresh.length >= 4) break;
      }
      await kvSet('rabbit', fresh.concat(list).slice(0, 80));
      if (fresh.length) log('Terrier de lapin : ' + fresh.length + ' article(s) proche(s) de « ' + card.src.title + ' » ajouté(s)');
      return fresh.length;
    } catch (e) { log('Terrier de lapin : ' + e.message, 'warn'); return 0; }
  }
  async function importCards(text) {
    let v = null;
    try { v = JSON.parse(text); } catch (e) { v = parseCards(text); }
    const arr = Array.isArray(v) ? v : (v && (v.cards || v.cartes)) || [];
    const S = await getSettings(); const themes = allThemes(S);
    const out = [];
    for (const x of arr) {
      if (!x || typeof x !== 'object') continue;
      const tn = norm(x.theme_name || x.themeName || x.theme || '');
      const th = themes.find((t) => t.id === x.theme || norm(t.name) === tn) || null;
      const c = toCard(x, { theme: th, sub: null, art: null, origin: x.origin === 'ia' || x.origin === 'brut' ? x.origin : 'import', model: x.model || '' });
      if (!c) continue;
      if (!th) c.themeName = String(x.themeName || x.theme_name || x.theme || 'Importé').slice(0, 40);
      c.sub = th && x.sub && (th.subs || []).some((s) => s.id === x.sub) ? x.sub : (th && th.subs && th.subs[0] ? th.subs[0].id : '');
      if (x.status === 'seen') { c.status = 'seen'; c.seenAt = +x.seenAt || Date.now(); }
      if (x.saved) { c.saved = 1; c.savedAt = +x.savedAt || Date.now(); }
      if (typeof x.created === 'number') c.created = x.created;
      out.push(c);
    }
    const added = await addCards(out);
    log('Import : ' + added.length + ' carte(s) ajoutée(s) sur ' + arr.length);
    return { found: arr.length, valid: out.length, added: added.length };
  }
  async function exportCards(which) {
    const list = which === 'saved' ? await saved() : await cardsAll();
    return JSON.stringify({ format: 'pepites/1', app: VERSION, exported: new Date().toISOString(), cards: list }, null, 1);
  }
  async function stats() {
    const all = await cardsAll(); const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const st = { total: all.length, unread: 0, seen: 0, saved: 0, today: 0, byLevel: {}, byOrigin: {} };
    all.forEach((c) => {
      if (c.status === 'unread') st.unread++; else st.seen++;
      if (c.saved) st.saved++;
      if (c.created >= d0.getTime()) st.today++;
      st.byLevel[c.level] = (st.byLevel[c.level] || 0) + 1;
      st.byOrigin[c.origin] = (st.byOrigin[c.origin] || 0) + 1;
    });
    return st;
  }
  async function clearAll() {
    stop();
    try { (await db()).close(); } catch (e) { /* rien */ }
    dbp = null; settingsCache = null;
    await new Promise((res) => { const r = indexedDB.deleteDatabase('pepites'); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  }

  G.Pepites = {
    VERSION, LEVELS, LABEL, DEFAULTS,
    on, emit, log, getLog, status: () => lastStatus,
    getSettings, saveSettings, setKey, allThemes, activeThemes, getWeights, nudge, kvGet, kvSet,
    cards: { unread, saved, history, get: cardGet, put: cardPut, del: cardDel, markSeen, setSaved, counts: unreadCounts, all: cardsAll, add: addCards },
    refill, stop, isRunning: () => running,
    listModels, testKey, chains, mstate, mget, quotaDay, nextReset, modelName, fmtTime,
    parseCards, sections, chunk, buildPrompt, promptTemplate, toCard, classify, plan, norm,
    rabbitFrom, importCards, exportCards, stats, clearAll
  };
})(typeof self !== 'undefined' ? self : globalThis);
