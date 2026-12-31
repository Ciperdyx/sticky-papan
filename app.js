'use strict';
const FIXED = [['idea', 'IDEA', '#F5C542'], ['do', 'DO', '#F4808A'], ['plan', 'PLAN', '#6FB5F5'], ['delegate', 'DELEGATE', '#C3A0F5'], ['deleted', 'DELETED', '#A9B5C0'], ['done', 'DONE', '#5CCF98']];
// PERSONAL has the same boxes with a "p" in front of the key; the plain keys, used before areas existed, are BISNES.
// A panel in PERSONAL has " p" after its colour.
const AREAS = [['', 'BISNES', '#FF9F5A'], ['p', 'PERSONAL', '#4FC3D9']];
const ALL = AREAS.flatMap(a => FIXED.map(b => a[0] + b[0]));
const kind = k => FIXED.some(b => b[0] === k) ? k : ALL.includes(k) ? k.slice(1) : 'own';
const PANEL_COLORS = [['#FF9F5A', 'Oren'], ['#F5C542', 'Kuning'], ['#5CCF98', 'Hijau'], ['#4FC3D9', 'Biru laut'], ['#6FB5F5', 'Biru'], ['#C3A0F5', 'Ungu'], ['#F07AB4', 'Merah jambu'], ['#F4808A', 'Merah']];
const DO_LIMIT = 3, KEEP_DAYS = 7, PANEL_LIMIT = 8;
const URLS = /(https?:\/\/|www\.)[^\s<>"]+/gi;
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const pad = n => String(n).padStart(2, '0');
const day = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const stamp = (d = new Date()) => day(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

// ---- storage: notes in localStorage, pictures in IndexedDB ----
let S = { link: null, since: 0, server: [], last: 0, notes: [] };
try { S = Object.assign(S, JSON.parse(localStorage.getItem('sticky') || '{}')); } catch (e) { localStorage.setItem('sticky-rosak', localStorage.getItem('sticky')); }
function save() {
  try { localStorage.setItem('sticky', JSON.stringify(S)); return true; }
  catch (e) { toast('Storan phone penuh. Nota ini belum disimpan.'); return false; }
}
const db = new Promise((ok, no) => {
  const r = indexedDB.open('sticky', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('img');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const idb = (mode, f) => db.then(d => new Promise((ok, no) => { const t = d.transaction('img', mode), r = f(t.objectStore('img')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }));
const urls = new Map();
async function picUrl(name) {
  if (urls.has(name)) return urls.get(name);
  const v = await idb('readonly', s => s.get(name)).catch(() => null);
  if (!v) return null;
  const u = URL.createObjectURL(new Blob([v.bytes], { type: v.mime }));
  urls.set(name, u);
  return u;
}

// ---- notes ----
const live = () => S.notes.filter(n => !n.gone && n.box !== 'panel');
// The user's own panels are records with box "panel" (title = name, body = colour), so they sync like notes.
let area = localStorage.getItem('sticky-kawasan') === 'p' ? 'p' : '';
const TARGET = 'target'; // the panel with this id comes first and is shown large
const inPersonal = p => / p$/.test(p.body || '');
const colorOf = p => (/^(#[0-9a-f]{6})( p)?$/i.exec(p.body) || [0, PANEL_COLORS[0][0]])[1];
const areaOf = k => (kind(k) === 'own' ? S.notes.some(p => p.id === k && !p.gone && p.box === 'panel' && inPersonal(p)) : k !== kind(k)) ? 'p' : '';
const areaName = a => AREAS.find(x => x[0] === a)[1];
const panels = (a = area) => S.notes.filter(n => !n.gone && n.box === 'panel' && inPersonal(n) === (a === 'p')).sort((x, y) => x.pos - y.pos || (x.id < y.id ? -1 : 1));
const boxes = (a = area) => {
  const own = FIXED.map(([k, name, c]) => [a + k, name, c]);
  const mine = panels(a).map(p => [p.id, p.title, colorOf(p)]), top = p => p[0] === TARGET;
  return [...mine.filter(top), ...own.slice(0, 4), ...mine.filter(p => !top(p)), ...own.slice(4)];
};
// A note whose panel is gone, or has not arrived yet, shows in IDEA.
const boxOf = n => ALL.includes(n.box) || S.notes.some(p => p.id === n.box && !p.gone && p.box === 'panel') ? n.box : 'idea';
const boxName = n => { const k = boxOf(n), a = areaOf(k); return boxes(a).find(b => b[0] === k)[1] + ' ' + areaName(a); };
const inBox = b => live().filter(n => boxOf(n) === b).sort(kind(b) === 'done' ? (x, y) => (y.doneAt || '').localeCompare(x.doneAt || '') : (x, y) => x.pos - y.pos);
const find = id => S.notes.find(n => n.id === id);
const heading = n => (n.title || '').trim() || (n.body || '').split('\n').map(s => s.trim()).find(Boolean) || (n.images.length ? 'Gambar' : 'Nota');
const links = t => [...new Set((t.match(URLS) || []).map(u => u.replace(/[.,);!?]+$/, '')))];
function touch(n) { n.updatedAt = Math.max(Date.now(), (n.updatedAt || 0) + 1); }
function changed(n) { touch(n); save(); render(); syncSoon(); }
const topPos = b => { const l = inBox(b); return l.length ? Math.min(...l.map(n => n.pos)) - 1 : 0; };
const endPos = b => { const l = inBox(b); return l.length ? Math.max(...l.map(n => n.pos)) + 1 : 0; };
function make(title, body, box = 'idea') {
  const n = { id: newId(), title, body, images: [], box, due: null, doneAt: null, deletedAt: null, pomo: 0, pos: box === TARGET ? endPos(box) : topPos(box), gone: false, updatedAt: 0, sent: 0 };
  touch(n); S.notes.push(n); return n;
}
function move(n, box) {
  if (box === boxOf(n)) return true;
  if (kind(box) === 'do' && inBox(box).length >= DO_LIMIT) { toast('DO ' + areaName(areaOf(box)) + ' dah penuh (' + DO_LIMIT + '). Siapkan atau alih satu dulu.'); return false; }
  n.pos = endPos(box);
  // Changing only the area keeps the original day, so DELETED still counts from when it was deleted.
  const was = kind(n.box);
  n.doneAt = kind(box) !== 'done' ? null : was === 'done' && n.doneAt ? n.doneAt : stamp();
  n.deletedAt = kind(box) !== 'deleted' ? null : was === 'deleted' && n.deletedAt ? n.deletedAt : stamp();
  n.box = box;
  changed(n);
  return true;
}
function erase(n) { Object.assign(n, { gone: true, title: '', body: '', images: [] }); changed(n); }

// ---- sync ----
let busy = false, again = false, timer = 0, problem = '';
const dirty = () => S.notes.filter(n => n.updatedAt !== n.sent);
function syncSoon(ms = 1500) { clearTimeout(timer); timer = setTimeout(sync, ms); }
async function call(body) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 40000);
  try {
    // A plain text body keeps this a simple request, which Apps Script can answer.
    const r = await fetch(S.link.url, { method: 'POST', body: JSON.stringify(Object.assign({ key: S.link.key }, body)), signal: c.signal, credentials: 'omit' });
    const o = await r.json();
    if (o.error) throw Object.assign(new Error(o.error), { answered: true });
    return o;
  } finally { clearTimeout(t); }
}
async function sync() {
  if (!S.link) return;
  if (busy) { again = true; return; }
  busy = true; paint();
  try {
    const out = dirty().map(n => { const c = Object.assign({}, n); delete c.sent; return c; });
    const r = await call({ op: 'sync', since: S.since, notes: out });
    if (r.rev < S.since) { S.since = 0; S.server = []; S.notes.forEach(n => n.sent = 0); again = true; } // the sheet was replaced: send everything again
    else {
      for (const c of out) { const n = find(c.id); if (n) n.sent = c.updatedAt; }
      for (const c of r.notes || []) {
        const n = find(c.id);
        if (!n) S.notes.push(Object.assign(c, { images: c.images || [], sent: c.updatedAt }));
        else if (c.updatedAt > n.updatedAt) Object.assign(n, c, { images: c.images || [], sent: c.updatedAt });
      }
      S.notes = S.notes.filter(n => !n.gone || n.updatedAt !== n.sent);
      if (r.images) S.server = r.images;
      S.since = r.rev; S.last = Date.now();
    }
    problem = '';
    save(); render();
    await syncPics();
  } catch (e) {
    problem = !e.answered ? (e.name === 'AbortError' ? 'busy' : 'net') : e.message === 'key' ? 'Kunci tak sah. Imbas semula QR di PC.' : e.message === 'busy' ? 'busy' : 'Google: ' + e.message;
  }
  busy = false; paint();
  if (again) { again = false; syncSoon(500); }
}
async function syncPics() {
  const used = new Set(live().flatMap(n => n.images)), have = new Set(await idb('readonly', s => s.getAllKeys())), there = new Set(S.server);
  let got = false;
  for (const name of used) {
    if (have.has(name) && !there.has(name)) {
      const v = await idb('readonly', s => s.get(name));
      await call({ op: 'put', name, mime: v.mime, data: toB64(v.bytes) });
      S.server.push(name); save();
    } else if (!have.has(name) && there.has(name)) {
      const r = await call({ op: 'get', name }).catch(e => { if (e.message === 'missing') return null; throw e; });
      if (!r) continue;
      await idb('readwrite', s => s.put({ mime: r.mime, bytes: Uint8Array.from(atob(r.data), c => c.charCodeAt(0)).buffer }, name));
      got = true;
    }
  }
  const editing = cur ? cur.images : [];
  for (const name of have) if (!used.has(name) && !editing.includes(name)) { await idb('readwrite', s => s.delete(name)); urls.delete(name); }
  if (got) { render(); if (cur) paintPics(); }
}
function toB64(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }

function paint() {
  const [a, b] = $('status').children, wait = dirty().length;
  const queue = wait ? ', ' + wait + ' nota menunggu' : '';
  let t, warn = false;
  if (!S.link) { t = 'Belum disambung ke PC'; warn = true; b.textContent = 'Sambung'; }
  else {
    b.textContent = busy ? '' : 'Sync';
    if (!navigator.onLine || problem === 'net') t = 'Offline' + (wait ? queue : ', nota selamat dalam phone');
    else if (problem === 'busy') t = 'Google sibuk, akan cuba lagi' + queue;
    else if (problem) { t = problem; warn = true; }
    else if (busy) t = 'Sedang sync...';
    else t = (S.last ? 'Sync ' + stamp(new Date(S.last)).slice(day(new Date(S.last)) === day() ? 11 : 0) : 'Belum sync') + queue;
  }
  a.textContent = t; $('status').classList.toggle('warn', warn);
  // The line only takes space when there is something to know; otherwise the green dot says it.
  const calm = S.link && navigator.onLine && !problem;
  $('status').hidden = calm;
  $('sync').dataset.s = warn ? 'bad' : busy ? 'busy' : calm && !wait ? 'ok' : 'wait';
  $('sync').setAttribute('aria-label', 'Sync. ' + t);
}

// ---- board ----
const first = a => boxes(a)[0][0] === TARGET ? TARGET : a + 'idea'; // where an area opens
let tab = first(area);
function show(k) { // opens a box, and its area with it
  area = areaOf(k); tab = k;
  try { localStorage.setItem('sticky-kawasan', area); } catch (e) { }
}
function dueText(s) {
  const n = Math.round((parseDay(s) - parseDay(day())) / 864e5);
  if (n < 0) return 'Lewat ' + -n + ' hari';
  if (n < 2) return n ? 'Esok' : 'Hari ini';
  const d = parseDay(s);
  return d.getDate() + ' ' + ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis'][d.getMonth()];
}
function linkTag(u) {
  const a = el('a', 'tag link');
  try { const x = new URL(/^www\./i.test(u) ? 'https://' + u : u); if (!/^https?:$/.test(x.protocol)) return null; a.href = x.href; a.textContent = x.hostname.replace(/^www\./, ''); } catch (e) { return null; }
  a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.onclick = e => e.stopPropagation();
  return a;
}
function picture(name, big) {
  const holder = el('i');
  picUrl(name).then(u => { if (!u) return; const i = el('img'); i.src = u; i.alt = 'Gambar nota'; if (big) i.onclick = () => { $('view').firstElementChild.src = u; $('view').hidden = false; }; holder.replaceWith(i); });
  return holder;
}
function dots() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', 'M12 5.5v.01M12 12v.01M12 18.5v.01'); p.setAttribute('stroke-width', '3');
  s.append(p); return s;
}
function render() {
  if (!boxes().some(b => b[0] === tab)) tab = area + 'idea';
  $('areas').replaceChildren(...AREAS.map(([a, name, c]) => {
    const b = el('button', '', name); b.type = 'button'; b.setAttribute('aria-pressed', a === area); b.style.setProperty('--c', c);
    b.onclick = () => { if (a === area) return; show(first(a)); render(); $('list').scrollTop = 0; };
    return b;
  }));
  const own = panels().find(p => p.id === tab);
  const keep = $('tabs').scrollLeft;
  $('tabs').replaceChildren(...boxes().map(([k, name, c]) => {
    const n = inBox(k).length, b = el('button', '', name);
    b.type = 'button'; if (k === TARGET) b.className = 'target'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', k === tab); b.style.setProperty('--c', c);
    if (kind(k) === 'do' || n) b.append(el('span', '', kind(k) === 'do' ? n + '/' + DO_LIMIT : n));
    b.onclick = () => { tab = k; render(); $('list').scrollTop = 0; };
    return b;
  }));
  const add = el('button', 'add', '+ Panel'); add.type = 'button'; add.onclick = () => panelMenu(null); $('tabs').append(add);
  $('tabs').lastChild.hidden = panels().filter(p => p.id !== TARGET).length >= PANEL_LIMIT;
  qt.placeholder = tab === TARGET ? 'Target baru...' : own ? 'Tambah ke ' + own.title + '...' : 'Catat idea...';
  const now = $('tabs').querySelector('[aria-selected=true]'), row = $('tabs');
  row.scrollLeft = keep;
  if (now.offsetLeft < row.scrollLeft + 16 || now.offsetLeft + now.offsetWidth > row.scrollLeft + row.clientWidth - 16) row.scrollLeft = now.offsetLeft - 48;
  const notes = inBox(tab), [, name, color] = boxes().find(b => b[0] === tab);
  const about = { idea: 'Tulis dulu, susun kemudian', do: 'Urgent, paling banyak ' + DO_LIMIT, plan: 'Penting, tak urgent', delegate: 'Serah pada orang', deleted: 'Dipadam selepas ' + KEEP_DAYS + ' hari', done: 'Yang dah siap' }[kind(tab)] || (tab === TARGET ? 'Tengok setiap hari' : '');
  const head = el('header'), h = el('h1', '', name); h.style.setProperty('--c', color);
  if (about) h.append(el('small', '', about));
  head.append(h);
  if (own) { const b = el('button'); b.type = 'button'; b.append(dots()); b.setAttribute('aria-label', 'Tukar nama, warna atau padam panel'); b.onclick = () => panelMenu(own); head.append(b); }
  const empty = { idea: 'Taip idea di bawah. Ia disimpan walaupun tiada line.', do: 'Tiada tugas urgent.', plan: 'Tiada rancangan.', delegate: 'Tiada tugas untuk diserah.', deleted: 'Kosong. Nota di sini dipadam selepas ' + KEEP_DAYS + ' hari.', done: 'Belum ada yang siap.' }[kind(tab)] || 'Kosong. Taip di bawah untuk tambah.';
  $('list').replaceChildren(head, ...(notes.length ? notes.map(card) : [el('p', 'empty', empty)]));
  if (ANDROID && kind(tab) === 'idea' && S.link) { const b = el('button', 'manage', 'Widget skrin utama'); b.type = 'button'; b.onclick = widgetMenu; $('list').append(b); }
  paint();
}
function card(n) {
  const at = kind(n.box), quiet = at === 'done' || at === 'deleted', late = !quiet && n.due && n.due < day();
  const c = el('div', 'card' + (quiet ? ' quiet' : '') + (at === 'done' ? ' done' : '') + (late && at === 'do' ? ' late' : '') + (n.box === TARGET ? ' big' : ''));
  c.style.setProperty('--c', boxes(areaOf(boxOf(n))).find(b => b[0] === boxOf(n))[2]);
  if (!quiet) {
    const t = el('button', 'tick'); t.type = 'button'; t.setAttribute('aria-label', 'Tanda siap: ' + heading(n)); t.append(el('i'));
    t.onclick = () => { if (move(n, areaOf(boxOf(n)) + 'done')) toast('Siap: ' + heading(n)); };
    c.append(t);
  }
  const m = el('div', 'main'); m.tabIndex = 0; m.setAttribute('role', 'button');
  m.onclick = () => openEdit(n);
  m.onkeydown = e => { if (e.key === 'Enter' && e.target === m) openEdit(n); };
  m.append(el('b', '', heading(n)));
  if (at === 'deleted' && n.deletedAt) {
    const left = Math.ceil((new Date(n.deletedAt.replace(' ', 'T')).getTime() + KEEP_DAYS * 864e5 - Date.now()) / 864e5);
    m.append(el('small', '', 'Padam dalam ' + Math.max(1, left) + ' hari'));
  } else if (at === 'done' && n.doneAt) m.append(el('small', '', dueText(n.doneAt.slice(0, 10)).replace(/^Lewat (\d+) hari$/, '$1 hari lepas')));
  if (!quiet) {
    let lines = (n.body || '').split('\n').map(s => s.trim()).filter(s => s.replace(URLS, '').replace(/[•\s]/g, ''));
    if (!(n.title || '').trim()) lines = lines.slice(1);
    if (lines.length) m.append(el('small', '', lines.slice(0, 4).join('\n')));
    if (n.images.length) { const p = el('div', 'pics'); n.images.slice(0, 4).forEach(i => p.append(picture(i))); m.append(p); }
    if (n.due) m.append(el('span', 'tag' + (late ? ' red' : ''), dueText(n.due)));
    if (n.pomo) m.append(el('span', 'tag', 'Fokus ' + n.pomo + 'x'));
    links(n.body || '').slice(0, 3).forEach(u => { const a = linkTag(u); if (a) m.append(a); });
  }
  const mv = el('button', 'move'); mv.append(dots()); mv.type = 'button'; mv.setAttribute('aria-label', 'Alih: ' + heading(n)); mv.onclick = () => moveMenu(n);
  c.append(m, mv);
  return c;
}

// ---- menus ----
function menu(title, parts) {
  const m = $('menu').firstElementChild;
  m.setAttribute('aria-label', title);
  const close = el('button', 'plain', 'Tutup'); close.type = 'button'; close.onclick = () => $('menu').hidden = true;
  m.replaceChildren(el('h2', '', title), ...parts, close);
  $('menu').hidden = false;
}
function item(text, f, color, off) { const b = el('button', '', text); b.type = 'button'; if (color) b.style.setProperty('--c', color); b.disabled = !!off; b.onclick = () => { $('menu').hidden = true; f(); }; return b; }
function moveMenu(n, to = areaOf(boxOf(n))) {
  const full = inBox(to + 'do').length >= DO_LIMIT, other = to ? '' : 'p';
  const grid = el('div', 'grid'), parts = [grid];
  grid.append(...boxes(to).filter(b => b[0] !== boxOf(n)).map(([k, name, c]) => item(kind(k) === 'do' && full ? 'DO (penuh)' : name, () => { if (move(n, k)) { toast('Alih ke ' + name + ' ' + areaName(to) + '.'); if (cur) closeEdit(); } }, c, kind(k) === 'do' && full)));
  parts.push(item('Kotak dalam ' + areaName(other) + '...', () => moveMenu(n, other), AREAS.find(a => a[0] === other)[2]));
  if (['deleted', 'done'].includes(kind(n.box))) {
    const b = item('Padam kekal', () => menu('Padam "' + heading(n) + '" selama-lamanya?', [el('p', '', 'Nota ini hilang dari phone dan PC, dan tak boleh dipulihkan.'), item('Ya, padam kekal', () => { if (cur) closeEdit(); erase(n); }, '#FF9A9F')]), '#FF9A9F');
    parts.push(b);
  }
  menu('Alih "' + heading(n).slice(0, 60) + '" ke ' + areaName(to), parts);
}
function panelMenu(p) {
  const t = el('input'); t.type = 'text'; t.maxLength = 24; t.value = p ? p.title : ''; t.placeholder = 'Nama panel, contoh: VIDEO TASK'; t.setAttribute('aria-label', 'Nama panel'); t.autocomplete = 'off';
  const home = p ? areaOf(p.id) : area;
  let color = p ? colorOf(p) : PANEL_COLORS[panels().length % PANEL_COLORS.length][0];
  const row = el('div', 'colors');
  const paintColors = () => [...row.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.c.toLowerCase() === color.toLowerCase()));
  PANEL_COLORS.forEach(([c, name]) => { const b = el('button'); b.type = 'button'; b.dataset.c = c; b.style.setProperty('--c', c); b.setAttribute('aria-label', name); b.onclick = () => { color = c; paintColors(); }; row.append(b); });
  paintColors();
  const ok = el('button', '', 'Simpan'); ok.type = 'button'; ok.style.setProperty('--c', '#F5C542');
  ok.onclick = () => {
    const name = t.value.trim();
    if (!name) { toast('Tulis nama panel.'); t.focus(); return; }
    if (boxes(home).some(b => (!p || b[0] !== p.id) && (b[1].toLowerCase() === name.toLowerCase()))) { toast('Nama itu dah diguna.'); t.focus(); return; }
    let n = p && find(p.id);
    if (p && (!n || n.gone)) { $('menu').hidden = true; toast('Panel itu dah dipadam di PC.'); return; }
    if (!n) { const l = panels(); n = make(name, '', 'panel'); n.pos = l.length ? l[l.length - 1].pos + 1 : 0; }
    n.title = name; n.body = color + (home ? ' p' : '');
    $('menu').hidden = true; show(n.id); changed(n);
  };
  t.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } };
  const parts = [t, row, ok];
  if (p) parts.push(item('Padam panel', () => {
    const count = inBox(p.id).length;
    menu('Padam panel "' + p.title + '"?', [el('p', '', count ? count + ' nota di dalamnya dipindah ke IDEA, tidak dipadam.' : 'Panel ini kosong.'), item('Ya, padam panel', () => dropPanel(p.id), '#FF9A9F')]);
  }, '#FF9A9F'));
  menu(p ? 'Ubah panel' : 'Panel baru dalam ' + areaName(home), parts);
  if (!p) t.focus();
}
function dropPanel(id) {
  const p = find(id);
  if (!p || p.gone) return;
  const home = areaOf(id) + 'idea';
  let pos = endPos(home);
  for (const n of inBox(id)) { n.box = home; n.pos = pos++; touch(n); }
  show(home);
  erase(p);
}
// The home screen widget is a small Android app of its own. Only that app (named by "package") can receive the code.
const ANDROID = /Android/i.test(navigator.userAgent);
function widgetMenu() {
  const get = el('a', 'btn', '1. Muat turun widget'); get.href = 'sticky-widget.apk'; get.setAttribute('download', ''); get.style.setProperty('--c', '#F5C542');
  const join = el('a', 'btn', '2. Sambung widget'); join.href = 'intent://pair/' + code() + '#Intent;scheme=stickywidget;package=com.ciperdy.stickywidget;end'; join.style.setProperty('--c', '#5CCF98');
  menu('Widget skrin utama', [el('p', '', 'Pasang dulu, kemudian tekan 2. Kalau Android tanya, benarkan pemasangan dari browser ini. Widget hanya membaca nota.'), get, join]);
}
function linkMenu(msg) {
  const t = el('textarea'); t.placeholder = 'Tampal kod sambungan di sini'; t.setAttribute('aria-label', 'Kod sambungan'); t.autocapitalize = 'off'; t.spellcheck = false;
  const parts = [el('p', '', msg || 'Di PC: klik kanan ikon Sticky di tray, pilih "Sambung phone", kemudian imbas QR dengan kamera phone. Kalau app ini dah ada di skrin utama, tekan "Salin kod" di PC atau dalam Safari dan tampal di sini.'), t];
  const ok = el('button', '', 'Sambung'); ok.type = 'button'; ok.style.setProperty('--c', '#F5C542');
  ok.onclick = () => { if (pair(t.value)) { $('menu').hidden = true; } else toast('Kod tak sah.'); };
  parts.push(ok);
  if (S.link) parts.push(item('Salin kod sambungan', () => navigator.clipboard.writeText(code()).then(() => toast('Kod disalin.'), () => toast('Tak dapat salin.'))));
  menu('Sambung ke PC', parts);
}

// ---- pairing: "<Apps Script deployment id>.<key>", carried after # so it is never sent to the web host ----
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
function code() { return S.link.code; }
function pair(text) {
  const m = /(?:#k=|^)([A-Za-z0-9_-]{20,120})\.([A-Za-z0-9]{32})$/.exec(text.trim());
  if (!m) return false;
  const c = m[1] + '.' + m[2];
  if (S.link && S.link.code === c) return true;
  S.link = { code: c, key: m[2], url: LOCAL ? location.origin + '/exec' : 'https://script.google.com/macros/s/' + m[1] + '/exec' };
  S.since = 0; S.server = []; S.notes.forEach(n => n.sent = 0);
  save(); toast('Disambung. Sedang sync...'); sync();
  return true;
}

// ---- editor: every keystroke is saved, so nothing is lost if the phone closes the app ----
let cur = null, isNew = false;
function openEdit(n) {
  isNew = !n;
  cur = n || { id: null, title: '', body: '', images: [], due: null };
  $('ehead').textContent = isNew ? 'Nota baru ' + areaName(area) : boxName(n);
  $('et').value = cur.title || ''; $('eb').value = cur.body || ''; $('ed').value = cur.due || '';
  $('emove').hidden = isNew;
  paintPics(); paintLinks();
  $('edit').hidden = false;
  history.pushState({ edit: 1 }, '');
  if (isNew) $('et').focus();
}
// New notes go to IDEA, except while one of the user's own panels is open.
const homeBox = () => panels().some(p => p.id === tab) ? tab : area + 'idea';
function store() {
  if (!cur) return;
  const v = { title: $('et').value.trim(), body: $('eb').value, due: $('ed').value || null };
  if (!cur.id) {
    if (!v.title && !v.body.trim() && !cur.images.length) return;
    const pics = cur.images;
    cur = make('', '', homeBox()); cur.images = pics;
    $('emove').hidden = false;
  }
  Object.assign(cur, v);
  changed(cur);
}
function closeEdit(fromBack) {
  if (!cur) return;
  const n = cur; cur = null;
  $('edit').hidden = true;
  if (n.id) {
    if (!n.title && !(n.body || '').trim() && !n.images.length) erase(n);
    else { n.body = n.body.trimEnd(); if (isNew) { show(boxOf(n)); toast('Masuk ke ' + boxName(n) + '.'); } save(); render(); }
  }
  if (!fromBack && history.state && history.state.edit) history.back();
}
window.addEventListener('popstate', () => closeEdit(true));
function paintLinks() { $('elinks').replaceChildren(...links($('eb').value).map(linkTag).filter(Boolean)); }
function paintPics() {
  const box = $('epics'); box.hidden = !cur.images.length; box.classList.add('pics');
  box.replaceChildren(...cur.images.map(name => {
    const d = el('div'), x = el('button', '', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Buang gambar');
    x.onclick = () => { cur.images = cur.images.filter(i => i !== name); paintPics(); store(); };
    d.append(picture(name, true), x); return d;
  }));
}
// Shrinks a photo before storing it, so it fits the sheet and syncs on a weak signal.
async function shrink(file) {
  const u = URL.createObjectURL(file), img = new Image();
  try {
    img.src = u; await img.decode();
    const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight)), c = el('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.78));
    return await b.arrayBuffer();
  } finally { URL.revokeObjectURL(u); }
}
$('efile').onchange = async e => {
  const files = [...e.target.files], target = cur; e.target.value = '';
  for (const f of files) {
    try {
      const bytes = await shrink(f), name = newId() + '.jpg';
      await idb('readwrite', s => s.put({ mime: 'image/jpeg', bytes }, name));
      if (cur !== target && !(cur && cur.id)) return;
      cur.images = [...cur.images, name];
      store(); paintPics();
    } catch (x) { toast('Gambar tak dapat disimpan.'); }
  }
};
$('et').oninput = store; $('ed').onchange = store;
$('eb').oninput = () => { store(); paintLinks(); };
$('et').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('eb').focus(); } };
$('eok').onclick = () => closeEdit();
$('emove').onclick = () => moveMenu(cur);
document.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const d = new Date(); d.setDate(d.getDate() + Number(b.dataset.d)); $('ed').value = b.dataset.d === '' ? '' : day(d); store(); });
function lineAt(t) { const s = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1, e = t.value.indexOf('\n', s); return [s, t.value.slice(s, e < 0 ? undefined : e)]; }
$('epoint').onclick = () => {
  const t = $('eb'), c = t.selectionStart, [s, line] = lineAt(t), on = line.startsWith('• ');
  t.setRangeText(on ? '' : '• ', s, on ? s + 2 : s); t.focus();
  t.selectionStart = t.selectionEnd = Math.max(s, c + (on ? -2 : 2)); store();
};
$('eb').addEventListener('beforeinput', e => {
  if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
  const t = $('eb'), [s, line] = lineAt(t);
  if (!line.startsWith('• ') || t.selectionStart !== t.selectionEnd || t.selectionStart < s + 2) return;
  e.preventDefault();
  if (line.trim() === '•') t.setRangeText('', s, s + line.length, 'end'); else t.setRangeText('\n• ', t.selectionStart, t.selectionEnd, 'end');
  store();
});

