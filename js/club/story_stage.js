// =====================================================
// story_stage.js — ストーリーモードの絵（PC版 1210_5 の stage.py の移植）
//   ・会場の背景（assets/story/backgrounds の画像。第10章は夜空をコードで描いて、都市の画像を重ねる）
//   ・プレイ中の3層（背景・観客・照明の色）、引退ゲージ、ポスター、花火、立ち絵
//   ※ 見た目だけ。判定・スコア・ノルマには一切関わらない
//   スマホのメモリに収まるよう、会場の絵は 1 倍の解像度で作り、最近使った数枚だけ覚えておく
// =====================================================
import { W, H, TAU, Rect, Rng, Surface, Font, draw, transform, mix, scaleCol, radialGlow, toneSurface, fromImage, loadImage, MINCHO, GOTHIC } from "./pg.js";
import * as C from "./cfg.js";
import { edgeY } from "./crowd.js";
import { addGlow, paintVignette } from "./title.js";

export const STORY_DIR = "assets/story/";
// 会場ごとの照明の色（加算で重ねる）。story.json の stage.light で選ぶ
const LIGHT_COLS = {
  darkred: [54, 8, 14], white: [46, 48, 54], spot: [30, 26, 22], redpink: [66, 12, 38],
  red: [70, 8, 14], pink: [66, 18, 50], white_red: [44, 30, 30], pink_gold: [66, 36, 26],
};
const VENUE_BRIGHTNESS = 0.36;   // tmc 以外の会場の、プレイ中の背景の明るさ
const DIALOG_BRIGHTNESS = 0.55;  // 会話画面の背景の明るさ（うっすら暗く）

function vgrad1(s, x, y, w, h, c0, c1) { for (let i = 0; i < Math.max(1, h); i++) s.fill(mix(c0, c1, i / Math.max(1, h - 1)), [x, y + i, w, 1]); }
const _glow = new Map();
function glow(r, col, power = 2) {
  const key = `${Math.trunc(r)}|${col}|${power}`;
  let g = _glow.get(key);
  if (!g) { if (_glow.size > 120) _glow.clear(); g = radialGlow(r, col, power); _glow.set(key, g); }
  return g;
}

// 黒い人影（頭＋肩＋胴）。sc=1.0 で高さ 70px くらい
export function person(s, cx, footY, sc, col, rim = null, kind = 0, up = false, cane = false, bent = false) {
  const lean = bent ? 6 : 0;
  for (const [ox, oy, c] of [[-1.5, -1.5, rim], [0, 0, col]]) {
    if (!c) continue;
    const Q = (x, y) => [Math.trunc(cx + (x + ox) * sc), Math.trunc(footY + (y + oy) * sc)];
    const wide = [0, 3, -2, 1, 4, -1, 2][((kind % 7) + 7) % 7];
    draw.polygon(s, c, [Q(-19 - wide, 0), Q(-18 - wide, -27), Q(-13, -35), Q(-4 + lean, -39), Q(4 + lean, -39), Q(13, -35), Q(18 + wide, -27), Q(19 + wide, 0)]);
    draw.circle(s, c, Q(lean * 1.4, -50), Math.max(2, Math.trunc(10 * sc)));
    const k = ((kind % 7) + 7) % 7;
    if (k === 1) draw.ellipse(s, c, [Q(-12 + lean * 1.4, -62)[0], Q(0, -62)[1], Math.trunc(24 * sc), Math.trunc(24 * sc)]);
    else if (k === 2) draw.rect(s, c, [Q(-12 + lean * 1.4, -55)[0], Q(0, -55)[1], Math.trunc(24 * sc), Math.trunc(22 * sc)]);
    else if (k === 4) { draw.ellipse(s, c, [Q(-15, -58)[0], Q(0, -58)[1], Math.trunc(30 * sc), Math.trunc(6 * sc)]); draw.rect(s, c, [Q(-9, -66)[0], Q(0, -66)[1], Math.trunc(18 * sc), Math.trunc(10 * sc)]); }
    if (up) for (const d of [-1, 1]) draw.line(s, c, Q(d * 14, -30), Q(d * 20, -60), Math.max(2, Math.trunc(5 * sc)));
    if (cane) { draw.line(s, c, Q(24, -26), Q(30, 0), Math.max(2, Math.trunc(3 * sc))); draw.line(s, c, Q(20, -26), Q(26, -27), Math.max(2, Math.trunc(3 * sc))); }
  }
}

