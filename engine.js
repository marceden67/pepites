/* Pépites — moteur partagé entre la page et le service worker.
   1. Choisit un article Wikipédia dans tes thèmes.
   2. Demande à l'API Gemini gratuite d'en tirer des cartes, sur deux voies en parallèle :
      - cartes légères : Gemini Flash-Lite (rapide, fiable), puis Gemma 4 en relais ;
      - cartes complexes : Gemini 4 Hydrogen, puis Gemini Flash en relais.
      La « réflexion » des modèles est réglée au minimum : réponses bien plus rapides.
   3. Stocke tout sur l'appareil (IndexedDB). Sans clé ou sans quota : extraits Wikipédia bruts. */
(function (G) {
  'use strict';

  const VERSION = '1.2.0';
  const LEVELS = ['anecdote', 'simple', 'moyen', 'complexe'];
  const LIGHT_LEVELS = ['anecdote', 'simple', 'moyen'];
  const LABEL = { anecdote: 'Anecdote', simple: 'Simple', moyen: 'Moyen', complexe: 'Complexe', brut: 'Wikipédia brut' };
  const DEFAULT_LIGHT = ['gemini-3.5-flash-lite', 'gemma-4-31b-it', 'gemma-4-26b-a4b-it'];
  const DEFAULT_STRONG = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash'];
  // modèles qui ne produisent pas de texte utile ici (voix, images, vidéo, temps réel…)
  const NOT_TEXT = /tts|audio|image|imagen|veo|live|embed|aqa|robotics|computer|transcri|omni|decision|banana|lyria|learnlm|native|vision/i;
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
    focus: '',
    useFeedback: true, // tes commentaires (+ / −) sont glissés dans les consignes de l'IA
    askComment: true, // proposer un commentaire après « Plus de ça » / « Moins »
    expertise: { opera: 'expert' } // ton niveau par thème : debutant | curieux | expert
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

  // réflexion minimale : Gemma 4 et Flash-Lite acceptent « minimal » (aucune réflexion),
  // Gemini 4 Hydrogen et 3.8 Flash refusent « minimal » mais acceptent « low ».
  function thinkingFor(model) {
    const m = String(model);
    if (/^gemma-4/.test(m) || /flash-lite/.test(m) || /^gemini-3\.[1356]-flash$/.test(m)) return { thinkingLevel: 'minimal' };
    if (/^gemini-[34]/.test(m)) return { thinkingLevel: 'low' };
    return null;
  }
  function shortMsg(m) {
    m = String(m || '');
    if (/high demand|overloaded|unavailable|try again later/i.test(m)) return 'saturé chez Google';
    if (/délai dépassé|deadline/i.test(m)) return 'trop lent à répondre';
    return m.length > 120 ? m.slice(0, 117) + '…' : m;
  }
  function fmtDur(ms) { const x = Math.round(ms / 1000); return x < 90 ? x + ' s' : Math.round(x / 60) + ' min'; }
  function clip(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
  function excerpt(t) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > 140 ? t.slice(0, 140) + '…' : t; }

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

  // ---------------------------------------------------------------- retours du lecteur (« Plus de ça » / « Moins » + commentaires)
  const EXPERTISE = { debutant: 'Débutant', curieux: 'Curieux', expert: 'Expert' };
  const FB_CHIPS = {
    up: ['Passionnant', 'Bon niveau pour moi', "J'ai appris quelque chose", 'Belle histoire', 'Clair et bien écrit', 'Encore ce sujet'],
    down: ['Trop facile', 'Trop pointu', 'Jargon pas expliqué', 'Pas une vraie anecdote', 'Plat, recopié de Wikipédia', 'Sujet sans intérêt', 'Douteux ou faux', 'Trop long']
  };
  // motifs qui valent pour tous les thèmes : rappelés à l'IA même quand elle écrit sur un autre thème
  const FB_GENERAL = ['Jargon pas expliqué', 'Pas une vraie anecdote', 'Plat, recopié de Wikipédia', 'Douteux ou faux', 'Trop long', 'Belle histoire', 'Clair et bien écrit'];
  const FB_MAX = 800;
  function expertiseOf(S, themeId) { const v = ((S && S.expertise) || {})[themeId]; return EXPERTISE[v] ? v : 'curieux'; }
  function themeLabel(S, c) {
    const t = allThemes(S).find((x) => x.id === c.theme);
    if (!t) return c.themeName || '';
    const sb = (t.subs || []).find((x) => x.id === c.sub);
    return t.name + (sb ? ' › ' + sb.name : '');
  }
  const fbTime = (e) => Math.max(e.at || 0, e.upd || 0);
  async function fbList() { return (await kvGet('feedback')) || []; }
  async function fbSave(list) { await kvSet('feedback', list.slice(-FB_MAX)); emit('feedback', list.length); }
  function fbSnap(c) {
    return {
      title: clip(c.title, 160), level: c.level || '', theme: c.theme || '', sub: c.sub || '', themeName: c.themeName || '',
      model: c.model || '', origin: c.origin || '',
      src: c.src ? { title: c.src.title || '', url: c.src.url || '', lang: c.src.lang || '' } : null,
      excerpt: clip(c.text, 320)
    };
  }
  function fbLine(S, e) {
    const c = e.card || {};
    const where = [themeLabel(S, c), LABEL[c.level] ? LABEL[c.level].toLowerCase() : ''].filter(Boolean).join(', ');
    const why = (e.chips || []).map((x) => x.toLowerCase()).concat(e.text ? ['« ' + clip(e.text, 220) + ' »'] : []).join(' ; ');
    return (e.vote > 0 ? 'A aimé' : "N'a pas aimé") + ' « ' + clip(c.title, 90) + ' »' + (where ? ' (' + where + ')' : '') + (why ? ' : ' + why : '');
  }
  // Retours glissés dans la consigne : les derniers commentaires sur ce thème (même sous-thème d'abord),
  // puis les motifs généraux signalés ailleurs (jargon, fausses anecdotes…).
  async function fbForPrompt(S, theme, sub) {
    const list = (await fbList()).filter((e) => e.card && (e.text || (e.chips && e.chips.length)));
    if (!list.length || !theme) return [];
    const recent = list.slice().sort((a, b) => fbTime(b) - fbTime(a));
    const sid = sub ? sub.id : '';
    const same = recent.filter((e) => e.card.theme === theme.id).sort((a, b) => (b.card.sub === sid) - (a.card.sub === sid));
    const lines = same.slice(0, 6).map((e) => fbLine(S, e));
    const up = {}, down = {};
    recent.filter((e) => e.card.theme !== theme.id).slice(0, 60).forEach((e) => (e.chips || []).forEach((x) => {
      if (FB_GENERAL.indexOf(x) < 0) return; const m = e.vote > 0 ? up : down; m[x] = (m[x] || 0) + 1;
    }));
    const fmt = (m) => Object.keys(m).sort((a, b) => m[b] - m[a]).slice(0, 4).map((x) => x.toLowerCase() + (m[x] > 1 ? ' (×' + m[x] + ')' : '')).join(', ');
    const parts = [];
    if (Object.keys(down).length) parts.push('il a reproché : ' + fmt(down));
    if (Object.keys(up).length) parts.push('il a apprécié : ' + fmt(up));
    if (parts.length) lines.push("Sur d'autres thèmes, " + parts.join(' ; ') + '.');
    return lines;
  }
  async function fbExport(opts) {
    opts = opts || {};
    const S = await getSettings(); const since = (await kvGet('fbExportedAt')) || 0;
    let list = (await fbList()).slice().sort((a, b) => fbTime(b) - fbTime(a));
    if (opts.onlyNew) list = list.filter((e) => fbTime(e) > since);
    const d = (t) => new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const up = list.filter((e) => e.vote > 0), down = list.filter((e) => e.vote < 0);
    const L = ['Pépites ' + VERSION + ' — mes retours' + (opts.onlyNew && since ? ' depuis le ' + d(since) : '') + ' : ' + down.length + ' négatif(s), ' + up.length + ' positif(s).'];
    if (!list.length) return L.join('\n');
    const exp = allThemes(S).filter((t) => expertiseOf(S, t.id) !== 'curieux').map((t) => t.name + ' : ' + EXPERTISE[expertiseOf(S, t.id)].toLowerCase());
    L.push('Réglages : mélange ' + LEVELS.map((l) => LABEL[l].toLowerCase() + ' ' + ((S.mix || {})[l] || 0)).join(', ') +
      ' · niveau par thème : ' + (exp.length ? exp.join(', ') : 'partout « curieux »') + ' · retours utilisés par l’IA : ' + (S.useFeedback === false ? 'non' : 'oui') + '.');
    const tally = (key) => {
      const m = {};
      list.forEach((e) => { const k = key(e); if (!k) return; m[k] = m[k] || [0, 0]; m[k][e.vote > 0 ? 0 : 1]++; });
      return Object.keys(m).sort((a, b) => (m[b][0] + m[b][1]) - (m[a][0] + m[a][1])).map((k) => k + ' ' + m[k][0] + '+ / ' + m[k][1] + '−').join(' · ');
    };
    L.push('Par thème : ' + tally((e) => { const c = e.card || {}; const t = allThemes(S).find((x) => x.id === c.theme); return t ? t.name : (c.themeName || c.theme || '?'); }));
    L.push('Par niveau : ' + tally((e) => LABEL[(e.card || {}).level] || ''));
    const cc = {};
    list.forEach((e) => (e.chips || []).forEach((x) => { const k = (e.vote > 0 ? '+ ' : '− ') + x; cc[k] = (cc[k] || 0) + 1; }));
    const top = Object.keys(cc).sort((a, b) => cc[b] - cc[a]).slice(0, 8);
    if (top.length) L.push('Motifs : ' + top.map((k) => k + ' ×' + cc[k]).join(' · '));
    const block = (title, arr) => {
      if (!arr.length) return;
      L.push('', '== ' + title + ' ==');
      arr.forEach((e, i) => {
        const c = e.card || {};
        L.push((i + 1) + '. « ' + c.title + ' » — ' + [themeLabel(S, c), LABEL[c.level] || c.level, c.model ? modelName(c.model) : (c.origin === 'brut' ? 'extrait brut' : '')].filter(Boolean).join(' · ') + ' — ' + d(fbTime(e)));
        if (e.chips && e.chips.length) L.push('   Motifs : ' + e.chips.join(', '));
        if (e.text) L.push('   Commentaire : ' + clip(e.text, 600));
        if (c.excerpt) L.push('   Début : ' + c.excerpt);
        if (c.src && c.src.title) L.push('   Source : ' + c.src.title + (c.src.lang === 'en' ? ' (Wikipédia en anglais)' : ''));
      });
    };
    block('NÉGATIFS (« Moins »)', down);
    block('POSITIFS (« Plus de ça »)', up);
    return L.join('\n');
  }
  const feedback = {
    chips: FB_CHIPS,
    async all() { return (await fbList()).slice().sort((a, b) => fbTime(b) - fbTime(a)); },
    async get(id) { return (await fbList()).find((x) => x.id === id) || null; },
    // un seul avis par carte ; revoter dans le même sens garde le commentaire, changer de sens le remet à zéro
    async vote(card, v) {
      v = v > 0 ? 1 : -1;
      const list = await fbList(); const i = list.findIndex((x) => x.id === card.id);
      const prev = i >= 0 ? list[i] : null;
      const e = prev && prev.vote === v ? Object.assign({}, prev, { card: fbSnap(card) })
        : { id: card.id, vote: v, chips: [], text: '', at: Date.now(), card: fbSnap(card) };
      if (i >= 0) list.splice(i, 1);
      list.push(e);
      await fbSave(list);
      return { entry: e, changed: !prev || prev.vote !== v, previous: prev ? prev.vote : 0 };
    },
    async note(id, o) {
      const list = await fbList(); const e = list.find((x) => x.id === id);
      if (!e) return null;
      const allowed = e.vote > 0 ? FB_CHIPS.up : FB_CHIPS.down;
      const chips = ((o && o.chips) || []).filter((x) => allowed.indexOf(x) >= 0);
      const text = String((o && o.text) || '').trim().slice(0, 600);
      if (chips.join('|') === (e.chips || []).join('|') && text === (e.text || '')) return e;
      e.chips = chips; e.text = text; e.upd = Date.now();
      await fbSave(list);
      return e;
    },
    async remove(id) {
      const list = await fbList(); const i = list.findIndex((x) => x.id === id);
      if (i < 0) return null;
      const e = list.splice(i, 1)[0]; await fbSave(list); return e;
    },
    async clear() { await kvSet('feedback', []); await kvSet('fbExportedAt', 0); emit('feedback', 0); },
    async stats() {
      const list = await fbList(); const since = (await kvGet('fbExportedAt')) || 0;
      return {
        total: list.length, up: list.filter((x) => x.vote > 0).length, down: list.filter((x) => x.vote < 0).length,
        commented: list.filter((x) => x.text || (x.chips && x.chips.length)).length,
        fresh: list.filter((x) => fbTime(x) > since).length, since
      };
    },
    async markExported() { await kvSet('fbExportedAt', Date.now()); emit('feedback', -1); },
    exportText: fbExport,
    forPrompt: fbForPrompt
  };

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
    if (s.day !== day) { s.day = day; s.n = 0; s.tok = 0; s.bad = ''; s.over = 0; }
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
      const text = names.filter((n) => !NOT_TEXT.test(n));
      light = light.concat(
        text.filter((n) => /flash-lite/.test(n)).sort((a, b) => verKey(b) - verKey(a)),
        text.filter((n) => /^gemma-4/.test(n) && sizeKey(n) >= 20).sort((a, b) => sizeKey(b) - sizeKey(a)));
      strong = strong.concat(
        text.filter((n) => /hydrogen/.test(n)),
        text.filter((n) => /^gemini-[\d.]+-flash$/.test(n)).sort((a, b) => verKey(b) - verKey(a)));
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
    if (status === 400 && /thinking/i.test(msg)) return new ApiErr('thinking', msg);
    if (/API[ _]key|API_KEY_INVALID|UNAUTHENTICATED|has not been used in project|SERVICE_DISABLED|API has not been enabled/i.test(msg + ' ' + st + ' ' + reasons) || status === 401) return new ApiErr('key', msg);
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
    const think = st.noThink ? null : thinkingFor(model);
    if (think) cfg.thinkingConfig = think;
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
    if (!failed) { s.n++; s.tok += (usage && usage.totalTokenCount) || 0; s.over = 0; }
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
    } else if (e.kind === 'overload' || e.kind === 'empty') {
      // saturation chez Google : pause croissante (20 s, 40 s, 80 s… jusqu'à 10 min), le modèle suivant prend le relais
      s.over = Math.min((s.over || 0) + 1, 8);
      const base = e.kind === 'empty' ? 15000 : (e.retryMs || 20000);
      const w = Math.round(Math.min(600000, base * Math.pow(2, s.over - 1)) * (0.8 + Math.random() * 0.4));
      s.blockedUntil = Date.now() + w;
      log(modelName(model) + (e.kind === 'empty' ? ' : réponse vide' : ' : ' + shortMsg(e.message)) + ' — pause ' + fmtDur(w), 'warn');
    } else if (e.kind === 'model') {
      s.bad = String(e.message).slice(0, 200);
      log('Modèle ' + model + ' indisponible : ' + e.message, 'warn');
    } else if (e.kind === 'json' || e.kind === 'thinking') {
      const flag = e.kind === 'json' ? 'noJson' : 'noThink';
      if (s[flag]) {
        // déjà renvoyé sans ce réglage et toujours refusé : on met ce modèle de côté
        s.blockedUntil = Date.now() + 600000;
        log(modelName(model) + ' : demande refusée (' + shortMsg(e.message) + ') — mis de côté 10 min', 'warn');
      } else {
        s[flag] = true;
        log(modelName(model) + (e.kind === 'json' ? ' : réponse en JSON libre (format strict refusé)' : ' : réglage de réflexion refusé, envoi sans ce réglage'));
      }
    } else if (e.kind === 'other') {
      s.blockedUntil = Date.now() + 120000;
      log(modelName(model) + ' : ' + shortMsg(e.message) + ' — mis de côté 2 min', 'warn');
    }
    await kvSet('mstate', ms);
  }
  async function waitTurn(model, lim, signal, say) {
    const s = mget(await mstate(), model);
    const gap = 60000 / Math.max(1, +lim.rpm || 1);
    const wait = (s.last || 0) + gap - Date.now();
    if (wait > 0) { (say || status)({ state: 'wait', reason: 'rpm', ms: wait, model }); await sleep(Math.min(wait, 70000), signal); }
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
    for (let attempt = 0; m && attempt < 3 && !(live && live.ok); attempt++) {
      try {
        const r = await callGemini(S, m, 'Réponds uniquement par le mot OK.', { json: false, maxTokens: 256, temperature: 0, timeout: 60000 });
        await noteCall(m, r.usage);
        live = { ok: true, model: m, text: r.text.trim().slice(0, 40) };
      } catch (e) {
        if (e.kind === 'key' || e.kind === 'region' || e.kind === 'net') throw e;
        live = { ok: false, model: m, kind: e.kind, message: e.message };
        if (e.kind === 'thinking' || e.kind === 'json') { await handleErr(m, e); continue; }
        if (e.kind === 'overload' && attempt === 0) { await sleep(2000); continue; }
        await handleErr(m, e);
        break;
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
    if (!r.ok) throw new ApiErr('wiki', 'Wikipédia a répondu ' + r.status);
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
    anecdote: "anecdote : un fait surprenant ou une petite histoire vraie racontée dans le texte : une découverte, une erreur, un record, une coïncidence, le destin d'une personne… Jamais la description d'un mécanisme technique. Rien à « comprendre », juste à savourer. 45 à 75 mots.",
    simple: 'simple : une seule idée claire, avec un exemple concret tiré du texte, compréhensible sans aucune connaissance préalable. 60 à 95 mots.',
    moyen: "moyen : une idée qui demande un peu de contexte : ce que c'est, pourquoi c'est ainsi, et une limite ou une nuance présente dans le texte. 90 à 140 mots.",
    complexe: 'complexe : une notion qui se construit en plusieurs étapes (constat, mécanisme, puis nuance, débat ou critique présents dans le texte), en expliquant au passage le vocabulaire technique. 140 à 200 mots.'
  };
  // Lecteur expert du domaine : les niveaux règlent la longueur et la profondeur, jamais un retour aux bases.
  const LEVEL_DEF_EXPERT = {
    anecdote: "anecdote : un fait surprenant ou une petite histoire vraie racontée dans le texte, de préférence peu connue même des professionnels du domaine. Jamais une définition. 45 à 75 mots.",
    simple: 'simple : une seule idée précise et peu connue, avec un exemple concret tiré du texte, dite simplement mais sans rappeler les bases du domaine. 60 à 95 mots.',
    moyen: "moyen : une idée qui demande du contexte : ce que c'est, pourquoi c'est ainsi, et une nuance présente dans le texte, au niveau d'un praticien. 90 à 140 mots.",
    complexe: "complexe : une notion approfondie qui se construit en plusieurs étapes (constat, mécanisme, puis nuance, débat ou critique présents dans le texte), au niveau d'un spécialiste. 140 à 200 mots."
  };
  function readerLine(exp, theme) {
    const de = theme ? 'du domaine « ' + theme.name + ' »' : 'de ce sujet';
    const le = theme ? 'le domaine « ' + theme.name + ' »' : 'ce sujet';
    if (exp === 'expert') return 'Le lecteur est un professionnel ' + de + '. Quel que soit le niveau, ne lui explique jamais les bases : définitions, catégories, vocabulaire courant, faits connus de tout praticien. Cherche dans le texte ce qu\'un praticien expérimenté ignore souvent ou aimera redécouvrir : histoire précise, coulisses, cas particuliers, chiffres, débats. Si le texte ne contient que des généralités, écris moins de cartes.';
    if (exp === 'debutant') return 'Le lecteur découvre ' + le + " : pars de ce qu'il connaît dans la vie courante et explique chaque terme technique avec des mots simples, une comparaison ou un exemple.";
    return 'Le lecteur est curieux et cultivé, mais pas spécialiste ' + de + '.';
  }
  function buildPrompt(o) {
    const lv = LEVELS.filter((l) => o.levels[l] > 0);
    const wanted = lv.map((l) => o.levels[l] + ' carte' + (o.levels[l] > 1 ? 's' : '') + ' de niveau « ' + l + ' »').join(', ');
    const prev = (o.previous || []).slice(-12);
    const exp = EXPERTISE[o.expertise] ? o.expertise : 'curieux';
    const defs = exp === 'expert' ? LEVEL_DEF_EXPERT : LEVEL_DEF;
    const fb = (o.feedback || []).filter(Boolean);
    const L = [];
    L.push("Tu écris des « cartes de savoir » en français pour une appli de lecture rapide (dans l'esprit de Deepstash).");
    L.push('À partir du texte ci-dessous, écris exactement : ' + wanted + '.');
    L.push('');
    L.push('Lecteur : ' + readerLine(exp, o.theme));
    if (fb.length) {
      L.push('');
      L.push('Retours du lecteur sur des cartes déjà lues (tiens-en compte pour le niveau, le ton et le choix des idées, sans jamais les mentionner) :');
      fb.forEach((x) => L.push('- ' + x));
    }
    L.push('');
    L.push('Niveaux :');
    lv.forEach((l) => L.push('- ' + defs[l]));
    L.push('');
    L.push('Règles impératives :');
    L.push("1. N'utilise QUE les informations du texte. N'ajoute aucun fait, nom, date, chiffre ou citation absent du texte. Si la matière manque, écris moins de cartes plutôt que d'inventer.");
    L.push('2. Pas de citation entre guillemets, sauf une phrase recopiée mot pour mot du texte.');
    L.push('3. "titre" : accrocheur mais honnête, 4 à 12 mots ; il annonce l\'idée, pas seulement le nom du sujet. Pas de point final.');
    L.push('4. "texte" : phrases courtes, vivantes et précises ; 1 à 3 paragraphes séparés par une ligne vide. Pas de listes, pas d\'émojis, pas de markdown. Ne parle ni « du texte », ni « de l\'article », ni de Wikipédia. Raconte et explique avec tes mots : ne paraphrase pas le texte phrase par phrase.');
    L.push('5. Explique en quelques mots tout terme technique, nom savant (molécule, maladie, concept) ou nom propre peu connu dès sa première apparition' +
      (exp === 'expert' && o.theme ? ', sauf le vocabulaire courant du domaine « ' + o.theme.name + ' »' : '') + ". Si une idée exige trop de prérequis pour tenir dans une carte, choisis-en une autre.");
    L.push('6. "a_retenir" : une phrase de 8 à 20 mots qui condense l\'idée.');
    L.push('7. "prudence" : si le texte signale un doute, une controverse, une légende ou un résultat contesté sur ce point, résume-le en une phrase ; sinon "".');
    L.push('8. Chaque carte porte sur une idée différente' + (prev.length ? ', et différente des cartes déjà écrites sur ce sujet : ' + prev.map((t) => '« ' + t + ' »').join(' ; ') : '') + '.');
    L.push('9. Écris en français, même si le texte est dans une autre langue.');
    if (o.theme) L.push('10. Le lecteur suit le thème « ' + o.theme.name + (o.sub ? ' › ' + o.sub.name : '') + " » : privilégie les idées liées à ce thème quand le texte s'y prête, sans inventer de lien.");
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
  // Corrige les défauts de JSON fréquents chez les modèles : retours à la ligne bruts dans les textes, virgules finales.
  function sanitizeJson(s) {
    let out = '', inStr = false, esc = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (esc) { out += c; esc = false; continue; }
        if (c === '\\') { out += c; esc = true; continue; }
        if (c === '"') { inStr = false; out += c; continue; }
        if (c === '\n') { out += '\\n'; continue; }
        if (c === '\r') continue;
        if (c === '\t') { out += '\\t'; continue; }
        out += c; continue;
      }
      if (c === '"') inStr = true;
      out += c;
    }
    return out.replace(/,\s*([\]}])/g, '$1');
  }
  function matchBracket(s, i) {
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') { depth--; if (depth === 0) return j; }
    }
    return -1;
  }
  function unwrap(v) {
    if (Array.isArray(v)) return v.filter((x) => x && typeof x === 'object');
    if (!v || typeof v !== 'object') return [];
    for (const k of ['cartes', 'cards', 'items', 'data', 'resultats', 'results']) if (Array.isArray(v[k])) return v[k];
    for (const k of Object.keys(v)) if (Array.isArray(v[k]) && v[k].some((x) => x && typeof x === 'object')) return v[k];
    return (v.titre || v.title) ? [v] : [];
  }
  function recoverObjects(s) {
    const out = []; let depth = 0, start = -1, inStr = false, esc = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') { inStr = true; continue; }
      if (c === '{') { if (depth === 0) start = i; depth++; } else if (c === '}' && depth > 0) {
        depth--;
        if (depth === 0 && start >= 0) { try { out.push(JSON.parse(s.slice(start, i + 1))); } catch (e) { /* objet illisible */ } start = -1; }
      }
    }
    return out;
  }
  function parseCards(raw) {
    const s0 = String(raw || '').trim();
    if (!s0) return [];
    const cands = [s0, s0.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')];
    let m;
    const fence = /```(?:json)?\s*([\s\S]*?)```/gi;
    while ((m = fence.exec(s0))) cands.push(m[1]);
    // tableaux « [{ … }] » repérés dans le texte, du dernier au premier (un préambule bavard est ignoré)
    const starts = []; const re = /\[\s*\{/g;
    while ((m = re.exec(s0))) starts.push(m.index);
    for (let i = starts.length - 1; i >= 0; i--) { const end = matchBracket(s0, starts[i]); if (end > 0) cands.push(s0.slice(starts[i], end + 1)); }
    for (const c of cands) {
      const t = c.trim(); if (!t) continue;
      for (const u of [t, sanitizeJson(t)]) { try { const v = unwrap(JSON.parse(u)); if (v.length) return v; } catch (e) { /* suivant */ } }
    }
    // réponse tronquée : on récupère chaque carte complète, à partir de la première qui ressemble à une carte
    const k = s0.search(/\{\s*"(niveau|level|titre|title)"/);
    return recoverObjects(sanitizeJson(k >= 0 ? s0.slice(k) : s0));
  }
  const LEVEL_MAP = { anecdote: 'anecdote', anecdotes: 'anecdote', simple: 'simple', facile: 'simple', easy: 'simple', moyen: 'moyen', moyenne: 'moyen', intermediaire: 'moyen', medium: 'moyen', complexe: 'complexe', complex: 'complexe', avance: 'complexe', difficile: 'complexe', hard: 'complexe', brut: 'brut' };
  function fuzzyLevel(n) {
    if (!n) return '';
    if (/anecdot/.test(n)) return 'anecdote';
    if (/simpl|facil|easy|basi/.test(n)) return 'simple';
    if (/moy|interm|medium/.test(n)) return 'moyen';
    if (/compl|avanc|diffic|expert|hard/.test(n)) return 'complexe';
    return '';
  }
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
    const lvRaw = norm(g('niveau', 'level', 'difficulte', 'difficulty', 'niveau_de_difficulte'));
    const level = LEVEL_MAP[lvRaw] || fuzzyLevel(lvRaw) || ctx.fallbackLevel || '';
    const title = clean(g('titre', 'title', 'nom', 'heading')).replace(/^["«\s]+|["»\s]+$/g, '').replace(/[.\s]+$/, '').slice(0, 120);
    const text = clean(g('texte', 'text', 'contenu', 'content', 'body', 'corps', 'description'), true);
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

  // ---------------------------------------------------------------- génération (deux voies en parallèle)
  const laneStatus = { light: { state: 'idle', lane: 'light', at: Date.now() }, strong: { state: 'idle', lane: 'strong', at: Date.now() } };
  function status(s) {
    const lane = s.lane === 'strong' ? 'strong' : 'light';
    laneStatus[lane] = Object.assign({ at: Date.now() }, s, { lane });
    emit('status', laneStatus[lane]);
  }
  function dailyBlocked(ms, chain, lim) {
    const reset = nextReset();
    return chain.length > 0 && chain.every((m) => { const x = mget(ms, m); return x.bad || x.n >= (+lim.rpd || 1) || (x.blockedUntil || 0) >= reset - 3600000; });
  }

  async function plan(S, ctx) {
    const lane = (ctx && ctx.lane) || 'light';
    const c = await unreadCounts();
    const target = clamp(+S.buffer || 16, 6, 60);
    if (!S.apiKey || S.eco) {
      if (lane !== 'light') return { kind: 'idle', reason: 'full' };
      return (c.ai + c.brut) < target ? { kind: 'eco' } : { kind: 'idle', reason: 'full' };
    }
    const focus = LEVELS.indexOf(S.focus) >= 0 ? S.focus : '';
    const mix = focus ? { [focus]: 1 } : (S.mix || DEFAULTS.mix);
    const sumW = LEVELS.reduce((a, l) => a + (+mix[l] || 0), 0);
    if (!sumW) return { kind: 'idle', reason: 'nomix' };
    const share = (l) => (+mix[l] || 0) / sumW * target;
    const ms = await mstate(); const ch = await chains(S);
    const lightM = firstUsable(ms, ch.light, S.limits.light);
    const strongM = firstUsable(ms, ch.strong, S.limits.strong);
    const lv = LIGHT_LEVELS.filter((l) => (+mix[l] || 0) > 0);

    if (lane === 'strong') {
      if (!((+mix.complexe || 0) > 0) || (ctx && ctx.noStrong)) return { kind: 'idle', reason: 'full' };
      if (share('complexe') - (c.complexe || 0) < 1) return { kind: 'idle', reason: 'full' };
      if (strongM) return { kind: 'strong', levels: { complexe: 2 } };
      const until = soonest(ms, ch.strong, S.limits.strong);
      if (until && until - Date.now() < 120000) return { kind: 'wait', ms: until - Date.now() + 500 };
      if (S.complexFallback === 'light' && lightM) return { kind: 'light', levels: { complexe: 2 } };
      return { kind: 'idle', reason: 'strong-wait', until };
    }

    // voie légère : anecdotes, simples, moyennes
    if (!lv.length) return { kind: 'idle', reason: 'full' };
    const strongStuck = (+mix.complexe || 0) > 0 && !strongM && S.complexFallback !== 'light';
    const lightTarget = strongStuck ? target : lv.reduce((a, l) => a + share(l), 0);
    const lightHave = lv.reduce((a, l) => a + (c[l] || 0), 0);
    if (lightHave >= lightTarget - 0.5) return { kind: 'idle', reason: 'full' };
    if (!lightM) {
      const until = soonest(ms, ch.light, S.limits.light);
      if (until && until - Date.now() < 120000) return { kind: 'wait', ms: until - Date.now() + 500 };
      const reason = dailyBlocked(ms, ch.light, S.limits.light) ? 'quota' : 'busy';
      return (c.ai + c.brut) < target ? { kind: 'eco', reason, until } : { kind: 'idle', reason: reason === 'quota' ? 'light-wait' : 'light-busy', until };
    }
    const def = {}; lv.forEach((l) => { def[l] = share(l) - (c[l] || 0); });
    let want = lv.filter((l) => def[l] > 0).sort((a, b) => def[b] - def[a]).slice(0, 3);
    if (!want.length) want = lv.slice().sort((a, b) => (+mix[b] || 0) - (+mix[a] || 0)).slice(0, 2);
    const levels = {};
    for (let i = 0; i < 4; i++) { const l = want[i % want.length]; levels[l] = (levels[l] || 0) + 1; }
    return { kind: 'light', levels };
  }

  async function genAI(S, kind, levels, signal, say) {
    const lim = S.limits[kind === 'strong' ? 'strong' : 'light'];
    const ch = await chains(S);
    const model = firstUsable(await mstate(), kind === 'strong' ? ch.strong : ch.light, lim);
    if (!model) return { kind: 'blocked' };
    await waitTurn(model, lim, signal, say);
    if (signal.aborted) throw new ApiErr('aborted', 'Arrêté');
    say({ state: 'search', kind, model });
    const got = await pickArticle(S, kind === 'strong' ? 'strong' : 'light', signal);
    if (!got) return { kind: 'noarticle' };
    const theme = got.theme, sub = got.sub, art = got.art, rec = got.rec;
    const ck = chunk(got.secs, rec.next || 0, kind === 'strong' ? 10000 : 6000);
    const fb = S.useFeedback === false ? [] : await fbForPrompt(S, theme, sub);
    const prompt = buildPrompt({ theme, sub, levels, previous: rec.titles || [], expertise: expertiseOf(S, theme.id), feedback: fb,
      art: Object.assign({}, art, { text: ck.text, part: ck.label }) });
    const wanted = []; LEVELS.forEach((l) => { for (let i = 0; i < (levels[l] || 0); i++) wanted.push(l); });
    say({ state: 'gen', model, kind, title: art.title, theme: theme.name, sub: sub.name });
    const t0 = Date.now();
    let res = null;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await callGemini(S, model, prompt, { maxTokens: kind === 'strong' ? 12288 : 6144, temperature: 0.7, signal, timeout: kind === 'strong' ? 150000 : 90000 });
        break;
      } catch (e) {
        if (e.kind === 'aborted' || e.kind === 'net') throw e;
        // réglage refusé (JSON strict ou réflexion) : on renvoie aussitôt la même demande sans ce réglage
        if ((e.kind === 'thinking' || e.kind === 'json') && attempt < 2) { await handleErr(model, e); continue; }
        // saturation passagère : un second essai 2 s plus tard passe souvent
        if (e.kind === 'overload' && attempt === 0 && !/délai/i.test(e.message)) {
          await sleep(1500 + Math.random() * 1500, signal);
          if (signal.aborted) throw new ApiErr('aborted', 'Arrêté');
          continue;
        }
        await handleErr(model, e);
        throw e;
      }
    }
    await noteCall(model, res.usage);
    const cards = parseCards(res.text).map((x, i) => toCard(x, { theme, sub, art, model, origin: 'ia', fallbackLevel: wanted[i] || wanted[0] })).filter(Boolean);
    const added = await addCards(cards);
    rec.uses = (rec.uses || 0) + 1; rec.next = ck.next; rec.exhausted = ck.next >= ck.total; rec.at = Date.now();
    rec.theme = theme.id; rec.sub = sub.id;
    rec.titles = (rec.titles || []).concat(added.map((x) => x.title)).slice(-24);
    await saveRec(rec, got.aliasKey);
    const dt = Math.round((Date.now() - t0) / 1000);
    if (added.length) {
      log(added.length + ' carte(s) · ' + modelName(model) + ' · ' + art.title + ' (' + dt + ' s)' + (res.finish === 'MAX_TOKENS' ? ' — réponse coupée' : ''));
    } else {
      log('Réponse illisible de ' + modelName(model) + ' pour ' + art.title + ' (' + (res.finish || '?') + ') : « ' + excerpt(res.text) + ' »', 'warn');
      await kvSet('lastRaw', { at: Date.now(), model, finish: res.finish || '', title: art.title, text: String(res.text || '').slice(0, 6000) });
    }
    return { kind: 'ok', n: added.length };
  }

  async function genEco(S, signal, p, say) {
    say(p && p.reason === 'quota' ? { state: 'eco-quota', until: p.until || 0 } : p && p.reason === 'busy' ? { state: 'eco-busy', until: p.until || 0 } : { state: 'eco' });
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

  function withLock(lane, fn) {
    try {
      if (G.navigator && G.navigator.locks && G.navigator.locks.request) return G.navigator.locks.request('pepites-' + lane, () => fn());
    } catch (e) { /* verrous indisponibles */ }
    return fn();
  }

  const lanes = { light: { running: false, ctl: null }, strong: { running: false, ctl: null } };
  const RELAY = ['quota-day', 'quota-min', 'overload', 'empty', 'json', 'thinking', 'model'];
  async function runLane(lane, opts) {
    const L = lanes[lane];
    if (L.running) return 'busy';
    L.running = true; L.ctl = new AbortController();
    const signal = L.ctl.signal;
    const say = (x) => status(Object.assign({}, x, { lane }));
    const t0 = Date.now(); let steps = 0, errors = 0, misses = 0, netErr = 0, result = 'idle';
    try {
      while (!signal.aborted) {
        if (steps >= (opts.maxSteps || 40) || Date.now() - t0 > (opts.budgetMs || 20 * 60000)) { result = 'budget'; break; }
        if (G.navigator && G.navigator.onLine === false) { say({ state: 'offline' }); result = 'offline'; break; }
        const S = await getSettings(true);
        const fatal = await kvGet('fatal');
        if (fatal && S.apiKey && fatal.key === S.apiKey && !S.eco) { say({ state: 'fatal', kind: fatal.kind, message: fatal.message }); result = 'fatal'; break; }
        const p = await plan(S, { lane, noStrong: lane === 'strong' && misses >= 2 });
        if (p.kind === 'idle') { say({ state: 'idle', reason: p.reason, until: p.until || 0 }); result = 'idle'; break; }
        if (p.kind === 'wait') { say({ state: 'wait', reason: 'busy', ms: p.ms }); await sleep(Math.min(p.ms, 120000), signal); continue; }
        let r = null;
        try {
          r = await withLock(lane, () => (p.kind === 'eco' ? genEco(S, signal, p, say) : genAI(S, p.kind, p.levels, signal, say)));
        } catch (e) {
          const k = e && e.kind;
          if (k === 'aborted') { result = 'stopped'; break; }
          if (k === 'net') {
            // coupure passagère (téléphone en veille, changement de réseau…) : on réessaie avant d'abandonner
            netErr++;
            log(e.message + (netErr < 3 ? ' — nouvel essai dans 10 s' : ''), 'warn');
            if (netErr >= 3) { say({ state: 'offline', message: e.message }); result = 'offline'; break; }
            await sleep(10000, signal); continue;
          }
          if (k === 'key' || k === 'region') {
            const f = { kind: k, message: e.message, key: S.apiKey, at: Date.now() };
            await kvSet('fatal', f);
            say({ state: 'fatal', kind: k, message: e.message });
            log((k === 'key' ? 'Clé API refusée : ' : 'Accès refusé depuis cette région : ') + e.message, 'error');
            result = 'fatal'; break;
          }
          if (k === 'config') { say({ state: 'idle', reason: 'nothemes' }); result = 'idle'; break; }
          if (RELAY.indexOf(k) >= 0) continue; // le modèle suivant prend le relais aussitôt
          errors++;
          log('Erreur : ' + ((e && e.message) || e), 'warn');
          if (errors >= 5) { say({ state: 'error', message: (e && e.message) || String(e) }); result = 'error'; break; }
          await sleep(k === 'wiki' ? 15000 : 4000, signal);
          continue;
        }
        netErr = 0;
        if (!r || r.kind === 'noarticle' || r.kind === 'blocked') {
          if (++misses >= 4) {
            if (lane === 'light' && r && r.kind === 'noarticle') say({ state: 'error', message: 'Aucun article exploitable trouvé : vérifie tes thèmes.' });
            result = 'idle'; break;
          }
          continue;
        }
        steps++; misses = 0; errors = Math.max(0, errors - 1);
      }
    } finally {
      L.running = false; L.ctl = null;
    }
    return result;
  }
  async function refill(opts) {
    opts = opts || {};
    const rs = await Promise.all([runLane('light', opts), runLane('strong', opts)]);
    if (rs.indexOf('fatal') >= 0) return 'fatal';
    if (rs.indexOf('offline') >= 0) return 'offline';
    if (rs[0] === 'busy' && rs[1] === 'busy') return 'busy';
    return rs[0] === 'busy' ? rs[1] : rs[0];
  }
  function stop() { Object.keys(lanes).forEach((k) => { if (lanes[k].ctl) lanes[k].ctl.abort(); }); }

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
    on, emit, log, getLog, status: () => laneStatus.light, statuses: () => laneStatus,
    getSettings, saveSettings, setKey, allThemes, activeThemes, getWeights, nudge, kvGet, kvSet,
    cards: { unread, saved, history, get: cardGet, put: cardPut, del: cardDel, markSeen, setSaved, counts: unreadCounts, all: cardsAll, add: addCards },
    refill, stop, isRunning: () => lanes.light.running || lanes.strong.running,
    listModels, testKey, chains, mstate, mget, quotaDay, nextReset, modelName, fmtTime,
    parseCards, sections, chunk, buildPrompt, promptTemplate, toCard, classify, plan, norm, thinkingFor,
    feedback, EXPERTISE, expertiseOf,
    rabbitFrom, importCards, exportCards, stats, clearAll
  };
})(typeof self !== 'undefined' ? self : globalThis);
