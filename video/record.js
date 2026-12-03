// 逐格錄製解說影片的畫面：node record.js <scene-id> [--preview]
// 需要先跑 tts.py 產生 build/timing.json，並在 repo 根目錄開本機伺服器（見 build.sh）。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const BASE = process.env.SITE || 'http://localhost:8123/';
const PREVIEW = process.argv.includes('--preview');
const FPS = PREVIEW ? 4 : 24;
const W = 1280, H = 720;
const EYE = 1.65;
const timing = JSON.parse(fs.readFileSync(path.join(HERE, 'build/timing.json'), 'utf8'));
const sceneId = process.argv[2];
const meta = timing.scenes.find((s) => s.id === sceneId);
if (!meta) { console.error('unknown scene', sceneId); process.exit(1); }
const OUT = path.join(HERE, 'build/frames', sceneId);

// ── 虛擬時鐘：讓每一格剛好前進 1/FPS 秒，3D 動畫與計時器都跟著同步 ──
const VIRTUAL_TIME = `(() => {
  const N = { raf: requestAnimationFrame.bind(window), caf: cancelAnimationFrame.bind(window),
    st: setTimeout.bind(window), ct: clearTimeout.bind(window), si: setInterval.bind(window), ci: clearInterval.bind(window),
    pnow: performance.now.bind(performance), dnow: Date.now };
  let virt = false, vt = 0, dBase = 0, raf = new Map(), rid = 1e7, timers = new Map(), tid = 1e7;
  window.requestAnimationFrame = (cb) => { if (!virt) return N.raf(cb); raf.set(++rid, cb); return rid; };
  window.cancelAnimationFrame = (id) => { if (!raf.delete(id)) N.caf(id); };
  const add = (cb, ms, a, iv) => { const id = ++tid; ms = Math.max(0, +ms || 0); timers.set(id, { cb, a, at: vt + ms, iv: iv ? Math.max(1, ms) : 0 }); return id; };
  window.setTimeout = (cb, ms, ...a) => virt ? add(cb, ms, a, false) : N.st(cb, ms, ...a);
  window.setInterval = (cb, ms, ...a) => virt ? add(cb, ms, a, true) : N.si(cb, ms, ...a);
  window.clearTimeout = (id) => { if (!timers.delete(id)) N.ct(id); };
  window.clearInterval = (id) => { if (!timers.delete(id)) N.ci(id); };
  performance.now = () => virt ? vt : N.pnow();
  Date.now = () => virt ? dBase + vt : N.dnow();
  window.__vt = {
    start() { vt = N.pnow(); dBase = N.dnow() - vt; virt = true; },
    advance(ms) {
      const end = vt + ms;
      for (;;) {
        let id = null, best = null;
        for (const [k, t] of timers) if (t.at <= end && (!best || t.at < best.at)) { id = k; best = t; }
        if (!best) break;
        vt = Math.max(vt, best.at);
        if (best.iv) best.at += best.iv; else timers.delete(id);
        try { if (typeof best.cb === 'function') best.cb(...best.a); } catch (e) { console.error(e); }
      }
      vt = end;
      const q = raf; raf = new Map();
      for (const cb of q.values()) { try { cb(vt); } catch (e) { console.error(e); } }
    },
  };
})();`;