// 会場のポスター。修正(1.7.1): ライブの告知ポスターらしく、上にバンド名、真ん中にその会場の絵（art）、下に公演の名前。
//   art が無いとき（都市のポスターなど）は、真ん中に丸い飾り
const _poster = new Map();
export function posterImage(title, sub, col, size = [40, 54], art = null, band = "") {
  const key = `${title}|${sub}|${col}|${size}|${art ? art._id || (art._id = Math.random()) : ""}|${band}`;
  let p = _poster.get(key); if (p) return p;
  if (_poster.size > 60) _poster.clear();
  const [w, h] = size, pw = w - 2, ph = h - 2;
  p = new Surface(w, h, { alpha: true });
  draw.rect(p, [20, 10, 14, 255], [2, 2, pw, ph]);   // 影
  vgrad1(p, 0, 0, pw, ph, col, scaleCol(col, 0.42));
  const put = (text, px, cy, colr, maxW) => {
    try {
      const f = new Font(Math.max(6, Math.trunc(px)), { family: GOTHIC, weight: "bold" });
      let t = f.render(text, true, colr);
      if (t.w > maxW) t = transform.smoothscale(t, [maxW, Math.max(3, Math.trunc(t.h * maxW / t.w))]);
      p.blit(t, [Math.floor((pw - t.w) / 2), Math.trunc(cy - t.h / 2)]);
    } catch {}
  };
  if (band && w >= 30) put(band, Math.floor(h / 13), h * 0.075, [255, 236, 210], pw - 6);   // 上：バンド名
  const box = new Rect(Math.trunc(pw * 0.08), Math.trunc(ph * 0.14), Math.trunc(pw * 0.84), Math.trunc(ph * 0.48));
  if (art) { p.x.drawImage(art.c, box.x, box.y, box.w, box.h); draw.rect(p, [255, 240, 230, 255], box, w < 120 ? 1 : 3); }
  else { draw.circle(p, [255, 230, 200, 255], [box.centerx, box.centery], Math.max(3, Math.floor(w / 5))); draw.circle(p, [...col, 255], [box.centerx, box.centery], Math.max(2, Math.floor(w / 8))); }
  put(title, Math.max(7, Math.floor(h / 8)), ph * 0.73, [255, 255, 255], pw - 6);   // 下：公演の名前
  if (w >= 60) {
    const y = Math.trunc(ph * 0.84);
    draw.line(p, [255, 220, 190, 255], [Math.trunc(pw * 0.18), y], [Math.trunc(pw * 0.82), y], Math.max(1, Math.floor(h / 160)));
    put(sub || "LIVE", Math.floor(h / 16), ph * 0.9, [255, 220, 190], pw - 10);
  }
  draw.rect(p, [255, 240, 230, 255], [0, 0, pw, ph], 1);
  draw.circle(p, [230, 230, 230, 255], [Math.floor(pw / 2), Math.max(3, Math.floor(h / 40))], Math.max(2, Math.floor(w / 40)));   // 画びょう
  _poster.set(key, p);
  return p;
}
// 客席側から見た店内（会話画面の背景）の左右の壁にポスターを貼る
function paintHallPosters(s, posters) {
  const spots = [[28, 150], [86, 176], [28, 232], [676, 150], [734, 176], [676, 232], [734, 258]];
  posters.slice(0, spots.length).forEach((p, i) => s.blit(posterImage(p.title || "", p.sub || "", p.col || [214, 40, 60], [50, 68], p.art || null, p.band || ""), spots[i]));
}

// ---------- 引退ゲージ（挑戦するたびに左から1つずつ埋まり、全部埋まると引退） ----------
export function gaugeSize(font, total, pipW = 11, pipH = 14, gap = 3) {
  return [font.size("引退")[0] + 8 + total * (pipW + gap) + 6 + font.size("あと00回")[0], Math.max(pipH, font.get_height())];
}
export function retireGauge(art, surf, x, y, used, total, font, t = 0, pipW = 11, pipH = 14, gap = 3) {
  const h = Math.max(pipH, font.get_height()), remain = Math.max(0, total - used);
  const lab = art.text(font, "引退", [255, 214, 120]);
  surf.blit(lab, [x, y + Math.floor((h - lab.h) / 2)]);
  const px = x + lab.w + 8, py = y + Math.floor((h - pipH) / 2);
  for (let i = 0; i < total; i++) {
    const r = [px + i * (pipW + gap), py, pipW, pipH];
    if (i < used) draw.rect(surf, mix([255, 170, 200], [220, 30, 52], i / Math.max(1, total - 1)), r, 0, 3);
    else {
      draw.rect(surf, [54, 18, 32], r, 0, 3); draw.rect(surf, [150, 90, 110], r, 1, 3);
      if (i === used && remain <= 2 && Math.trunc(t * 2.5) % 2 === 0) draw.rect(surf, [255, 214, 120], r, 2, 3);   // 残りわずか：次に埋まる所が点滅
    }
  }
  const rem = art.text(font, remain ? `あと${remain}回` : "引退", remain > 2 ? [255, 232, 240] : [255, 140, 150]);
  surf.blit(rem, [px + total * (pipW + gap) + 6, y + Math.floor((h - rem.h) / 2)]);
}