// ---- quick capture ----
const qt = $('qt');
const grow = () => { qt.style.height = '48px'; qt.style.height = Math.min(140, qt.scrollHeight + 2) + 'px'; };
qt.value = localStorage.getItem('sticky-draf') || '';
qt.oninput = () => { try { localStorage.setItem('sticky-draf', qt.value); } catch (e) { } grow(); };
$('quick').onsubmit = e => {
  e.preventDefault();
  const t = qt.value.trim();
  if (!t) { qt.focus(); return; }
  const i = t.indexOf('\n');
  let title = i < 0 ? t : t.slice(0, i).trim(), body = i < 0 ? '' : t.slice(i + 1).trim();
  if (!body && !title.replace(URLS, '').trim()) { body = title; title = ''; }
  const n = make(title, body, homeBox());
  if (!save()) { S.notes = S.notes.filter(x => x !== n); return; }
  qt.value = ''; localStorage.removeItem('sticky-draf'); grow();
  show(boxOf(n)); render(); $('list').scrollTop = 0; syncSoon();
  toast(navigator.onLine || !S.link ? 'Masuk ke ' + boxName(n) + '.' : 'Disimpan dalam phone. Sync bila ada line.');
};
$('full').onclick = () => openEdit(null);

// ---- the rest ----
let tt = 0;
function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 3000); }
for (const id of ['menu', 'view']) $(id).onclick = e => { if (e.target === $(id) || id === 'view') $(id).hidden = true; };
$('sync').onclick = () => { $('status').click(); if (S.link && !problem) toast($('status').firstChild.textContent); };
$('status').onclick = () => { if (!S.link || (problem && !['net', 'busy'].includes(problem))) linkMenu(S.link ? problem : ''); else sync(); };
addEventListener('online', () => { problem = ''; sync(); });
addEventListener('offline', paint);
// The browser tab and the installed app share one storage: follow the other one's changes.
addEventListener('storage', e => { if (e.key === 'sticky' && e.newValue && !cur) { S = Object.assign(S, JSON.parse(e.newValue)); render(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { render(); sync(); } else if (dirty().length) sync(); });
setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) sync(); }, 25000);