// ── 疊在畫面上的字幕、標題、游標、高亮框、黑場 ──
const OVERLAY = () => {
  if (document.getElementById('rec-layer')) return;
  const css = document.createElement('style');
  css.textContent = `
  #hint { display: none !important; }
  #rec-layer { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: "Noto Serif TC", serif; }
  #rec-sub-wrap { position: absolute; left: 0; right: 0; bottom: 84px; display: flex; justify-content: center; padding: 0 24px; }
  #rec-sub { background: rgba(10,9,8,.78); color: #f1ead9; font-size: 23px; line-height: 1.5; padding: 7px 18px; border-radius: 3px;
    text-shadow: 0 1px 2px #000; max-width: 1000px; text-align: center; letter-spacing: .03em; }
  #rec-sub:empty { display: none; }
  #rec-title { position: absolute; top: 22px; left: 50%; transform: translateX(-50%); background: rgba(22,20,18,.92); border: 1px solid rgba(241,234,217,.2);
    border-bottom: 3px solid #d7522c; color: #f1ead9; padding: 10px 22px; font-size: 20px; font-weight: 600; letter-spacing: .08em; white-space: nowrap; }
  #rec-hl { position: absolute; border: 2px solid #ffd68c; box-shadow: 0 0 0 4px rgba(255,214,140,.25), 0 0 24px rgba(255,214,140,.55); border-radius: 4px; }
  #rec-cursor { position: absolute; width: 26px; height: 26px; margin: -2px 0 0 -3px; filter: drop-shadow(0 2px 3px rgba(0,0,0,.7)); }
  #rec-ripple { position: absolute; width: 0; height: 0; border-radius: 50%; border: 3px solid #ffd68c; transform: translate(-50%,-50%); }
  #rec-fade { position: absolute; inset: 0; background: #000; }
  #rec-hero { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #f1ead9;
    background: radial-gradient(ellipse at center, rgba(0,0,0,.55), rgba(0,0,0,.15) 70%); text-shadow: 0 3px 18px rgba(0,0,0,.9); }
  #rec-hero .k { font-family: "Libre Baskerville", serif; font-size: 15px; letter-spacing: .35em; color: #c9b27a; }
  #rec-hero .h { font-family: "Libre Baskerville", serif; font-size: 92px; letter-spacing: .12em; margin: 8px 0 4px; }
  #rec-hero .s { font-size: 30px; letter-spacing: .4em; color: #d8d0bd; }
  #rec-credits { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(12,11,10,.82); }
  #rec-credits .card { width: 760px; background: #1c1a17; border: 1px solid rgba(241,234,217,.16); border-top: 4px solid #c9b27a; padding: 36px 44px; color: #f1ead9; }
  #rec-credits h1 { font-family: "Libre Baskerville", serif; font-size: 46px; letter-spacing: .08em; margin: 0; }
  #rec-credits h1 span { display: block; font-family: "Noto Serif TC", serif; font-size: 22px; letter-spacing: .2em; color: #b8ae98; margin-top: 6px; }
  #rec-credits dl { display: grid; grid-template-columns: 150px 1fr; gap: 6px 16px; margin: 26px 0 0; font-size: 16px; line-height: 1.6; }
  #rec-credits dt { color: #c9b27a; } #rec-credits dd { margin: 0; color: #d8d0bd; }
  #rec-credits .url { margin-top: 22px; font-family: "Libre Baskerville", serif; color: #b8ae98; font-size: 15px; letter-spacing: .05em; }`;
  document.head.appendChild(css);
  const mk = (tag, id, style) => { const e = document.createElement(tag); e.id = id; if (style) e.setAttribute('style', style); return e; };
  const L = mk('div', 'rec-layer');
  const wrap = mk('div', 'rec-sub-wrap'); wrap.appendChild(mk('div', 'rec-sub'));
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.id = 'rec-cursor'; svg.setAttribute('viewBox', '0 0 24 24'); svg.style.display = 'none';
  const pth = document.createElementNS(NS, 'path');
  [['d', 'M3 2l7.5 19 2.6-7.9L21 10.5z'], ['fill', '#fff'], ['stroke', '#111'], ['stroke-width', '1.4'], ['stroke-linejoin', 'round']].forEach(([k, v]) => pth.setAttribute(k, v));
  svg.appendChild(pth);
  const hero = mk('div', 'rec-hero', 'opacity:0');
  [['k', '3D VIRTUAL EXHIBITION · 虛擬策展'], ['h', 'ELYSIUM'], ['s', '一座世界的背景故事']].forEach(([c, t]) => { const d = document.createElement('div'); d.className = c; d.textContent = t; hero.appendChild(d); });
  L.append(hero, mk('div', 'rec-hl', 'display:none'), mk('div', 'rec-title', 'opacity:0'), wrap, mk('div', 'rec-ripple'), svg, mk('div', 'rec-fade', 'opacity:0'));
  document.body.appendChild(L);
};