// ---------- 花火（第9章のクリア時） ----------
export class Fireworks {
  static COLS = [[255, 120, 180], [255, 214, 90], [140, 220, 255], [255, 255, 255], [255, 90, 110]];
  constructor(seed = 9) { this.rng = new Rng(seed); this.bursts = []; this.t = 0; this.next_t = 0; }
  update(dt) {
    this.t += dt;
    if (this.t >= this.next_t) {
      const r = this.rng; this.next_t = this.t + r.uniform(0.35, 0.8);
      const parts = []; for (let k = 0; k < 36; k++) { const a = k * TAU / 36 + r.uniform(-0.05, 0.05), v = r.uniform(90, 150); parts.push([Math.cos(a) * v, Math.sin(a) * v]); }
      this.bursts.push([r.uniform(120, 680), r.uniform(60, 220), 0, r.choice(Fireworks.COLS), parts]);
    }
    for (const b of this.bursts) b[2] += dt;
    this.bursts = this.bursts.filter((b) => b[2] < 1.6);
  }
  draw(s) {
    const c = s.x;
    for (const [cx, cy, t, col, parts] of this.bursts) {
      const k = Math.max(0, 1 - t / 1.6), cc = scaleCol(col, 0.4 + 0.6 * k);
      c.save(); c.fillStyle = `rgb(${cc[0]},${cc[1]},${cc[2]})`; c.beginPath();
      for (const [vx, vy] of parts) { const x = cx + vx * t, y = cy + vy * t + 40 * t * t; c.moveTo(x + 2, y); c.arc(x, y, 2, 0, TAU); }
      c.fill(); c.restore();
      if (t < 0.25) addGlow(s, glow(60, scaleCol(col, 0.5 * (1 - t / 0.25)), 1.6), cx, cy);
    }
  }
}