const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (ios) { /* no manifest: the home screen icon then keeps this address, and with it the pairing code */ }
else { const m = el('link'); m.rel = 'manifest'; m.href = 'manifest.json'; document.head.append(m); }
render(); grow();
// The widget opens this page at a note (#n=id) or ready for a new one (#baru=panel).
function fromWidget() {
  const m = /^#(n|baru)=([A-Za-z0-9]{1,40})$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname);
  if (cur) return; // never leave a note that is being written
  document.querySelectorAll('.sheet').forEach(x => x.hidden = true);
  if (m[1] === 'n') {
    const n = find(m[2]);
    if (!n || n.gone) { toast('Nota itu belum sampai atau dah dipadam.'); return; }
    show(boxOf(n)); render(); openEdit(n);
  } else {
    if (AREAS.some(a => boxes(a[0]).some(b => b[0] === m[2]))) show(m[2]);
    render(); qt.focus();
  }
}
addEventListener('hashchange', fromWidget);
const unpaired = !S.link;
if (location.hash.startsWith('#k=')) {
  pair(location.hash);
  if (!ios) history.replaceState(null, '', location.pathname);
  if (unpaired && !installed) menu('Simpan ke skrin utama', [el('p', '', ios ? 'Tekan butang Share di Safari, kemudian "Add to Home Screen". Selepas itu buka Sticky dari skrin utama.' : 'Buka menu ⋮ di Chrome, kemudian "Add to Home screen" atau "Install app". Selepas itu buka Sticky dari skrin utama.'), el('p', '', 'App kemudian boleh dibuka walaupun tiada line.')]);
} else if (unpaired) linkMenu();
fromWidget();
sync();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
if ('serviceWorker' in navigator) {
  // A new version takes over by itself, but never while a note, a menu or a picture is open.
  let newer = false;
  const refresh = () => { if (newer && !cur && !busy && $('menu').hidden && $('view').hidden) { newer = false; location.reload(); } };
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { newer = true; refresh(); });
  setInterval(refresh, 3000);
  navigator.serviceWorker.register('sw.js').then(r => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') r.update().catch(() => { }); });
  }, () => toast('Mod offline tak dapat dihidupkan.'));
}