// 每一格更新疊加層
const APPLY = (s) => {
  const $ = (id) => document.getElementById(id);
  const sub = $('rec-sub'); if (sub.textContent !== s.sub) sub.textContent = s.sub;
  const info = document.getElementById('info');
  $('rec-sub-wrap').style.right = info && info.classList.contains('open') ? Math.min(470, innerWidth) + 'px' : '0';
  const ti = $('rec-title'); if (ti.textContent !== s.title) ti.textContent = s.title; ti.style.opacity = s.titleA;
  $('rec-fade').style.opacity = s.fade;
  $('rec-hero').style.opacity = s.heroA || 0;
  const c = $('rec-cursor');
  if (s.cursor) { c.style.display = ''; c.style.left = s.cursor[0] + 'px'; c.style.top = s.cursor[1] + 'px'; } else c.style.display = 'none';
  const rp = $('rec-ripple');
  if (s.ripple) { const d = 14 + s.ripple[2] * 46; Object.assign(rp.style, { left: s.ripple[0] + 'px', top: s.ripple[1] + 'px', width: d + 'px', height: d + 'px', opacity: 1 - s.ripple[2] }); }
  else rp.style.opacity = 0;
  const hl = $('rec-hl');
  const el = s.hl && document.querySelector(s.hl);
  if (el && s.hlA > 0) {
    const r = el.getBoundingClientRect(), p = 6;
    Object.assign(hl.style, { display: '', left: r.left - p + 'px', top: r.top - p + 'px', width: r.width + 2 * p + 'px', height: r.height + 2 * p + 'px', opacity: s.hlA });
  } else hl.style.display = 'none';
  if (s.cam && window.__rec) {
    const P = window.__rec.player;
    P.x = s.cam.x; P.z = s.cam.z; P.yaw = s.cam.yaw; P.pitch = s.cam.pitch;
  }
  if (s.adv && window.__vt) for (let i = 0; i < s.adv[1]; i++) window.__vt.advance(s.adv[0]);
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const lerp = (a, b, t) => a + (b - a) * t;

// Catmull-Rom 樣條：鏡頭路徑 [{t(0..1), pos:[x,z], look:[x,y,z]}]
function camAt(keys, u) {
  if (u <= keys[0].t) return toCam(keys[0].pos, keys[0].look);
  if (u >= keys[keys.length - 1].t) { const k = keys[keys.length - 1]; return toCam(k.pos, k.look); }
  let i = 0; while (keys[i + 1].t < u) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(keys.length - 1, i + 2)];
  const s = ease((u - k1.t) / (k2.t - k1.t));
  const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * s + (2 * a - 5 * b + 4 * c - d) * s * s + (-a + 3 * b - 3 * c + d) * s * s * s);
  const pos = [0, 1].map((j) => cr(k0.pos[j], k1.pos[j], k2.pos[j], k3.pos[j]));
  const look = [0, 1, 2].map((j) => cr(k0.look[j], k1.look[j], k2.look[j], k3.look[j]));
  return toCam(pos, look);
}
function toCam([x, z], [lx, ly, lz]) {
  const dx = lx - x, dz = lz - z;
  return { x, z, yaw: Math.atan2(dx, -dz), pitch: Math.atan2(ly - EYE, Math.hypot(dx, dz)) };
}