// =====================================================
// 会場の絵
// =====================================================
export class Scenery {
  constructor(art) {
    this.art = art; this._imgs = new Map(); this._img = new Map(); this._dlg = new Map();
  }
  // 画像（assets/story/ の中）を読んでおく。読めなければ null
  async preload(paths) {
    await Promise.all(paths.map(async (p) => { if (!this._imgs.has(p)) this._imgs.set(p, await loadImage(STORY_DIR + p)); }));
  }
  // 読み込みを始める（まだなら）。読み終わったら、作っておいた絵を作り直す
  request(rel) {
    if (this._imgs.has(rel)) return;
    this._imgs.set(rel, null);
    loadImage(STORY_DIR + rel).then((x) => { this._imgs.set(rel, x); this._img.clear(); this._dlg.clear(); });
  }
  file(rel) {
    const im = this._imgs.get(rel);
    if (im === undefined) { this.request(rel); return null; }
    if (!im) return null;
    const s = new Surface(W, H, { res: 1 }); s.x.drawImage(im, 0, 0, W, H); return s;
  }
  static _remember(map, key, s, max) { map.delete(key); map.set(key, s); while (map.size > max) map.delete(map.keys().next().value); return s; }
  // 明るい状態の会場の絵（ステージから客席を見た向き）。tmc は使わない（店内は本体の絵）
  image(venue, city = null) {
    const key = `${venue}|${city ? city.id : ""}`;
    let s = this._img.get(key);
    if (s) return Scenery._remember(this._img, key, s, 3);
    try {
      if (venue === "night") { s = this._paint_night(city); this._night_city(s, city); }
      else s = this.file(`backgrounds/${venue}.png`) || (venue === "arena" ? this._paint_arena() : this._plain(venue));   // 修正(1.7.1): アリーナは画像が無いときだけコードで描く
    } catch (e) { console.warn("[ストーリー] 背景を描けませんでした（単色にします）", venue, e); s = this._plain(venue); }
    return Scenery._remember(this._img, key, s, 3);
  }
  _plain(venue) { const s = new Surface(W, H, { res: 1 }); vgrad1(s, 0, 0, W, H, [60, 14, 30], [22, 6, 12]); return s; }
  // 会話画面・ストーリーの画面の背景（うっすら暗く）
  dialog_bg(venue, city = null, posters = null) {
    const key = `dlg|${venue}|${city ? city.id : ""}|${(posters || []).map((p) => p.title).join(",")}`;
    let s = this._dlg.get(key);
    if (s) return Scenery._remember(this._dlg, key, s, 4);
    let base;
    if (venue === "tmc") {
      base = new Surface(W, H, { res: 1 }); base.blit(this.art.bg("hall"), [0, 0]);
      if (posters && posters.length) paintHallPosters(base, posters);
    } else base = this.image(venue, city);
    s = toneSurface(base, 0.8, DIALOG_BRIGHTNESS);
    return Scenery._remember(this._dlg, key, s, 4);
  }
  // 修正(1.7.1): 大型スクリーンの位置。アリーナは左右の端に1つずつ（左上の得点・右上の「あなたの状況」の下）。ドームは奥一面に大きな1枚
  static screens(venue) {
    if (venue === "dome") return [new Rect(96, 66, 608, 96)];
    if (venue === "arena") return [new Rect(22, 150, 156, 88), new Rect(W - 22 - 156, 150, 156, 88)];
    return [];
  }
  // 追加(1.7.1): 奥ほど小さく見える床のマス目
  _floor_grid(s, hz, colA, colB, step = 0.4) {
    s.fill(colB, [0, hz, W, H - hz]);
    const zs = []; for (let k = 0; k < 30; k++) zs.push(0.19 * 1.2 ** k);
    const px = (X, z) => W / 2 + X * 64 / z, py = (z) => hz + 60 / z;
    for (let k = 0; k < zs.length - 1; k++) {
      const z0 = zs[k], z1 = zs[k + 1];
      if (py(z0) - py(z1) < 1.2) break;
      const col = scaleCol(colA, Math.max(0.3, Math.min(1, 1.25 - 0.2 * z1))), n = Math.trunc(W / 2 * z1 / 64 / step) + 2;
      for (let j = -n; j < n; j++) {
        if ((((j + k) % 2) + 2) % 2) continue;
        const X0 = j * step, X1 = (j + 1) * step;
        draw.polygon(s, col, [[px(X0, z1), py(z1)], [px(X1, z1), py(z1)], [px(X1, z0), py(z0)], [px(X0, z0), py(z0)]]);
      }
    }
  }
  // 追加(1.7.1): アリーナの背景（画像が読めないときの予備。スクリーンは左右の端）
  _paint_arena() {
    const s = new Surface(W, H, { res: 1 }), hz = Math.trunc(C.CLUB_VIEW_HORIZON);
    vgrad1(s, 0, 0, W, H, [10, 8, 20], [26, 14, 34]);
    for (let r = 0; r < 8; r++) draw.ellipse(s, scaleCol([36, 22, 46], 0.6 + 0.06 * r), [-200 + r * 10, 40 + r * 22, W + 400 - r * 20, 300 - r * 16], 6);
    draw.line(s, [60, 56, 70], [0, 18], [W, 18], 4);
    for (let x = 30; x < W; x += 70) addGlow(s, glow(20, [60, 30, 60], 1.6), x, 22);
    for (const r of Scenery.screens("arena")) {
      draw.rect(s, [8, 8, 12], r.inflate(10, 10), 0, 4); draw.rect(s, [70, 30, 70], r);
      draw.line(s, [40, 40, 50], [r.centerx, r.bottom + 5], [r.centerx, r.bottom + 40], 4);
    }
    this._floor_grid(s, hz + 20, [30, 18, 36], [16, 10, 22], 0.7);
    this._stage_floor(s, [24, 20, 28], [16, 12, 20], [255, 90, 170], [255, 150, 210]);
    paintVignette(s, 0.6);
    return s;
  }
  _stage_floor(s, top, plank, trim, lightCol = [255, 236, 190]) {
    const edge = C.CLUB_STAGE_EDGE.map(([x, y]) => [Math.trunc(x), Math.trunc(y)]);
    draw.polygon(s, top, [...edge, [W, H], [0, H]]);
    for (let i = -12; i < 13; i++) { const xb = W / 2 + i * 62, xt = W / 2 + i * 46; draw.line(s, plank, [Math.trunc(xt), Math.trunc(edgeY(xt)) + 2], [Math.trunc(xb), H], 1); }
    draw.lines(s, trim, false, edge, 3);
    const g = glow(18, [110, 80, 58], 2);
    for (let fx = 30; fx < W; fx += 62) { const fy = Math.trunc(edgeY(fx)); addGlow(s, g, fx, fy); draw.circle(s, lightCol, [fx, fy], 3); }
  }
  // 第10章：野外ステージ（夜空と星。都市は画像を重ねる）
  _paint_night(city) {
    const s = new Surface(W, H, { res: 1 }), sky = (city && city.sky) || [[10, 14, 40], [60, 34, 86]];
    vgrad1(s, 0, 0, W, 300, sky[0], sky[1]);
    const rng = new Rng(10);
    for (let i = 0; i < 120; i++) { const x = rng.randrange(W), y = rng.randrange(0, 200); s.fill(scaleCol([255, 255, 240], rng.uniform(0.3, 1)), [x, y, 1, 1]); }
    for (const x of [6, W - 22]) { draw.rect(s, [20, 20, 26], [x, 0, 16, 360]); for (let y = 0; y < 360; y += 16) draw.line(s, [60, 60, 70], [x, y], [x + 16, y + 16], 1); }
    draw.rect(s, [20, 20, 26], [0, 0, W, 14]);
    const hz = 262; vgrad1(s, 0, hz, W, H - hz, [24, 18, 34], [12, 10, 18]);
    this._stage_floor(s, [26, 22, 30], [18, 16, 22], [255, 220, 150], [255, 230, 180]);
    return s;
  }
  _night_city(s, city) {
    if (!city) return;
    const im = this._imgs.get(`cities/${city.id}.png`);
    if (im) s.x.drawImage(im, 0, 0, W, H); else this.request(`cities/${city.id}.png`);
    addGlow(s, glow(220, scaleCol(city.light || [255, 210, 140], 0.16), 1.4), W / 2, 272);
  }
}