class Rec {
  constructor(page, ctx) {
    this.page = page; this.ctx = ctx; this.cap = page;
    this.t = 0; this.n = 0; this.dur = meta.dur;
    this.cursor = null; this.ripple = null; this.hl = null; this.hlFrom = -1; this.hlTo = 1e9;
    this.cam = null; this.titleOn = !['s1-intro', 's9-credits'].includes(sceneId);
    this.fadeIn = sceneId === 's1-intro' ? 1.2 : 0.35;
    this.fadeOut = sceneId === 's9-credits' ? 1.8 : 0.35;
    this.ema = 1000; this.perFrame = []; this.titleAt = 0; this.hero = null;
  }
  L(i) { return meta.lines[i].start; }
  Lend(i) { const l = meta.lines[i]; return l.start + l.dur; }
  state() {
    const t = this.t;
    const line = meta.lines.find((l) => t >= l.start - 0.05 && t < l.start + l.dur + 0.3);
    const tt = t - this.titleAt;
    const ta = this.titleOn ? Math.min(ease(tt / 0.4), ease((3.4 - tt) / 0.5)) : 0;
    const heroA = this.hero ? Math.min(ease((t - this.hero[0]) / 1.2), ease((this.hero[1] - t) / 1.0)) : 0;
    const fade = Math.max(1 - ease(t / this.fadeIn), ease((t - (this.dur - this.fadeOut)) / this.fadeOut));
    let ripple = null;
    if (this.ripple && t - this.ripple.t < 0.5) ripple = [this.ripple.x, this.ripple.y, (t - this.ripple.t) / 0.5];
    let hlA = 0;
    if (this.hl) hlA = Math.min(ease((t - this.hlFrom) / 0.3), ease((this.hlTo - t) / 0.3));
    return { sub: line ? line.text : '', title: meta.title, titleA: ta, heroA, fade, cursor: this.cursor, ripple, hl: this.hl, hlA,
      cam: this.cam ? camAt(this.cam, t / this.dur) : null };
  }
  async frame() {
    const t0 = Date.now();
    for (const f of this.perFrame) await f(this.t);
    const s = this.state();
    s.adv = [1000 / 24, Math.round(24 / FPS)]; // 每一小步固定 1/24 秒（展場把每步上限設在 0.05 秒）
    await this.page.evaluate(APPLY, this.cap === this.page ? s : { ...s, cursor: null, ripple: null, hl: null, sub: '', titleA: 0, fade: 0 });
    if (this.cap !== this.page) await this.cap.evaluate(APPLY, { ...s, cam: null, adv: 0 });
    await this.cap.screenshot({ path: path.join(OUT, `f${String(this.n).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
    this.n++; this.t = this.n / FPS;
    // CSS 動畫跑的是真實時間：依每格實際耗時調慢，讓它們在影片裡維持原本的速度
    this.ema = this.ema * 0.8 + (Date.now() - t0) * 0.2;
    if (this.n % 6 === 0 && this.cdp) await this.cdp.send('Animation.setPlaybackRate', { playbackRate: Math.min(1, (1000 / FPS) / this.ema) }).catch(() => {});
  }
  async until(t) { while (this.t < t - 1e-6 && this.t < this.dur) await this.frame(); }
  async finish() { await this.until(this.dur); }
  async pos(target) {
    if (Array.isArray(target)) return target;
    const r = await this.page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, target);
    if (!r) throw new Error('missing ' + target);
    return r;
  }
  async moveTo(target, dur = 0.8) {
    const to = await this.pos(target);
    const from = this.cursor || [W * 0.55, H * 0.6];
    const t0 = this.t;
    while (this.t < t0 + dur) {
      const k = ease((this.t - t0) / dur);
      this.cursor = [lerp(from[0], to[0], k), lerp(from[1], to[1], k)];
      await this.page.mouse.move(this.cursor[0], this.cursor[1]);
      await this.frame();
    }
    this.cursor = to; await this.page.mouse.move(to[0], to[1]);
  }
  async click(target, dur = 0.8) {
    await this.moveTo(target, dur);
    this.ripple = { x: this.cursor[0], y: this.cursor[1], t: this.t };
    await this.page.mouse.down(); await this.frame(); await this.page.mouse.up();
  }
  async drag(dx, dy, dur) {
    const [x0, y0] = this.cursor;
    await this.page.mouse.down();
    const t0 = this.t;
    while (this.t < t0 + dur) {
      const k = ease((this.t - t0) / dur);
      this.cursor = [x0 + dx * k, y0 + dy * k];
      await this.page.mouse.move(this.cursor[0], this.cursor[1]);
      await this.frame();
    }
    await this.page.mouse.up();
  }
  async hold(key, dur) {
    await this.page.keyboard.down(key);
    await this.until(this.t + dur);
    await this.page.keyboard.up(key);
  }
  highlight(sel, from, to) { this.hl = sel; this.hlFrom = from; this.hlTo = to; }
  hideCursor() { this.cursor = null; }
}

// 不錄影的暖身：讓場景跑一段時間
async function settle(page, sec) { for (let i = 0; i < sec * 24; i++) await page.evaluate(() => window.__vt.advance(1000 / 24)); }
async function enter(page) {
  await page.evaluate(() => document.getElementById('enter').click());
  await page.waitForTimeout(700); // 開場卡片淡出（CSS，真實時間）
}

// ───────── 各段落 ─────────
const SCENES = {
  async 's1-intro'(r) {
    await enter(r.page); await settle(r.page, 1);
    await r.page.evaluate(() => document.querySelectorAll('#toolbar, #hall-label, #map-wrap').forEach((e) => (e.style.visibility = 'hidden')));
    r.hero = [0.6, r.L(2) + 0.6];
    r.cam = [
      { t: 0.00, pos: [0.6, -0.8], look: [0, 3.2, -22] },
      { t: 0.30, pos: [0, -2.6], look: [0, 2.0, -16] },
      { t: 0.62, pos: [-3.4, -4.8], look: [0, 1.3, -11] },
      { t: 1.00, pos: [-4.4, -8.4], look: [3, 1.6, -16.5] },
    ];
    await r.finish();
  },

  async 's2-controls'(r) {
    const page = r.page;
    await page.evaluate(() => { const c = document.querySelector('#intro .card'); c.scrollTop = c.scrollHeight; });
    r.cursor = [700, 520];
    r.titleAt = r.L(1) - 0.2;
    await r.until(r.L(0) + 0.3);
    await r.click('#enter', 1.0);
    await r.until(r.L(1));
    r.cursor = [640, 380];
    await r.moveTo([700, 380], 0.4);
    await r.drag(-260, 10, 1.6);
    await r.drag(330, -20, 1.6);
    await r.until(r.L(2) + 0.2);
    r.hideCursor();
    await r.hold('KeyW', 1.4);
    await r.hold('KeyD', 0.7);
    await r.hold('KeyW', 0.9);
    await r.until(r.L(3));
    r.highlight('#map-wrap', r.L(3), r.L(4) - 0.2);
    r.cursor = [900, 300];
    // 點地圖：第一展廳後段左側（z=-19, x=-5）
    const m = await page.evaluate(() => { const b = document.getElementById('minimap').getBoundingClientRect(); return [b.left, b.top, b.width / 296, b.height / 88]; });
    const mz = -14, mx = -6;
    await r.click([m[0] + (-mz * 4) * m[2], m[1] + (mx + 11) * 4 * m[3]], 1.2);
    await r.until(r.L(4));
    r.highlight('#toolbar', r.L(4), r.dur);
    await r.moveTo('#btn-tour', 0.8);
    for (const id of ['#btn-list', '#btn-sound', '#btn-full', '#btn-view']) await r.moveTo(id, 0.75);
    await r.finish();
  },

  async 's3-dialogue'(r) {
    const page = r.page;
    await enter(page); await settle(page, 1);
    r.cursor = [640, 420];
    await r.until(r.L(0));
    await r.click('#btn-list', 0.8);
    await r.until(r.t + 0.5);
    await r.click('#list li[data-id="1-1"]', 0.9);
    await r.moveTo([560, 430], 0.6);
    await r.until(r.L(2) + 1.6);
    await r.click('#choices li:first-child', 0.9);
    await r.until(r.L(3) + 0.2);
    await r.moveTo('#choices li.check-opt', 0.9);
    await r.until(r.L(4) - 0.2);
    await r.click('#choices li.check-opt', 0.3);
    await r.moveTo([560, 470], 0.8);
    await r.finish();
  },

  async 's4-hall1'(r) {
    await enter(r.page); await settle(r.page, 1);
    r.cam = [
      { t: 0.00, pos: [0, -2.5], look: [0, 1.6, -14] },
      { t: 0.22, pos: [-3.2, -4.8], look: [-10.75, 2.2, -6] },
      { t: 0.45, pos: [-4.6, -8.2], look: [0, 1.0, -11] },
      { t: 0.68, pos: [-3.8, -13.8], look: [6, 1.6, -16.5] },
      { t: 0.86, pos: [0.4, -15.6], look: [10.75, 2.2, -16] },
      { t: 1.00, pos: [0, -17.4], look: [0, 1.7, -32] },
    ];
    await r.finish();
  },

  async 's5-hall2'(r) {
    await enter(r.page); await settle(r.page, 1);
    r.cam = [
      { t: 0.00, pos: [0, -22.6], look: [0, 1.6, -36] },
      { t: 0.24, pos: [-4.8, -26.2], look: [-10.75, 2.3, -30.5] },
      { t: 0.50, pos: [-6.0, -34.5], look: [-10.75, 2.3, -40] },
      { t: 0.70, pos: [-1.6, -36.0], look: [5, 1.6, -29.5] },
      { t: 0.86, pos: [0.2, -38.6], look: [5, 1.4, -38.5] },
      { t: 1.00, pos: [0, -44.0], look: [0, 1.7, -60] },
    ];
    await r.finish();
  },

  async 's6-hall3'(r) {
    await enter(r.page); await settle(r.page, 1);
    r.cam = [
      { t: 0.00, pos: [0, -52.6], look: [0, 1.6, -66] },
      { t: 0.24, pos: [-4.0, -55.6], look: [-10.75, 2.2, -57] },
      { t: 0.48, pos: [-1.2, -59.6], look: [-5, 1.0, -65] },
      { t: 0.72, pos: [1.4, -63.4], look: [5.5, 1.2, -68] },
      { t: 1.00, pos: [0, -67.4], look: [0, 1.8, -73.2] },
    ];
    await r.finish();
  },

  async 's7-views'(r) {
    const page = r.page;
    await enter(page); await settle(page, 1);
    r.cursor = [640, 420];
    await r.until(r.L(0) + 1.0);
    r.highlight('#btn-view', r.t, r.t + 1.6);
    await r.click('#btn-view', 0.9);
    await r.until(r.L(1) - 0.2);
    await r.click([430, 470], 0.8);
    await r.until(r.t + 1.4);
    await r.click([760, 420], 0.8);
    await r.until(r.t + 0.6);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -120); await r.until(r.t + 0.25); }
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 120); await r.until(r.t + 0.25); }
    await r.until(r.L(2) + 0.6);
    r.highlight('#btn-tour', r.t, r.t + 1.8);
    await r.click('#btn-tour', 0.9);
    await r.moveTo([520, 560], 1.0);
    r.hideCursor();
    await r.finish();
  },

  async 's8-exit'(r) {
    const page = r.page;
    await enter(page); await settle(page, 0.5);
    await page.evaluate(() => {
      const R = window.__rec;
      ['1-0', '1-1', '1-2', '1-3', '1-5', '2-T1', '2-T3', '2-T7', '2-1', '2-3', '3-1', '3-2', '3-3', '3-5', '3-6'].forEach((id) => R.visited.add(id));
      R.setVisitStart(Date.now() - 16.4 * 60000);
    });
    r.cam = [{ t: 0, pos: [0, -64.5], look: [0, 1.8, -73.2] }, { t: 1, pos: [0.6, -65.5], look: [0, 1.8, -73.2] }];
    await settle(page, 0.3);
    r.cursor = [640, 420];
    await r.until(r.L(0) + 0.6);
    r.highlight('#btn-exit', r.t, r.t + 1.9);
    await r.click('#btn-exit', 1.0);
    await r.moveTo('#exit-confirm', 1.2);
    await r.until(r.L(1) - 0.3);
    const popupP = r.ctx.waitForEvent('page');
    await r.click('#exit-confirm', 0.3);
    await r.until(r.t + 0.8);
    const pop = await popupP;
    await pop.waitForLoadState('load').catch(() => {});
    await pop.waitForTimeout(2500);
    await pop.evaluate(() => { document.documentElement.style.zoom = '1.3'; });
    await pop.evaluate(OVERLAY);
    r.cap = pop; r.cursor = null;
    const target = await pop.evaluate(() => {
      const el = [...document.querySelectorAll('[role=heading], span, div')].find((e) => e.childElementCount === 0 && e.textContent.trim() === '參觀紀錄');
      if (!el) return 0;
      return Math.max(0, el.getBoundingClientRect().top + scrollY - innerHeight * 0.35);
    });
    const t0 = r.t + 0.6, t1 = r.L(2) + 1.8;
    r.perFrame.push((t) => { r._sy = target * ease((t - t0) / (t1 - t0)); });
    r.perFrame.push(() => pop.evaluate((y) => window.scrollTo(0, y), r._sy || 0));
    await r.finish();
  },

  async 's9-credits'(r) {
    const page = r.page;
    await enter(page); await settle(page, 0.5);
    r.cam = [{ t: 0, pos: [-1.5, -62.5], look: [0, 1.8, -73.2] }, { t: 1, pos: [0.8, -65.5], look: [0, 1.9, -73.2] }];
    await page.evaluate(() => {
      const d = document.createElement('div'); d.id = 'rec-credits';
      d.innerHTML = `<div class="card"><h1>ELYSIUM<span>一座世界的背景故事</span></h1><dl>
        <dt>性質</dt><dd>大學課程期末成果作業・3D 網頁虛擬策展（非商業用途）</dd>
        <dt>策展與製作</dt><dd>展場、展品模型與展品文字為策展人原創</dd>
        <dt>對話介面素材</dt><dd>引用自 Speech Cabinet（AGPL-3.0）</dd>
        <dt>遊戲美術與音效</dt><dd>《Disco Elysium》© ZA/UM</dd>
        <dt>旁白</dt><dd>語音合成（zh-TW）</dd>
        <dt>配樂</dt><dd>程式生成</dd></dl>
        <div class="url">jetrabbit.github.io/3d-exhibition</div></div>`;
      document.getElementById('rec-layer').prepend(d);
      document.querySelectorAll('#toolbar, #hall-label, #map-wrap').forEach((e) => (e.style.visibility = 'hidden'));
    });
    await r.finish();
  },
};

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, locale: 'zh-TW', extraHTTPHeaders: { 'Accept-Language': 'zh-TW,zh;q=0.9' } });
  await ctx.addInitScript(VIRTUAL_TIME);
  // 只在錄影時，把展場內部狀態掛到 window.__rec，讓鏡頭可以照劇本移動
  await ctx.route('**/js/main.js', async (route) => {
    const res = await route.fetch();
    const body = (await res.text()) + `\nwindow.__rec = { player, visited, setVisitStart: (v) => { visitStart = v; } };\n`;
    route.fulfill({ response: res, body });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[${sceneId}] pageerror`, e.message));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('body.ready');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(OVERLAY);
  const r = new Rec(page, ctx);
  r.cdp = await ctx.newCDPSession(page);
  await r.cdp.send('Animation.enable');
  await page.evaluate(() => window.__vt.start());
  await SCENES[sceneId](r);
  await r.finish();
  console.log(`[${sceneId}] ${r.n} frames`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