// =====================================================
// プレイ中の3層（背景・観客・照明）。PlayStage から呼ばれる
//   cfg：story.json の stage（bg・audience・max・light・extras など）。audience=false はリハーサル（観客なし）
// =====================================================
export class StoryStage {
  constructor(scenery, art, cfg, sizes, { audience = true, city = null, posters = null, label = "", passText = "", bandSprites = [] } = {}) {
    this.sc = scenery; this.art = art; this.cfg = { ...(cfg || {}) };
    this.venue = this.cfg.bg || "tmc";
    this.kind = audience ? (this.cfg.audience || "people") : "none";
    this.audience_on = !!audience;
    this.extras = [...(this.cfg.extras || [])];
    if (!audience) this.extras = this.extras.filter((e) => !["scout", "judges", "elderly"].includes(e));   // リハーサル：人は出さない。会場の機材は残す
    this.city = city; this.posters = [...(posters || [])];
    this.label = label; this.pass_text = passText;
    this.messages = null;   // 照明の段階が上がったときの一言（6つ。1つ目は使わない）
    this.band_sprites = bandSprites || [];
    const tbl = (sizes || {})[this.kind === "dots" ? "dots" : this.kind === "mirror" ? "mirror" : "people"] || {};
    this.max_n = Math.trunc(this.cfg.max_n || tbl[this.cfg.max || "少"] || 40);
    this.is_tmc = this.venue === "tmc";
    this.bg = null; this.t = 0; this.score = 0; this.sway = 0; this.shown_dots = 0; this._overlay = null; this._scr = new Map();
  }
  ensure(ps) {
    if (this.bg) return;
    ps.ensure();
    let bg;
    if (this.is_tmc) { bg = ps.bg.copy(); this._paint_back_extras(bg); }
    else {
      const view = new Surface(W, H, { res: 1 }); view.blit(this.sc.image(this.venue, this.city), [0, 0]);
      this._paint_back_extras(view);
      bg = toneSurface(view, C.CLUB_VIEW_SATURATION, Math.max(C.CLUB_VIEW_BRIGHTNESS, VENUE_BRIGHTNESS));
      this.art.shade_rect(bg, [8, 10, 236, 116], [0, 0, 0, 120], 10);   // 左上のスコア表示の下の板
    }
    this._paint_lit_extras(bg);
    this.bg = bg;
    const light = this.cfg.light || "darkred";
    let col = LIGHT_COLS[light];
    if (light === "city" && this.city) col = scaleCol(this.city.light || [255, 210, 140], 0.26);
    this.wash = null;
    if (col) { this.wash = new Surface(W, H, { res: 1 }); vgrad1(this.wash, 0, 0, W, 300, col, [0, 0, 0]); }
    this._build_dots();
    this._front = new Surface(W, H, { alpha: true });
    this._curtain_cut(this._front, bg);
    this._paint_front_extras(this._front);
    this._front_used = this.venue === "hall" || this.extras.includes("cameras") || (this.extras.includes("elderly") && this.audience_on);
  }
  // 追加(1.7.1): ホールの左右の緞帳を、観客より手前に重ねる（客席の人が幕の上に乗らないように）
  _curtain_cut(front, src) {
    if (this.venue !== "hall") return;
    const c = front.x; c.save(); c.beginPath();
    for (const [x0, d] of [[0, 1], [W, -1]]) { c.moveTo(x0, 0); c.lineTo(x0 + d * 72, 0); c.lineTo(x0 + d * 60, 360); c.lineTo(x0, 360); c.closePath(); }
    c.clip(); c.drawImage(src.c, 0, 0, W, H); c.restore();
  }
  _paint_back_extras(s) {
    if (this.extras.includes("scout")) {   // 第2章：奥の席のスーツとサングラスの人
      const cx = 712, fy = 206, k = 0.9;
      person(s, cx, fy, k, [16, 16, 26], [214, 170, 90], 0);
      draw.polygon(s, [60, 64, 90], [[cx - 6, fy - 34], [cx, fy - 22], [cx + 6, fy - 34]]);
      draw.rect(s, [230, 230, 240], [cx - 8, fy - 48, 16, 3]);
    }
    if (this.extras.includes("judges")) {   // 第4章：審査員3人（真ん中が社長）
      const hz = Math.trunc(C.CLUB_VIEW_HORIZON) + 20;
      [280, 400, 520].forEach((x, i) => person(s, x, hz + 2, i === 1 ? 0.95 : 0.85, [14, 14, 18], [160, 150, 170], [0, 4, 2][i]));
    }
  }
  _paint_lit_extras(s) {
    if (this.cfg.sign) {   // 追加(1.7.1): 会場の看板（デビューライブ「祝！デビュー！…」）
      try {
        const text = String(this.cfg.sign), f = this.art.F.m_sm, t = f.render(text, true, [255, 236, 246]);
        const r = new Rect(0, 0, Math.max(220, t.w + 40), 44); r.x = Math.floor(W / 2 - r.w / 2); r.y = 92 - 22;
        addGlow(s, glow(Math.max(70, Math.floor(r.w / 2)), [90, 20, 56], 1.4), r.centerx, r.centery);
        draw.rect(s, [34, 8, 20], r, 0, 8); draw.rect(s, [255, 90, 160], r, 3, 8); draw.rect(s, [255, 190, 220], r.inflate(-8, -8), 1, 6);
        const gt = f.render(text, true, [150, 30, 80]);
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) s.blit(gt, [r.centerx - Math.floor(t.w / 2) + dx, r.centery - Math.floor(t.h / 2) + dy], null, "add");
        s.blit(t, [r.centerx - Math.floor(t.w / 2), r.centery - Math.floor(t.h / 2)]);
      } catch {}
    }
    if (this.extras.includes("posters") && this.posters.length) {
      const spots = [[30, 128], [84, 128], [138, 128], [196, 128], [600, 142], [652, 142], [704, 142]];
      this.posters.slice(0, spots.length).forEach((p, i) => { s.blit(posterImage(p.title || "", p.sub || "", p.col || [214, 40, 60], [34, 44], p.art || null, p.band || ""), spots[i], null, null, 0.67); });
    }
    if (this.extras.includes("onair")) {   // 第8章：ON AIR のランプ
      const r = new Rect(346, 76, 108, 30);
      addGlow(s, glow(90, [110, 16, 20], 1.5), r.centerx, r.centery);
      draw.rect(s, [230, 30, 40], r, 0, 6); draw.rect(s, [255, 170, 170], r, 2, 6);
      this.art.text_c(s, this.art.F.g_sm, "ON AIR", [255, 245, 245], r.centerx, r.y + 6);
    }
    if (this.extras.includes("judges")) {
      const hz = Math.trunc(C.CLUB_VIEW_HORIZON) + 20;
      for (const x of [280, 400, 520]) addGlow(s, glow(26, [60, 56, 40], 1.6), x + 30, hz + 4);
    }
  }
  _paint_front_extras(s) {
    if (this.extras.includes("cameras")) {   // 第8章：カメラ3台
      for (const [x, y, k, d] of [[126, 330, 1, 1], [680, 330, 1, -1], [232, 232, 0.6, 1]]) {
        const c = [18, 18, 22, 255], e = [110, 110, 130, 255], lw = Math.max(2, Math.trunc(4 * k));
        draw.line(s, c, [x, y], [x - Math.trunc(26 * k), y + Math.trunc(60 * k)], lw);
        draw.line(s, c, [x, y], [x + Math.trunc(26 * k), y + Math.trunc(60 * k)], lw);
        draw.line(s, c, [x, y], [x, y + Math.trunc(60 * k)], lw);
        const body = new Rect(x - Math.trunc(30 * k), y - Math.trunc(34 * k), Math.trunc(60 * k), Math.trunc(34 * k));
        draw.rect(s, c, body, 0, 4); draw.rect(s, e, body, 1, 4);
        draw.rect(s, c, [body.centerx + d * Math.trunc(28 * k) - Math.trunc(12 * k), body.y + Math.trunc(6 * k), Math.trunc(24 * k), Math.trunc(22 * k)], 0, 3);
        draw.circle(s, [255, 40, 40, 255], [body.x + Math.trunc(8 * k), body.y + Math.trunc(6 * k)], Math.max(2, Math.trunc(3 * k)));
      }
    }
    if (this.extras.includes("elderly") && this.audience_on) {   // 終章：少し年をとった常連（杖・丸い背中）
      for (const [x, y, k, kind] of [[150, 352, 0.95, 4], [664, 346, 0.95, 1], [726, 318, 0.75, 6]]) person(s, x, y, k, [12, 5, 9, 255], [206, 92, 136, 255], kind, false, true, true);
    }
  }
  // 観客：ペンライト・光の粒・鏡の影
  _build_dots() {
    const rng = new Rng(77); this.dots = [];
    if (this.kind === "dots") {
      const [y0, y1] = this.venue !== "night" ? [170, 392] : [268, 392];
      let tries = 0;
      while (this.dots.length < this.max_n && tries < this.max_n * 40) {
        tries++;
        const y = rng.uniform(y0, y1), x = rng.uniform(4, W - 4);
        if (y > edgeY(x) - 6) continue;
        if (x < 124 && y > 350) continue;   // カメラ映像
        if (x > 590 && y < 186) continue;   // 「あなたの状況」
        this.dots.push([x, y, rng.uniform(0, TAU), rng.random()]);
      }
      rng.shuffle(this.dots);
      this.pen = (this.cfg.dot_style || "grain") === "penlight";
      this.dot_imgs = this.pen ? [glow(7, [120, 30, 80], 1.6), glow(10, [150, 40, 100], 1.7)] : [glow(5, [90, 80, 70], 1.6), glow(8, [120, 100, 70], 1.8), glow(6, [100, 60, 90], 1.6)];
    } else if (this.kind === "mirror") {
      const spots = [[108, 250], [304, 250], [498, 250], [692, 250], [60, 246], [252, 246], [548, 246], [742, 246]];
      this.dots = spots.slice(0, this.max_n).map(([x, y]) => [x, y, rng.uniform(0, TAU), rng.random()]);
    }
  }
  _target(score) { const per = Math.max(1, Math.ceil(this.max_n / 10)); return Math.min(this.max_n, Math.trunc(score / 100000) * per); }
  // 毎フレーム（PlayStage.update から）
  update(dt, score, isMax, ps) {
    this.t += dt; this.score = score;
    this.sway = isMax ? Math.min(1, this.sway + dt / 0.15) : Math.max(0, this.sway - dt / 0.6);
    if (this.kind === "people" && ps.crowd) {
      const per = Math.max(1, Math.ceil(this.max_n / 10));
      ps.crowd.update(dt, this._target(score), isMax ? 1 : 0, 0.8 / per);
    } else if (this.kind === "dots" || this.kind === "mirror") {
      const want = this._target(score);
      if (this.shown_dots < want) this.shown_dots = Math.min(want, this.shown_dots + dt * Math.max(8, want * 1.5));
    }
    if (ps.crowd && this.kind !== "people") ps.crowd.update(dt, 0, 0, 0.04);
  }
  // 描画（PlayStage.draw_back から）
  draw_back(screen, ps) {
    this.ensure(ps);
    if (this.kind === "people" && ps.crowd && ps.crowd.ok) ps.crowd.draw_scene(screen, this.bg, ps.shade, ps.shade_pos);
    else {
      screen.blit(this.bg, [0, 0]);
      if (this.kind === "dots") this._draw_dots(screen);
      else if (this.kind === "mirror") this._draw_mirror(screen);
      screen.blit(ps.shade, ps.shade_pos);
    }
    if (this.extras.includes("screens")) this._draw_screens(screen);
    if (this._front_used) screen.blit(this._front, [0, 0]);
    if (this.wash) screen.blit(this.wash, [0, 0], null, "add", 0.55 + 0.45 * Math.min(1, this.score / 800000));
  }
  _draw_dots(screen) {
    const n = Math.trunc(this.shown_dots); if (n <= 0) return;
    const t = this.t, fast = 1 + 2 * this.sway, c = screen.x;
    if (this.pen) {
      c.save(); c.strokeStyle = "rgb(255,120,190)"; c.lineWidth = 2; c.beginPath();
      const tips = [];
      this.dots.slice(0, n).forEach(([x, y, ph], i) => {
        const a = Math.sin(t * 2.4 * fast + ph) * (0.35 + 0.35 * this.sway), tx = x + Math.sin(a) * 9, ty = y - Math.cos(a) * 9;
        tips.push([tx, ty, i]); c.moveTo(x, y); c.lineTo(tx, ty);
      });
      c.stroke(); c.restore();
      for (const [tx, ty, i] of tips) screen.blit(this.dot_imgs[i % 2], [Math.trunc(tx) - 8, Math.trunc(ty) - 8], null, "add");
    } else {
      const sm = [];
      this.dots.slice(0, n).forEach(([x, y, ph, r], i) => {
        const tw = 0.6 + 0.4 * Math.sin(t * (1.5 + r * 2) * fast + ph), img = this.dot_imgs[i % 3];
        if (tw > 0.35) screen.blit(img, [Math.trunc(x) - Math.floor(img.w / 2), Math.trunc(y) - Math.floor(img.h / 2)], null, "add");
        sm.push([x, y, i]);
      });
      c.save();
      c.fillStyle = "rgb(255,236,214)"; for (const [x, y, i] of sm) if (i % 3 !== 2) c.fillRect(Math.trunc(x), Math.trunc(y), 2, 2);
      c.fillStyle = "rgb(255,170,220)"; for (const [x, y, i] of sm) if (i % 3 === 2) c.fillRect(Math.trunc(x), Math.trunc(y), 2, 2);
      c.restore();
    }
  }
  // 鏡に映るメンバー（と練習生）の影。得点で増え、MAX のあいだ揺れる
  _draw_mirror(screen) {
    const n = Math.trunc(this.shown_dots);
    this.dots.slice(0, n).forEach(([x, y, ph], i) => {
      const dx = Math.sin(this.t * 3 + ph) * 4 * this.sway;
      person(screen, x + dx, y, i < 4 ? 1.25 : 1, [52, 56, 70], [120, 128, 150], i, this.sway > 0.6 && i % 2 === 0);
    });
  }
  // 大型スクリーン（バンドが映る。ピンクに光る）。修正(1.7.1): アリーナは左右に1人ずつ、ドームは奥の大きな1枚に全員
  _draw_screens(screen) {
    Scenery.screens(this.venue).forEach((r, j) => {
      draw.rect(screen, [8, 8, 12], r.inflate(10, 10), 0, 4);
      if (this.venue !== "arena") for (const x of [r.x + 40, r.right - 40]) draw.line(screen, [40, 40, 50], [x, r.bottom + 5], [x, r.bottom + 30], 4);
      screen.fill([40, 10, 34], r);
      const sps = this.band_sprites;
      if (sps.length && r.w > r.h * 3) {   // 大きな画面：メンバー全員を並べて映す
        if (!this._wide) {
          const wide = new Surface(r.w, r.h, { alpha: true }), cell = Math.floor(r.w / Math.max(1, sps.length));
          sps.forEach((sp, i) => {
            const k = r.h * 1.35 / Math.max(1, sp.h), w = Math.max(2, Math.trunc(sp.w * k)), h = Math.max(2, Math.trunc(sp.h * k));
            wide.x.drawImage(sp.c, i * cell + Math.floor(cell / 2) - Math.floor(w / 2), 4, w, h);
          });
          this._wide = wide;
        }
        screen.blit(this._wide, [r.x, r.y]);
      } else if (sps.length) {
        const idx = (Math.trunc(this.t / 2.5) + j * 2) % sps.length;
        let img = this._scr.get(idx);
        if (!img) {
          const sp = sps[idx], k = r.h * 1.4 / Math.max(1, sp.h);
          img = transform.smoothscale(sp, [Math.max(2, Math.trunc(sp.w * k)), Math.max(2, Math.trunc(sp.h * k))], 1); this._scr.set(idx, img);
        }
        screen.blit(img, [r.centerx - Math.floor(img.w / 2), r.y + 4], [0, 0, img.w, r.h - 4]);
      }
      const v = Math.trunc(40 + 30 * (0.5 + 0.5 * Math.sin(this.t * 3 + j)));
      screen.fill([v, 10, Math.trunc(v / 2)], r, "add");
      draw.rect(screen, [255, 120, 190], r, 2);
    });
  }
  // 追加(1.7.1): ステージのイメージ（入口の「今回のステージ」・ポスターの絵。プレイ中の絵を止めたもの）
  preview(level = 0.85, bright = 0.8) {
    const base = new Surface(W, H, { res: 1 });
    if (this.is_tmc) base.blit(this.sc.tmc_view ? this.sc.tmc_view() : this.sc._plain("tmc"), [0, 0]);
    else base.blit(this.sc.image(this.venue, this.city), [0, 0]);
    this._paint_back_extras(base);
    const s = toneSurface(base, 0.95, bright);
    this._paint_lit_extras(s);
    this._build_dots();
    const rng = new Rng(5);
    if (this.kind === "people") {
      const n = Math.max(6, Math.trunc(Math.min(this.max_n, 80) * level * 0.6)), hz = Math.trunc(C.CLUB_VIEW_HORIZON), spots = [];
      let tries = 0;
      while (spots.length < n && tries < n * 60) {
        tries++;
        const y = rng.uniform(hz + 40, H - 30), x = rng.uniform(10, W - 10);
        if (y > edgeY(x) - 4 || Math.abs(x - W / 2) <= C.laneHalf(y) + 24) continue;
        spots.push([x, y]);
      }
      spots.sort((a, b) => a[1] - b[1]).forEach(([x, y], i) => person(s, x, y, 0.55 + 0.6 * (y - hz) / Math.max(1, H - hz), [14, 6, 10], [206, 92, 136], i % 7, i % 3 === 0));
    } else if (this.kind === "dots" || this.kind === "mirror") {
      this.shown_dots = this.dots.length * level; this.t = 1.3; this.sway = 0.3;
      if (this.kind === "dots") this._draw_dots(s); else this._draw_mirror(s);
    }
    if (this.extras.includes("screens")) { this.t = 0; this._draw_screens(s); }
    const front = new Surface(W, H, { alpha: true, res: 1 });
    this._curtain_cut(front, s);
    this._paint_front_extras(front);
    s.blit(front, [0, 0]);
    const light = this.cfg.light || "darkred";
    let col = LIGHT_COLS[light];
    if (light === "city" && this.city) col = scaleCol(this.city.light || [255, 210, 140], 0.26);
    if (col) { const wash = new Surface(W, H, { res: 1 }); vgrad1(wash, 0, 0, W, 300, col, [0, 0, 0]); s.blit(wash, [0, 0], null, "add"); }
    this.t = 0; this.sway = 0; this.shown_dots = 0;
    return s;
  }
  // 上に重ねる表示（章の名前・合格ライン）
  draw_overlay(screen) {
    if (!(this.label || this.pass_text)) return;
    if (!this._overlay) {
      const F = this.art.F;
      const f = F.m_sm.size(this.label)[0] > 300 ? F.m_xs : F.m_sm;   // 長い章の名前は小さい字で
      const imgs = [[this.label, [255, 214, 120], f], [this.pass_text, [255, 236, 226], F.m_xs]].filter(([t]) => t).map(([t, c, ff]) => ff.render(t, true, c));
      const w = Math.max(10, ...imgs.map((i) => i.w)) + 24, h = imgs.reduce((a, i) => a + i.h, 0) + 8 + 2 * imgs.length;
      const o = new Surface(w, h, { alpha: true });
      draw.rect(o, [14, 4, 10, 190], [0, 0, w, h], 0, 10); draw.rect(o, [240, 110, 156, 255], [0, 0, w, h], 1, 10);
      let y = 4; for (const i of imgs) { o.blit(i, [Math.floor((w - i.w) / 2), y]); y += i.h + 2; }
      this._overlay = o;
    }
    screen.blit(this._overlay, [Math.floor(W / 2 - this._overlay.w / 2), 8]);
  }
}

// =====================================================
// 立ち絵（assets/story/characters の画像。300×300）
// =====================================================
export class Portraits {
  constructor(scenery, characters) { this.sc = scenery; this.chars = characters || {}; this._c = new Map(); }
  paths() {
    const out = [];
    for (const ch of Object.values(this.chars)) for (const p of Object.values((ch && ch.images) || {})) out.push(p);
    return out;
  }
  get(who, face = "normal", scale = 1) {
    const key = `${who}|${face}|${scale}`;
    let s = this._c.get(key); if (s) return s;
    const imgs = (this.chars[who] || {}).images || {}, rel = imgs[face] || imgs.normal || ((this.chars.shadow || {}).images || {}).normal;
    const im = rel ? this.sc._imgs.get(rel) : null;
    if (!im) { if (rel) this.sc.request(rel); return null; }
    const w = Math.round(300 * scale), h = Math.round(300 * scale);
    s = new Surface(w, h, { alpha: true }); s.x.clearRect(0, 0, w, h); s.x.drawImage(im, 0, 0, w, h);
    this._c.set(key, s);
    return s;
  }
}
