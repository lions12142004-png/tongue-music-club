// =====================================================
// story.js — ストーリーモード（PC版 1210_5 の story.py の移植）
//   無名の5人組バンド「Tongue Fingers」のボーカルとして、ジャズ喫茶 TMC からワールドツアーを目指す。
//   ・年齢と挑戦回数（1回の挑戦で +2歳。12回で引退）、章の進め方、曲の候補の選択
//   ・会話（立ち絵＋セリフ）、リハーサル、終章（最後のTMCライブ）とエンディング、記録、2周目（再結成）
//   ・セーブ：この端末（IndexedDB の story:<ID>）と、スプレッドシート（送信待ちの「story」。PC版と同じ）
//   ・名前・セリフ・章の設定は assets/story/story.json から読む（PC版の story.json と同じもの）
//   ・判定・得点・ノーツの処理には触らない。プレイは本体に「曲・難易度・会場」を渡して、終わったら得点を受け取るだけ
// =====================================================
import { W, H, Rect, Surface, Font, draw, transform } from "./pg.js";
import * as C from "./cfg.js";
import { dbGet, dbSet } from "../storage.js";
import { Scenery, StoryStage, Portraits, Fireworks, posterImage, gaugeSize, retireGauge, STORY_DIR } from "./story_stage.js";
// 修正(1.7.1): PC版 1213_3 に合わせた（9章＋終章、ワールドツアーの章は bg が night の章、凱旋ライブの称号、
//   会場の看板・ポスターの絵・ホールの緞帳・スクリーンの位置、入口の「今回のステージ」ともらえる称号）

const RANK_ORDER = ["C", "B", "A", "S"];
const NAME_OK = /[ぁ-んァ-ヶー一-龠々〆ヵヶA-Za-z0-9_\-ａ-ｚＡ-Ｚ０-９]/;
const NAME_MAX = 8;
const FADE_SEC = 0.25, TYPE_SEC = 0.035;
const PINK = [255, 150, 188], PINK_DEEP = [240, 110, 156], CREAM = [252, 236, 226], GOLD = [241, 196, 15], INK = [58, 26, 32], INK_SUB = [132, 92, 96], SUB = [214, 180, 190];
const POSTER_COLS = [[214, 40, 60], [160, 30, 90], [230, 90, 160], [60, 80, 170], [200, 150, 40], [40, 120, 150]];   // 修正(1.7.1): ポスターの章の順に使う色
const R = (x, y, w, h) => new Rect(x, y, w, h);
const NO_HEAD = "、。，．・：；？！ー」』）〕】…‥!?)]";

// 日本語の折り返し。修正(1.7.3): 言葉の途中では改行しない
//   ・Intl.Segmenter で単語に分け、助詞などの短いひらがな（は・が・を・てる…）と句読点は前の言葉にくっつけて「かたまり」にする
//   ・漢字が続く言葉（練習生 など）はまとめる。「（ などの開きかっこは次の言葉にくっつける。英語は単語の途中で切らない
//   ・かたまりが1行より長いときだけ、その中を1文字ずつ折り返す（行頭に「、。」などを置かない）
const NO_TAIL = "「『（〔【([";
const SMALL = /^[ぁ-ゖー〜～っ]{1,3}$/;   // 前の言葉にくっつける短いひらがな
const PUNCT = /^[、。，．・：；？！ー」』）〕】…‥!?)\]\s,.:;'’”"]+$/;
let _seg = null;
try { _seg = new Intl.Segmenter("ja", { granularity: "word" }); } catch { _seg = null; }
function chunks(para) {
  if (!_seg) return [...para];
  const out = [];
  for (const { segment: t } of _seg.segment(para)) {
    const prev = out.length ? out[out.length - 1] : null;
    if (prev !== null && (PUNCT.test(t) || (/[一-龠々〆ヵヶ]$/.test(prev) && /^[一-龠々〆ヵヶ]/.test(t)) || NO_TAIL.includes(prev.slice(-1)) || (SMALL.test(t) && !/^\s/.test(t) && !/\s$/.test(prev) && !NO_HEAD.includes(prev.slice(-1)))))
      out[out.length - 1] = prev + t;
    else out.push(t);
  }
  return out;
}
function charWrap(font, text, width, lines, cur) {
  for (const ch of text) {
    if (font.size(cur + ch)[0] <= width || !cur) cur += ch;
    else if (NO_HEAD.includes(ch)) cur += ch;
    else { lines.push(cur); cur = ch; }
  }
  return cur;
}
export function wrap(font, text, width) {
  const lines = [];
  for (const para of String(text).split("\n")) {
    let cur = "";
    for (let c of chunks(para)) {
      if (font.size(cur + c)[0] <= width) { cur += c; continue; }
      if (cur && font.size(c.trimStart())[0] <= width) { lines.push(cur.trimEnd()); cur = c.trimStart(); continue; }
      cur = charWrap(font, cur ? c : c, width, lines, cur);   // 1行に入らない長いかたまりだけ、1文字ずつ
    }
    lines.push(cur.trimEnd());
  }
  return lines;
}

// ---------------- story.json ----------------
export class StoryData {
  constructor(d) {
    this.ok = !!d; this.err = d ? "" : "story.json を読めません";
    this.d = d || {};
    this.names = { ...(this.d.names || {}) };
    const a = this.d.age || {};
    this.age0 = Number(a.start ?? 20); this.age_step = Number(a.per_try ?? 2); this.max_tries = Number(a.max_tries ?? 12);
    this.chapters = {}; for (const c of this.d.chapters || []) this.chapters[Number(c.no)] = c;
    const nos = Object.keys(this.chapters).map(Number);
    this.n_chapters = nos.length ? Math.max(...nos) : 0;
    // 修正(1.7.1): ワールドツアーの章（都市が変わる章）は、stage の bg が night の章。凱旋ライブの称号は「章の数＋1」の番号で持つ
    this.tour_ch = nos.sort((a, b) => a - b).find((n) => ((this.chapters[n].stage || {}).bg) === "night") ?? null;
    this.final_title_ch = this.n_chapters + 1;
    this.cities = [...((this.d.world_tour || {}).cities || [])];
    this.final = this.d.final || {};
  }
  fill(text, extra = null) {   // セリフの {player} などを名前に置き換える（知らない目印はそのまま）
    const vals = { ...this.names, ...(extra || {}) };
    return String(text ?? "").replace(/\{([a-z0-9_]+)\}/g, (m, k) => (k in vals ? String(vals[k]) : m));
  }
  song_title(n) { return (this.d.songs || {})[String(n)] || String(n); }
  diff_label(d) { return (this.d.difficulty_label || {})[d] || d; }
  chapter_songs(ch) { return ((this.chapters[ch] || {}).songs || []).map((n) => this.song_title(n)); }
  all_songs() { const s = this.d.songs || {}; return Object.keys(s).sort((a, b) => (Number(a) || 99) - (Number(b) || 99)).map((k) => s[k]); }
  city(i) { return this.cities.length ? this.cities[((i % this.cities.length) + this.cities.length) % this.cities.length] : null; }
  poster(ch) {
    const ps = this.d.posters || {}, t = ps[String(ch)]; if (!t) return null;
    const keys = Object.keys(ps).filter((k) => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b), i = Math.max(0, keys.indexOf(Number(ch)));
    const extras = ((this.chapters[Number(ch)] || {}).stage || {}).extras || [];
    return { title: this.fill(t), sub: extras.includes("onair") ? "ON AIR" : "LIVE", col: POSTER_COLS[i % POSTER_COLS.length], band: this.names.band || "", ch: Number(ch) };
  }
}

// ---------------- セーブ（この端末と、スプレッドシート） ----------------
//   挑戦回数（total_attempts）が多いほうを正とする（やり直しで年齢を戻せないように）
class StorySave {
  constructor(app) { this.app = app; this.namer = null; }
  get sync() { return this.app.sync; }
  now() { return this.sync.nowStr(); }
  fresh(data, uid, lap = 1) {
    return { v: 1, user: uid, lap, phase: "trial", chapter: 1, age: data.age0, attempts: 0, misses: 0, cleared: 0, best_all: 0, total_attempts: 0,
      pending: null, ch10_tries: 0, cities_done: [], legacy_poster: null, call_name: "", final_kind: "", history: [], titles: [], equipped_title: "",
      updated_at: this.now(), unsent: false };
  }
  async loadLocal(uid) { try { const st = await dbGet("story:" + uid); return st && typeof st === "object" && st.user === uid ? st : null; } catch { return null; } }
  loadRemote(uid) { try { const st = this.sync.storyLoad ? this.sync.storyLoad(uid) : null; return st && typeof st === "object" && st.user === uid ? st : null; } catch { return null; } }
  async load(data, uid) {
    const local = await this.loadLocal(uid), remote = this.loadRemote(uid), cands = [local, remote].filter(Boolean);
    if (!cands.length) return [this.fresh(data, uid), "new"];
    const key = (s) => [Number(s.total_attempts || 0), String(s.updated_at || "")];
    const best = cands.reduce((a, b) => { const [ka, kb] = [key(a), key(b)]; return kb[0] > ka[0] || (kb[0] === ka[0] && kb[1] > ka[1]) ? b : a; });
    const base = { ...this.fresh(data, uid), ...JSON.parse(JSON.stringify(best)) };
    if (local && remote && best === remote && local.call_name && !base.call_name) base.call_name = local.call_name;
    const src = best === remote && remote !== local ? "remote" : "local";
    if (src === "remote") { base.unsent = false; this.writeLocal(uid, base); }
    else if (base.unsent) this.push(uid, base);
    return [base, src];
  }
  writeLocal(uid, st) { return dbSet("story:" + uid, JSON.parse(JSON.stringify(st))).catch((e) => console.warn("[ストーリー] セーブできませんでした", e)); }
  push(uid, st) {
    if (!this.sync.enabled || !this.sync.storySave) return false;
    try { const s = { ...st }; delete s.unsent; return this.sync.storySave(uid, JSON.parse(JSON.stringify(s))) !== null; }
    catch (e) { console.warn("[ストーリー] スプレッドシートへ送れませんでした", e); return false; }
  }
  save(uid, st) {
    if (this.namer) for (const t of st.titles || []) { try { t.name = this.namer(Number(t.chapter || 0)) || t.name || ""; } catch {} }
    st.updated_at = this.now();
    st.unsent = !this.push(uid, st);   // 送信待ちに入れば、あとは送信待ちが届けてくれる
    this.writeLocal(uid, st);
  }
}

// =====================================================
// ストーリーモード本体
// =====================================================
export class Story {
  constructor(app, json) {
    this.app = app;
    this.data = new StoryData(json);
    this.saver = new StorySave(app); this.saver.namer = (ch) => this.title_name(ch);
    this.scenery = new Scenery(app.club.art);
    this.portraits = new Portraits(this.scenery, this.data.d.characters || {});
    this.scenery.tmc_view = () => (this._tmcView ||= app.club.stage._paint_view());   // ステージから客席を見た店内（明るい絵）
    this._stage_imgs = new Map(); this._poster_arts = new Map(); this._thumbs = new Map();
    this.uid = null; this.st = null;
    this.view = "hub"; this.view_t = 0; this.t = 0; this.dlg = null; this.msg = ""; this.msg_t = 0;
    this.result = null; this.fireworks = null; this.card = null; this.songs_mode = "trial"; this.after_name = null; this.playing = null;
    this._remote_t = 0; this.record = null; this._ending_bg = null; this._loading = null;
    // 絵を先に読んでおく（800KB ほど）
    const paths = this.portraits.paths();
    for (const v of ["arena", "audition", "dome", "hall", "lesson", "livehouse", "studio"]) paths.push(`backgrounds/${v}.png`);
    for (const c of this.data.cities) paths.push(`cities/${c.id}.png`);
    this.scenery.preload(paths);
  }
  static async load(app) {
    let json = null;
    try { json = await (await fetch(STORY_DIR + "story.json", { cache: "no-cache" })).json(); } catch (e) { console.warn("[ストーリー] story.json を読めません", e); }
    return new Story(app, json);
  }
  get F() { return this.app.club.F; }
  get art() { return this.app.club.art; }

  // ---------------- 本体から ----------------
  // ログインしたとき・入口を開くとき：セーブを読み込む（途中で閉じた挑戦は失敗として数える）
  async set_user(uid) {
    if (this.uid !== uid) this.st = null;
    this.uid = uid;
    if (!uid) { this.st = null; return; }
    const [st, src] = await this.saver.load(this.data, uid);
    if (this.uid !== uid) return;
    this.st = st;
    this._settle_pending();
    console.log(`[ストーリー] セーブを読み込みました（${src}）：第${st.lap}期 第${st.chapter}章 ${st.age}歳 挑戦${st.attempts}回`);
  }
  _settle_pending() {
    if (this.st && this.st.pending) {
      const pend = this.st.pending;
      console.log(`[ストーリー] 前回、第${pend.chapter}章の挑戦の途中で終わっていたので、失敗として数えます`);
      this.st.pending = null; this.st.misses = Number(this.st.misses || 0) + 1; this.st.retry_ch = pend.chapter;
      this._check_retire();
      this.saver.save(this.uid, this.st);
    }
    this._fit_chapters();
  }
  // 修正(1.7.1): 章の数を変えたとき（10章→9章など）、前のセーブの章の番号が今の章の数を超えないようにする
  _fit_chapters() {
    const st = this.st, n = this.data.n_chapters;
    if (!st || !n || st.phase === "final") return;
    if (Number(st.chapter || 1) > n) { st.chapter = n; st.retry_ch = null; this.saver.save(this.uid, st); }
  }
  // スプレッドシートのセーブの方が進んでいたら（別の端末で遊んだ）、そちらに切り替える
  adopt_remote(quiet = false) {
    if (!this.st || !this.uid || this.st.pending) return false;
    const r = this.saver.loadRemote(this.uid); if (!r) return false;
    const a = Number(r.total_attempts || 0), b = Number(this.st.total_attempts || 0);
    if (a < b || (a === b && String(r.updated_at || "") <= String(this.st.updated_at || ""))) return false;
    const base = { ...this.saver.fresh(this.data, this.uid), ...JSON.parse(JSON.stringify(r)) };
    if (!base.call_name && this.st.call_name) base.call_name = this.st.call_name;
    base.unsent = false;
    this.saver.writeLocal(this.uid, base);
    this.st = base;
    this._settle_pending();
    if (!quiet) { this.msg = "ほかの端末で進めた続きを読み込みました"; this.msg_t = 3; }
    return true;
  }
  // そのユーザーのセーブを読んでおく（受付に来たとき。称号の画面にストーリーの称号を出すため）
  ensure_user(uid) {
    if (!uid) return Promise.resolve();
    if (this._loading && this._loading_uid === uid) return this._loading;
    if (this.uid === uid && this.st) {   // 受付にいる間も、ほかの端末で進めたセーブ（称号の付け替えなど）を取り込む
      if (this.t_lobby === undefined || performance.now() - this.t_lobby > 2000) { this.t_lobby = performance.now(); this.adopt_remote(true); }
      return Promise.resolve();
    }
    this._loading_uid = uid;
    const p = this.set_user(uid).catch((e) => console.warn("[ストーリー] セーブを読めません", e)).finally(() => { if (this._loading === p) this._loading = null; });
    this._loading = p;
    return p;
  }
  // 受付の「ストーリー」から。読み込みが済んだら true
  async open() {
    if (!this.data.ok) { this.msg = this.data.err; this.msg_t = 4; }
    const uid = this.app.user ? this.app.user.id : null;
    if (uid) await this.ensure_user(uid);
    if (!this.st) return false;
    this.adopt_remote();
    // 追加(1.7.5): いちばん最初に開いたときは、あらすじを見せてから入口へ（名前を聞くときは、名前のあと）
    const first = this.st.prologue_seen ? "hub" : "prologue";
    this.prologue_page = 0;
    if (!this.player_name(true)) this._open_name(first); else this._go(first);
    return true;
  }
  ranking_name() { const p = this.app.sync.myProfile(); return p && p.ranking && p.name ? p.name : null; }
  player_name(strict = false) {
    const n = this.ranking_name(); if (n) return n;
    if (this.st && this.st.call_name) return this.st.call_name;
    return strict ? null : (this.data.names.player_fallback || "ボーカル");
  }

  // ---------------- 状態の計算 ----------------
  remain() { return Math.max(0, this.data.max_tries - Number(this.st.attempts || 0)); }
  gauge() { return this.st ? [Math.min(Number(this.st.attempts || 0), this.data.max_tries), this.data.max_tries] : null; }
  rank_score(rank) { const lv = C.STAGE_LEVEL_SCORES, star = Number((this.data.d.rank_from_star || {})[rank] || 1); return Number(lv[Math.max(0, Math.min(lv.length - 1, star - 1))]); }
  rank_of(score) { let got = null; for (const r of RANK_ORDER) if (score >= this.rank_score(r)) got = r; return got; }
  passed(score, need) { const r = this.rank_of(score); return r !== null && RANK_ORDER.indexOf(r) >= RANK_ORDER.indexOf(need); }
  _check_retire() { const st = this.st; if (st.phase === "trial" && Number(st.attempts) >= this.data.max_tries) { st.phase = "final"; st.final_kind = "retire"; } }
  // 壁のポスター（第5章以降、クリアした章ごと）。2周目以降は前の周の1枚が最初から残る
  _posters(final = false) {
    const out = [], lp = this.st.legacy_poster;
    if (lp && (!final || lp > Number(this.st.cleared || 0))) { const p = this.data.poster(lp); if (p) out.push(p); }
    if (final) for (let ch = 1; ch <= Number(this.st.cleared || 0); ch++) { const p = this.data.poster(ch); if (p) out.push(p); }
    for (const p of out) p.art = this.poster_art(p.ch);   // 修正(1.7.1): ポスターの真ん中に、その章の会場の絵
    return out;
  }
  // ポスターに使う、その章の会場の絵（小さくしたもの）。ワールドツアーは最初の都市
  poster_art(ch) {
    if (!this._poster_arts.has(ch)) {
      let art = null;
      try {
        const [venue] = this._venue(ch);
        if (venue !== "tmc") art = transform.smoothscale(this.stage_image(false, ch, ch === this.data.tour_ch ? this.data.city(0) : null), [200, 120], 1);
      } catch (e) { console.warn("[ストーリー] ポスターの絵を描けません", e); }
      this._poster_arts.set(ch, art);
    }
    return this._poster_arts.get(ch);
  }
  // その章（final なら終章）の会場の絵（800×480。観客・照明つき）。入口の「今回のステージ」とポスターに使う
  stage_image(final = false, ch = null, city = null) {
    const [venue, cfg0] = this._venue(ch, final), cfg = { ...cfg0 };
    if (cfg.sign) cfg.sign = this.data.fill(cfg.sign);
    if (venue === "night" && !city) city = this._city_now();
    const posters = venue === "tmc" ? this._posters(final) : null;
    const key = `${final}|${ch}|${venue}|${city ? city.id : ""}|${(posters || []).map((p) => p.title).join(",")}`;
    let img = this._stage_imgs.get(key);
    if (!img) {
      try {
        img = new StoryStage(this.scenery, this.art, cfg, this.data.d.audience_size || {}, { audience: true, city, posters,
          bandSprites: ((this.app.club.ts.band || {}).members || []).map((m) => m.sprite) }).preview();
      } catch (e) { console.warn("[ストーリー] ステージの絵を描けません", e); img = this._bg(final, ch, city); }
      this._stage_imgs.set(key, img);
      while (this._stage_imgs.size > 3) this._stage_imgs.delete(this._stage_imgs.keys().next().value);
    }
    return img;
  }
  _ch() { return this.data.chapters[Number(this.st.chapter)] || {}; }
  _city_now() { return this.data.city(Number(this.st.ch10_tries || 0)); }   // 第10章：次に挑戦するときの都市
  _extra(city = null) {
    const c = city || (Number(this.st.chapter || 1) === this.data.tour_ch ? this._city_now() : null) || {};
    return { player: this.player_name(), age: this.st.age ?? 20, city: c.name || "", city_en: c.name_en || c.name || "" };
  }
  _venue(ch = null, final = false) {
    const cfg = final ? (this.data.final.stage || {}) : ((this.data.chapters[ch || Number(this.st.chapter)] || {}).stage || {});
    return [cfg.bg || "tmc", cfg];
  }
  _bg(final = false, ch = null, city = null) {
    const [venue] = this._venue(ch, final);
    if (venue === "night" && !city) city = this._city_now();
    const posters = venue === "tmc" ? this._posters(final) : null;
    try { return this.scenery.dialog_bg(venue, venue === "night" ? city : null, posters && posters.length ? posters : null); }
    catch (e) { console.warn("[ストーリー] 背景を描けません", e); const s = new Surface(W, H, { res: 1 }); s.fill([40, 10, 20]); return s; }
  }

  // ---------------- 画面の切り替え ----------------
  _go(view) {
    this.view = view; this.view_t = 0;
    if (view !== "name") this.app.showNameForm(false);
  }
  _dialog(lines, onDone, bg, city = null) {
    lines = (lines || []).filter(Boolean);
    if (!lines.length) { onDone(); return; }
    this.dlg = { lines, i: 0, t: 0, done: onDone, bg, extra: this._extra(city) };
    this._go("dialog");
  }
  _card(big, sub, lines, onNext, bg) { this.card = { big, sub, lines, next: onNext, bg }; this._go("card"); }

  // ---------------- 流れ ----------------
  // 「挑戦する」：章の扉 → 挑戦前の会話 → 曲を選ぶ。失敗して同じ章に再挑戦するときは、扉で「会話を飛ばして曲を選ぶ」も選べる
  begin_trial() {
    const st = this.st;
    if (st.phase === "final") return this.begin_final();
    const ch = Number(st.chapter), c = this._ch(), city = ch === this.data.tour_ch ? this._city_now() : null, bg = this._bg(false, ch, city);
    const need = c.pass || "C";
    const lines = [`難易度：${this.data.diff_label(c.difficulty || "NORMAL")}　／　合格ランク：${need} 以上（${this.rank_score(need).toLocaleString("en-US")}点〜）`];
    if (city) lines.unshift(`今日の都市：${city.name || ""}`);
    const toSongs = () => { this.songs_mode = "trial"; this._go("songs"); };
    // 修正(1.7.6): 挑戦前の会話の最後に、ボーカル（あなた）の掛け声（story.json の rally）
    const rally = this.data.d.rally ? [{ who: "player", face: "smile", name: "{player}", ...this.data.d.rally }] : [];
    const afterCard = () => this._dialog([...(c.intro || []), ...rally], toSongs, bg, city);
    this._card(`第${ch}章`, this.data.fill(c.title || ""), lines, afterCard, bg);
    if (st.retry_ch === ch) this.card.buttons = [["会話を見る", afterCard], ["会話を飛ばして曲を選ぶ", toSongs]];
  }
  begin_rehearsal() { this.songs_mode = "rehearsal"; this._go("songs"); }
  begin_final() {
    const st = this.st; st.phase = "final";
    const label = this.data.final[st.final_kind === "return" ? "label_return" : "label_retire"] || "{age}歳";
    const toSongs = () => { this.songs_mode = "final"; this._go("songs"); };
    this._card(this.data.fill(this.data.final.title || "最後のTMCライブ"), this.data.fill(label, this._extra()), ["好きな曲・難易度を選んでください（合否はありません）"], toSongs, this._bg(true));
  }
  // 曲を選んだ → 本体のプレイへ（置き方の確認をはさむ）
  start_song(title, diff) {
    const st = this.st, mode = this.songs_mode;
    let cfg, chLabel, city = null, passText, row;
    if (mode === "final") {
      cfg = { ...(this.data.final.stage || {}) };
      chLabel = this.data.fill(this.data.final[st.final_kind === "return" ? "label_return" : "label_retire"] || "", this._extra());
      passText = "合否なし";
      row = { mode: "story", story_chapter: "final", story_attempt: st.attempts || 0, story_result: "" };
    } else {
      const ch = Number(st.chapter), c = this._ch(); cfg = { ...(c.stage || {}) };
      city = ch === this.data.tour_ch ? this._city_now() : null;
      const need = c.pass || "C";
      chLabel = `第${ch}章 ${this.data.fill(c.title || "")}` + (city ? `（${city.name || ""}）` : "");
      passText = `合格ライン：ランク ${need}（${this.rank_score(need).toLocaleString("en-US")}点）`;
      row = { mode, story_chapter: ch, story_attempt: "", story_result: "" };
      if (mode === "rehearsal") chLabel = "リハーサル ― " + chLabel;
    }
    if (cfg.sign) cfg.sign = this.data.fill(cfg.sign);   // 追加(1.7.1): 会場の看板の文字
    const comments = mode === "final" ? this.data.final.comments : mode === "rehearsal" ? this.data.d.rehearsal_comments : this._ch().comments;
    const layer = new StoryStage(this.scenery, this.art, cfg, this.data.d.audience_size || {}, {
      audience: mode !== "rehearsal", city, posters: cfg.bg === "tmc" ? this._posters(mode === "final") : null, label: chLabel, passText,
      bandSprites: ((this.app.club.ts.band || {}).members || []).map((m) => m.sprite),
    });
    if (comments) { const ex = this._extra(city); layer.messages = ["", ...comments.slice(0, 5).map((t) => this.data.fill(t, ex))]; }
    const ctx = { mode: mode === "rehearsal" ? "rehearsal" : "story", layer, opening_sub: chLabel, row_fields: row,
      on_start: () => this._on_play_start(), on_end: (score, completed) => this._on_play_end(score, completed) };
    this.playing = { mode, title, diff, chapter: st.chapter, city };
    if (!this.app.storyStartPlay(title, diff, ctx)) { this.msg = "この曲は今は遊べません"; this.msg_t = 3; }
  }
  // 幕が上がりきって曲が始まった瞬間：本番の挑戦なら、年齢と挑戦回数をここで進めて保存する
  _on_play_start() {
    const p = this.playing; if (!p || p.mode !== "trial") return {};
    const st = this.st;
    st.attempts = Number(st.attempts) + 1; st.total_attempts = Number(st.total_attempts || 0) + 1; st.age = Number(st.age) + this.data.age_step;
    if (Number(st.chapter) === this.data.tour_ch) {
      st.ch10_tries = Number(st.ch10_tries || 0) + 1;
      if (p.city && !st.cities_done.includes(p.city.id)) st.cities_done.push(p.city.id);
    }
    st.pending = { chapter: Number(st.chapter), attempt: st.attempts, total: st.total_attempts, at: this.saver.now() };
    this.saver.save(this.uid, st);
    return { mode: "story", story_chapter: Number(st.chapter), story_attempt: st.attempts, story_result: "" };
  }
  // 曲が終わった（completed=true）／中断した（false）。スプレッドシートの記録に足す項目を返す
  _on_play_end(score, completed) {
    const p = this.playing || { mode: "rehearsal", chapter: this.st.chapter, city: null }, st = this.st, mode = p.mode;
    score = Math.trunc(score);
    if (mode === "rehearsal") {
      this.result = { mode, score, rank: this.rank_of(score), completed, cheered: false };
      this._go(completed ? "result" : "hub");
      return { mode: "rehearsal", story_chapter: p.chapter, story_attempt: "", story_result: "" };
    }
    if (mode === "final") {
      if (completed) this._start_ending(score); else this._go("hub");
      return { mode: "story", story_chapter: "final", story_attempt: st.attempts || 0, story_result: "" };
    }
    const ch = Number(st.chapter), c = this._ch(), need = c.pass || "C", ok = !!completed && this.passed(score, need), attempt = st.attempts;
    st.pending = null; st.retry_ch = ok ? null : ch;
    const newTitle = ok ? this._give_title(ch) : null;
    if (ok) {
      st.cleared = Math.max(Number(st.cleared || 0), ch); st.best_all = Math.max(Number(st.best_all || 0), ch);
      if (ch >= this.data.n_chapters) { st.phase = "final"; st.final_kind = "return"; } else st.chapter = ch + 1;
    } else st.misses = Number(st.misses || 0) + 1;
    this._check_retire();
    this.saver.save(this.uid, st);
    this.result = { mode: "trial", score, rank: this.rank_of(score), need, ok, chapter: ch, completed, city: p.city, cheered: false, new_title: newTitle };
    this.fireworks = ok && ((c.stage || {}).extras || []).includes("fireworks_on_clear") ? new Fireworks() : null;
    this._go("result");
    return { mode: "story", story_chapter: ch, story_attempt: attempt, story_result: ok ? "success" : "fail" };
  }

  // ---------------- 称号（章をクリアするごとに1つ） ----------------
  title_name(ch) {
    const t = this.data.d.titles || {};
    return this.data.fill(Number(ch) === this.data.final_title_ch ? t.final || "" : t[String(ch)] || "");   // 修正(1.7.1): 凱旋ライブの称号
  }
  _give_title(ch) {   // まだ持っていなければ渡す（2周目以降に同じ章をクリアしても増えない）
    const name = this.title_name(ch); if (!name) return null;
    const own = (this.st.titles ||= []);
    if (own.some((t) => Number(t.chapter || 0) === ch)) return null;
    own.push({ chapter: ch, lap: this.st.lap || 1, at: this.saver.now() });
    return name;
  }
  // 持っている称号（受付の「称号」の画面に並べる形。章の順）
  titles() {
    if (!this.st || !this.app.user || this.uid !== this.app.user.id) return [];
    return [...(this.st.titles || [])].sort((a, b) => Number(a.chapter || 0) - Number(b.chapter || 0)).map((t) => {
      const ch = Number(t.chapter || 0);
      return { id: `story_ch${ch}`, name: this.title_name(ch), tier: "story", kind: "story", chapter: ch, label: ch === this.data.final_title_ch ? "凱旋ライブ" : `第${ch}章`, lap: t.lap || 1, at: t.at || "", season: "" };
    }).filter((t) => t.name);
  }
  equipped_title_id() { return (this.st && this.app.user && this.uid === this.app.user.id && this.st.equipped_title) || ""; }
  equip_title(tid) {
    if (!this.st) return;
    if (tid && !this.titles().some((t) => t.id === tid)) return;
    this.st.equipped_title = tid || "";
    this.saver.save(this.uid, this.st);
  }

  _after_result() {   // 結果 → 成功／失敗の会話 → （引退）→ 次へ
    try { this.app.club.stage.stop_cheer(); } catch {}
    const r = this.result || {};
    if (r.mode !== "trial") { this._go("hub"); return; }
    const ch = r.chapter, c = this.data.chapters[ch] || {}, bg = this._bg(false, ch, r.city);
    const next = () => {
      const st = this.st;
      if (st.phase === "final") {
        if (st.final_kind === "retire") this._dialog(this.data.final.retire_notice || [], () => this.begin_final(), this._bg(true));
        else this.begin_final();
      } else this._go("hub");
    };
    this._dialog(c[r.ok ? "success" : "fail"] || [], next, bg, r.city);
  }
  _start_ending(score) {
    const st = this.st, cleared = Number(st.cleared || 0);
    const end = (this.data.final.endings || []).find((e) => Number(e.min || 0) <= cleared && cleared <= Number(e.max ?? 99)) || {};
    const rec = { lap: st.lap, cleared, age: st.age, attempts: st.attempts, misses: st.misses || 0, ending: end.title || "", kind: st.final_kind || "", final_score: Math.trunc(score), at: this.saver.now() };
    const finalTitle = st.final_kind === "return" ? this._give_title(this.data.final_title_ch) : null;   // 修正(1.7.1): 最終章までクリアして凱旋ライブを歌いきったら、最後の称号
    (st.history ||= []).push(rec);
    this.record = rec;
    const bg = this._bg(true);
    // 2周目の準備（記録を残して、20歳の第1章から）。ここで保存しておけば、記録の画面で閉じても大丈夫
    let legacy = null;
    if ((this.data.d.lap || {}).legacy_poster !== false) {
      const cand = []; for (let ch = 1; ch <= cleared; ch++) if (this.data.poster(ch)) cand.push(ch);
      legacy = cand.length ? Math.max(...cand) : st.legacy_poster || null;
    }
    const nxt = this.saver.fresh(this.data, this.uid, Number(st.lap) + 1);
    Object.assign(nxt, { best_all: Math.max(Number(st.best_all || 0), cleared), total_attempts: st.total_attempts || 0, legacy_poster: legacy, call_name: st.call_name || "",
      history: st.history, titles: st.titles || [], equipped_title: st.equipped_title || "" });   // 称号は周をまたいで残る
    this._ending_bg = bg;
    this._card("エンディング", `「${end.title || ""}」`, finalTitle ? [`称号「${finalTitle}」を手に入れた！`] : [], () => this._dialog(end.lines || [], () => this._go("record"), bg), bg);
    this.st = nxt;
    this.saver.save(this.uid, this.st);
  }

  // ---------------- 名前の入力（スマホは入力欄を重ねる） ----------------
  _open_name(after) { this.after_name = after; this._go("name"); this.app.showNameForm(true, this.st.call_name || "", 180); }
  name_ok(skip = false) {
    const raw = this.app.nameInput ? this.app.nameInput.value.trim() : "";
    const nm = [...raw].filter((c) => NAME_OK.test(c)).join("").slice(0, NAME_MAX);
    if (!skip && nm !== raw) { this.app.nameInput.value = nm; this.msg = raw.length > NAME_MAX && nm.length === NAME_MAX ? `${NAME_MAX}文字までです` : "使えない文字を外しました。よければもう一度「決定」"; this.msg_t = 2.5; return; }
    if (!skip && !nm) { this.msg = "名前を入れてください（「あとで」でも進めます）"; this.msg_t = 2.5; return; }
    this.st.call_name = skip ? "" : nm;
    this.saver.save(this.uid, this.st);
    this.app.showNameForm(false);
    this._go(this.after_name || "hub");
  }

  // ---------------- 会話 ----------------
  _line() { const d = this.dlg; return d && d.i < d.lines.length ? d.lines[d.i] : null; }
  _line_text(ln) { return this.data.fill(ln.text || "", this.dlg.extra); }
  _dialog_next() {
    const d = this.dlg, ln = this._line();
    if (!ln) return this._dialog_end();
    const n = [...this._line_text(ln)].length;
    if (d.t < n * TYPE_SEC) { d.t = n * TYPE_SEC + 1; return; }   // まず全文を出す
    d.i += 1; d.t = 0;
    if (d.i >= d.lines.length) this._dialog_end();
  }
  _dialog_end() { const d = this.dlg; this.dlg = null; if (d && d.done) d.done(); }

  // ---------------- 毎フレーム ----------------
  update(dt) {
    dt = Math.max(0, Math.min(dt, 0.1));
    this.t += dt; this.view_t += dt;
    if (this.msg_t > 0) this.msg_t -= dt;
    if (this.view === "dialog" && this.dlg) this.dlg.t += dt;
    if (this.view === "hub" && this.t - this._remote_t > 2) { this._remote_t = this.t; this.app.sync.refresh(); this.adopt_remote(); }   // 入口にいる間、ほかの端末のセーブが届いたら切り替える
    if (this.view === "result" && this.fireworks) this.fireworks.update(dt);
    if (this.view === "result" && this.result && !this.result.cheered && this.view_t > 0.3) { this.result.cheered = true; try { this.app.club.stage.play_cheer(this.result.score); } catch {} }
  }

  // ---------------- 描画（S は画面。off=true のときは移動演出の絵なので、押せる所を作らない） ----------------
  draw(S) {
    if (!this.st) { S.fill([30, 8, 18]); this.art.text_c(S, this.F.m_md, "読み込み中…", CREAM, W / 2, 220); return; }
    try { this["_draw_" + this.view](S); }
    catch (e) {
      console.error(e);
      S.fill([30, 8, 18]); this.art.text_c(S, this.F.g_sm, `ストーリーの画面でエラー: ${e}`, [255, 160, 160], W / 2, 220);
      this.app.cardBtn(R(W / 2 - 90, 280, 180, 40), "受付へ戻る", () => this.app.go("LOBBY", "fade"), null, "wood");
      if (this.view !== "hub") this.view = "hub";
    }
    if (!["dialog", "card", "record", "prologue"].includes(this.view)) this._status_badge(S);
    if (this.msg_t > 0 && this.msg) {
      const img = this.art.text(this.F.m_sm, this.msg, [255, 235, 235]), w = img.w + 28, h = img.h + 14;
      draw.rect(S, [120, 10, 30, 220], [W / 2 - w / 2, H - 96 - h / 2, w, h], 0, h / 2);
      S.blit(img, [Math.round(W / 2 - img.w / 2), Math.round(H - 96 - img.h / 2)]);
    }
    if (this.view_t < FADE_SEC) S.fill([0, 0, 0, Math.trunc(200 * (1 - this.view_t / FADE_SEC))]);
  }
  // 押せる所。fn は画面が変わった直後（delay 秒）は受けない
  _tap(r, fn, delay = 0.35) { this.app.tap(r, () => { if (this.view_t >= delay) fn(); }); }
  _btn(r, label, fn, style = "paper", font = null, delay = 0.35) {
    if (style === "pink") this.app.appBtn(r, label, PINK_DEEP, [40, 8, 20], () => { if (this.view_t >= delay) fn(); }, font || this.F.m_md);
    else this.app.cardBtn(r, label, () => { if (this.view_t >= delay) fn(); }, font || this.F.m_sm, style);
  }
  _plate(S, r, alpha = 170, radius = 12, col = [10, 2, 6]) {
    draw.rect(S, [...col, alpha], r, 0, radius);
    draw.rect(S, [...PINK_DEEP, 200], r, 1, radius);
  }
  _fitPx(font, text, width) {   // 追加(1.7.8): 入るまで1pxずつ小さくした字（最小10px）
    let f = font, px = font.sizePx;
    this._fitFonts ||= new Map();
    while (f.size(text)[0] > width && px > 10) { px--; const key = `${font.family}|${px}`; f = this._fitFonts.get(key) || new Font(px, { family: font.family }); this._fitFonts.set(key, f); }
    return f;
  }
  _fit(fonts, text, width) { return fonts.find((f) => f.size(text)[0] <= width) || fonts[fonts.length - 1]; }
  _status_badge(S) {   // 右上の引退ゲージ
    const f = this.F.m_xs, [used, total] = this.gauge(), [gw, gh] = gaugeSize(f, total), r = R(W - 10 - (gw + 28), 10, gw + 28, gh + 14);
    this._plate(S, r, 200, Math.floor(r.h / 2), [70, 10, 34]);
    retireGauge(this.art, S, r.x + 14, r.y + 7, used, total, f, this.t);
  }

  // ---- ストーリーの入口 ----
  //   修正(1.7.1): PC版 1213 に合わせた。「これまでの歩み」と「呼ばれる名前」をなくし、章のカードを横いっぱいに。
  //   題名の下にもらえる称号（チケット）、右に「今回のステージ」の絵
  _next_title() {   // 今の試練（または凱旋ライブ）で手に入る称号。[チケット, もう持っているか]
    const st = this.st;
    let ch;
    if (st.phase === "final") { if (st.final_kind !== "return") return [null, false]; ch = this.data.final_title_ch; }
    else ch = Number(st.chapter);
    const name = this.title_name(ch), got = (st.titles || []).find((t) => Number(t.chapter || 0) === ch) || null;
    if (!name) return [null, !!got];
    return [{ id: `story_ch${ch}`, name, tier: "story", kind: "story", chapter: ch, lap: got ? Number(got.lap || 1) : st.lap || 1, season: "",
      label: ch === this.data.final_title_ch ? "凱旋ライブ" : `第${ch}章` }, !!got];
  }
  _draw_title_ticket(S, tk, owned, cx, y, maxNameW, lead) {
    const art = this.art;
    art.text_c(S, this.F.m_xs, lead + (owned ? "（獲得ずみ）" : ""), SUB, cx, y);
    try { const w = art.ticketWidth(tk, "l", maxNameW); art.ticket(S, Math.round(cx - w / 2), y + 20, tk, "l", 0, maxNameW); }
    catch (e) { const t = `「${tk.name}」`; art.text_c(S, this._fit([this.F.m_md, this.F.m_sm], t, maxNameW + 100), t, PINK, cx, y + 26); }
  }
  _draw_hub(S) {
    const F = this.F, art = this.art, st = this.st, final = st.phase === "final";
    S.blit(this._bg(final), [0, 0]);
    const head = R(130, 10, 380, 56);
    this._plate(S, head, 200);
    art.text_c(S, F.m_xs, `― ${this.data.names.band || "Tongue Finger's"} ストーリー ―`, PINK, head.centerx, head.y + 6);
    art.text_c(S, F.m_md, `第${st.lap}期` + (st.lap > 1 ? "（再結成）" : ""), CREAM, head.centerx, head.y + 26);
    const card = R(130, 76, 650, 274);
    this._plate(S, card, 185);
    // 右上：今回のステージ
    const thumb = R(card.right - 18 - 208, card.y + 30, 208, 125);
    art.text_c(S, F.m_xs, "今回のステージ", GOLD, thumb.centerx, card.y + 8);
    const img = this.stage_image(final);
    let th = this._thumbs.get(img);
    if (!th) { this._thumbs.clear(); th = transform.smoothscale(img, [thumb.w, thumb.h]); this._thumbs.set(img, th); }
    S.blit(th, [thumb.x, thumb.y]);
    draw.rect(S, GOLD, thumb.inflate(4, 4), 2, 3);
    const lx = card.x + Math.floor((thumb.x - card.x) / 2), lw = thumb.x - card.x - 30;
    const [tk, owned] = this._next_title();
    const top = card.y + 184;
    if (final) {
      const label = this.data.final[st.final_kind === "return" ? "label_return" : "label_retire"] || "", title = this.data.fill(this.data.final.title || "");
      art.text_c(S, F.m_md, "終章", GOLD, lx, card.y + 12);
      art.text_c(S, this._fit([F.m_lg, F.m_md], title, lw), title, CREAM, lx, card.y + 38);
      if (tk) this._draw_title_ticket(S, tk, owned, lx, card.y + 92, lw - 150, "歌いきると手に入る称号");
      draw.line(S, [150, 90, 110], [card.x + 30, top - 8], [card.right - 30, top - 8], 1);
      art.text_c(S, F.m_md, this.data.fill(label, this._extra()), PINK, card.centerx, top + 12);
      art.text_c(S, F.m_sm, "好きな曲・難易度で、合否のない最後のステージ", CREAM, card.centerx, top + 56);
    } else {
      const ch = Number(st.chapter), c = this._ch(), need = c.pass || "C", cityNow = ch === this.data.tour_ch ? this._city_now() : null;
      art.text_c(S, F.m_md, `第${ch}章` + (cityNow ? `　${cityNow.name || ""}` : ""), GOLD, lx, card.y + 12);
      const title = this.data.fill(c.title || "");
      art.text_c(S, this._fit([F.m_lg, F.m_md], title, lw), title, CREAM, lx, card.y + 38);
      if (tk) this._draw_title_ticket(S, tk, owned, lx, card.y + 92, lw - 150, "クリアで手に入る称号");
      draw.line(S, [150, 90, 110], [card.x + 30, top - 8], [card.right - 30, top - 8], 1);
      const mid = card.centerx;
      draw.line(S, [110, 60, 80], [mid, top + 4], [mid, card.bottom - 14], 1);
      let y = top;
      for (const [l, r] of [["難易度", this.data.diff_label(c.difficulty || "NORMAL")], ["合格ランク", `${need} 以上`], ["", `${this.rank_score(need).toLocaleString("en-US")}点〜`]]) {
        if (l) S.blit(art.text(F.m_sm, l, SUB), [card.x + 30, y]);
        const im = art.text(F.m_sm, r, CREAM); S.blit(im, [mid - 24 - im.w, y]); y += 26;
      }
      S.blit(art.text(F.m_xs, "曲の候補（3つから1つ）", SUB), [mid + 24, top - 2]);
      this.data.chapter_songs(ch).forEach((t, i) => { const f = this._fit([F.m_sm, F.m_xs], "・" + t, card.right - mid - 48); S.blit(art.text(f, "・" + t, CREAM), [mid + 28, top + 16 + i * 22]); });
    }
    this._btn(R(130, 360, 650, 52), final ? "ライブを始める" : "試練に挑戦する", () => (final ? this.begin_final() : this.begin_trial()), "pink", F.m_md);
    if (!final) {
      // 修正(1.7.9): 下の段を3つに分けて、まん中に「あらすじ」（最初に出た説明書きとメンバー紹介を、いつでも見られる）
      this._btn(R(130, 422, 206, 44), "リハーサル", () => this.begin_rehearsal(), "paper", F.m_sm);
      this._btn(R(352, 422, 206, 44), "あらすじ", () => this.open_prologue(), "paper", F.m_sm);
      this._btn(R(574, 422, 206, 44), "受付へ戻る", () => this.app.go("LOBBY", "fade"), "wood", F.m_sm);
    } else {
      this._btn(R(130, 422, 318, 44), "あらすじ", () => this.open_prologue(), "paper", F.m_sm);
      this._btn(R(462, 422, 318, 44), "受付へ戻る", () => this.app.go("LOBBY", "fade"), "wood", F.m_sm);
    }
  }

  // ---- 追加(1.7.5): あらすじ（いちばん最初だけ。文は story.json の prologue） ----
  //   1行ずつ浮かび上がる。タップで全部出す → もう一度タップで入口へ。見たことはセーブに残す（prologue_seen）
  _prologue_lines() {
    const d = this.data, ex = { ...this._extra(), age0: d.age0, end_age: d.age0 + d.age_step * d.max_tries };
    const src = d.d.prologue || [];
    return src.map((x) => (typeof x === "string" ? { text: x } : x)).map((x) => ({ ...x, text: d.fill(x.text || "", ex) }));
  }
  // 追加(1.7.9): 入口の「あらすじ」ボタンから（あらすじ → メンバー紹介 → 入口に戻る）
  open_prologue() { this.prologue_page = 0; this._prologue_all = false; this._go("prologue"); }
  _prologue_done() {
    if (this.st && !this.st.prologue_seen) { this.st.prologue_seen = true; this.saver.save(this.uid, this.st); }
    this._go("hub");
  }
  // 修正(1.7.7): あらすじ → メンバー紹介（story.json の members_intro）→ 入口
  _prologue_next() {
    if ((this.prologue_page || 0) === 0 && (this.data.d.members_intro || []).length) { this.prologue_page = 1; this._go("prologue"); }
    else { this.prologue_page = 0; this._prologue_done(); }
  }
  _draw_members(S) {
    const F = this.F, art = this.art, list = this.data.d.members_intro || [];
    S.blit(this._bg(), [0, 0]); S.fill([0, 0, 0, 110]);
    const panel = R(128, 16, 652, 448), cx = panel.centerx;
    this._plate(S, panel, 215);
    art.text_c(S, F.m_xs, `― ${this.data.names.band || "Tongue Finger's"} ストーリー ―`, PINK, cx, panel.y + 12);
    art.text_c(S, F.m_lg, "メンバー紹介", GOLD, cx, panel.y + 30);
    draw.line(S, GOLD, [panel.x + 60, panel.y + 74], [panel.right - 60, panel.y + 74], 1);
    const per = 0.45, allShown = this.view_t >= list.length * per + 0.4 || this._prologue_all;
    const rowH = 84, y0 = panel.y + 80;
    list.forEach((m, i) => {
      const k = allShown ? 1 : Math.max(0, Math.min(1, (this.view_t - i * per) / 0.45));
      if (k <= 0) return;
      const y = y0 + i * rowH, dx = Math.round(16 * (1 - k)), img = this.portraits.get(m.who, m.face || "normal", 0.27);
      if (i > 0) draw.line(S, [110, 60, 80], [panel.x + 24, y], [panel.right - 24, y], 1);
      if (img) { draw.circle(S, [60, 16, 34], [panel.x + 64 + dx, y + 42], 38); S.blit(img, [panel.x + 64 + dx - Math.floor(img.w / 2), y + 42 - Math.floor(img.h / 2)], null, null, k); }
      const tx = panel.x + 120 + dx, name = this.data.fill(m.name || `{${m.who}}`);
      const head = art.text(F.m_md, name, PINK), part = art.text(F.m_xs, m.part || "", GOLD);
      S.blit(part, [tx, y + 10 + Math.floor((head.h - part.h) / 2) + 2], null, null, k);
      S.blit(head, [tx + part.w + 10, y + 8], null, null, k);
      // 修正(1.7.8): 「〜存在。」「〜ヤツ。」の2行。1行に入らないときは、折り返さずに字を少し小さくする
      this.data.fill(m.text || "").split("\n").slice(0, 2).forEach((l, j) => {
        const f = this._fitPx(F.m_xs, l, panel.right - 24 - tx);
        S.blit(art.text(f, l, CREAM), [tx, y + 38 + j * 20], null, null, k);
      });
    });
    this.app.tap(R(0, 0, W, H), () => { if (this.view_t < 0.3) return; if (!allShown) this._prologue_all = true; else { this._prologue_all = false; this._prologue_next(); } });
    if (allShown && Math.trunc(this.t * 2) % 2 === 0) art.text_c(S, F.m_xs, "タップで進む", [230, 210, 220], cx, panel.bottom - 22);
  }
  _draw_prologue(S) {
    if (this.prologue_page === 1) return this._draw_members(S);
    const F = this.F, art = this.art, items = this._prologue_lines();
    if (!items.length) { this._prologue_done(); return; }
    S.blit(this._bg(), [0, 0]); S.fill([0, 0, 0, 110]);
    const panel = R(128, 16, 652, 448), cx = panel.centerx;   // 左下のカメラ映像に重ならないように
    this._plate(S, panel, 215);
    art.text_c(S, F.m_xs, `― ${this.data.names.band || "Tongue Finger's"} ストーリー ―`, PINK, cx, panel.y + 12);
    art.text_c(S, F.m_lg, "あらすじ", GOLD, cx, panel.y + 30);
    draw.line(S, GOLD, [panel.x + 60, panel.y + 74], [panel.right - 60, panel.y + 74], 1);
    // 行に分けて、全体の高さから縦の位置を決める
    const rows = [];
    for (const it of items) {
      const f = it.big ? F.m_md : F.m_sm, col = it.col === "gold" ? GOLD : it.col === "pink" ? PINK : CREAM, gap = it.big ? 32 : 26;
      wrap(f, it.text, panel.w - 60).forEach((l) => rows.push({ l, f, col, gap, item: it }));
      rows.push({ space: it.space ?? 6 });
    }
    rows.pop();
    const total = rows.reduce((a, r) => a + (r.space ?? r.gap), 0);
    let y = panel.y + 86 + Math.max(0, Math.floor((panel.h - 140 - total) / 2));
    const per = 0.55, allShown = this.view_t >= items.length * per + 0.4 || this._prologue_all;
    rows.forEach((r) => {
      if (r.space !== undefined) { y += r.space; return; }
      const k = allShown ? 1 : Math.max(0, Math.min(1, (this.view_t - items.indexOf(r.item) * per) / 0.5));
      if (k > 0) {
        const img = art.text(r.f, r.l, r.col);
        S.blit(img, [Math.round(cx - img.w / 2), y + Math.round(8 * (1 - k))], null, null, k);
      }
      y += r.gap;
    });
    this.app.tap(R(0, 0, W, H), () => { if (this.view_t < 0.3) return; if (!allShown) this._prologue_all = true; else { this._prologue_all = false; this._prologue_next(); } });
    if (allShown && Math.trunc(this.t * 2) % 2 === 0) art.text_c(S, F.m_xs, "タップで進む", [230, 210, 220], cx, panel.bottom - 26);
  }

  // ---- 名前の入力 ----
  _draw_name(S) {
    const F = this.F, art = this.art;
    S.blit(this._bg(), [0, 0]);
    const panel = R(140, 70, 520, 330); this._plate(S, panel, 215);
    art.text_c(S, F.m_lg, "あなたの名前は？", PINK, W / 2, panel.y + 18);
    ["バンドのメンバーやマスターが、この名前であなたを呼びます。", "ランキングには送りません（ランキングに参加すると、その名前を使います）。"]
      .forEach((ln, i) => art.text_c(S, F.m_xs, ln, CREAM, W / 2, panel.y + 70 + i * 22));
    const box = R(250, 180, 300, 44);
    draw.rect(S, [250, 241, 228], box, 0, 6); draw.rect(S, GOLD, box, 2, 6);
    art.text_c(S, F.g_xs, `ひらがな・カタカナ・漢字・英数字で${NAME_MAX}文字まで`, [200, 190, 196], W / 2, box.bottom + 10);
    if (!this.app._off && this.app.nameForm && this.app.nameForm.style.display === "none") this.app.showNameForm(true, this.st.call_name || "", 180);   // 移動演出のあとに出す
    this._btn(R(W / 2 - 210, 300, 200, 50), "決定", () => this.name_ok(), "pink", F.m_md, 0);
    this._btn(R(W / 2 + 10, 300, 200, 50), `あとで（${this.data.names.player_fallback || "ボーカル"}）`, () => this.name_ok(true), "wood", null, 0);
  }

  // ---- 章の扉・ライブの名前 ----
  _draw_card(S) {
    const F = this.F, art = this.art, c = this.card;
    S.blit(c.bg, [0, 0]); S.fill([0, 0, 0, 90]);
    const k = Math.min(1, this.view_t / 0.5), y0 = 150 - Math.trunc(20 * (1 - k));
    S.fill([10, 2, 6, Math.trunc(190 * k)], [0, y0 - 20, W, 190]);
    S.fill([...PINK_DEEP, 200], [0, y0 - 20, W, 1]); S.fill([...PINK_DEEP, 200], [0, y0 + 169, W, 1]);
    draw.line(S, GOLD, [120, y0 - 8], [W - 120, y0 - 8], 1); draw.line(S, GOLD, [120, y0 + 160], [W - 120, y0 + 160], 1);
    art.text_c(S, F.m_md, c.big, GOLD, W / 2, y0);
    art.text_c(S, this._fit([F.m_xl, F.m_lg, F.m_md], c.sub, W - 120), c.sub, CREAM, W / 2, y0 + 36);
    (c.lines || []).forEach((ln, i) => art.text_c(S, this._fit([F.m_sm, F.m_xs], ln, W - 60), ln, PINK, W / 2, y0 + 106 + i * 24));
    if (c.buttons) {
      art.text_c(S, F.m_sm, "再挑戦です", GOLD, W / 2, 352);
      c.buttons.forEach(([lab, fn], i) => this._btn(R(W / 2 - 250 + i * 260, 384, 240, 46), lab, fn, i === 1 ? "pink" : "paper", F.m_sm, 0.3));
    } else {
      this._tap(R(0, 0, W, H), () => c.next(), 0.3);
      if (this.view_t > 0.6 && Math.trunc(this.t * 2) % 2 === 0) art.text_c(S, F.m_xs, "タップで進む", [220, 200, 210], W / 2, 400);
    }
  }

  // ---- 会話（立ち絵＋セリフ） ----
  _speaker(ln) {
    const who = ln.who || "shadow";
    if (who === "narration") return "";
    if (ln.name) return this.data.fill(ln.name, this.dlg ? this.dlg.extra : null);
    const ch = (this.data.d.characters || {})[who] || {};
    return this.data.fill(ch.name || "") + (ln.suffix || "");
  }
  _draw_dialog(S) {
    const F = this.F, art = this.art, d = this.dlg;
    if (!d) { S.fill([20, 6, 12]); return; }
    S.blit(d.bg, [0, 0]);
    const ln = this._line() || {}, who = ln.who || "shadow", face = ln.face || "normal", lt = d.t;
    if (who === "all" || who === "player") {   // 全員（メンバー4人を小さく並べる）。ボーカルの掛け声のときは、うしろでメンバーが笑顔
      ["guitar", "bass", "drums", "keyboard"].forEach((m, i) => {
        const img = this.portraits.get(m, face, 0.62); if (!img) return;
        S.blit(img, [Math.trunc(W / 2 + (i - 1.5) * 150 - img.w / 2), 318 - img.h + Math.trunc(10 * Math.max(0, 1 - lt / 0.2))]);
      });
    } else if (who !== "narration") {
      const img = this.portraits.get(who, face);
      if (img) {
        const k = Math.min(1, lt / 0.18);
        const dx = face === "surprise" ? Math.trunc(Math.sin(lt * 60) * 5 * Math.max(0, 1 - lt / 0.3)) : 0;
        const dy = Math.trunc(14 * (1 - k)) - (face === "smile" ? Math.trunc(6 * Math.abs(Math.sin(lt * 9)) * Math.max(0, 1 - lt / 0.5)) : 0);
        S.blit(img, [W / 2 - Math.floor(img.w / 2) + dx, 318 - img.h + dy], null, null, k);
      }
    }
    // 会話ボックス（下3分の1）
    const box = R(124, 320, 662, 150);
    draw.rect(S, [252, 240, 244, 240], box, 0, 16); draw.rect(S, PINK_DEEP, box, 3, 16);
    const name = this._speaker(ln);
    if (name) {
      const nt = art.text(F.m_md, name, [255, 255, 255]), tag = R(box.x + 18, box.y - 18, nt.w + 28, nt.h + 8);
      draw.rect(S, PINK_DEEP, tag, 0, 10); draw.rect(S, [255, 220, 232], tag, 2, 10); S.blit(nt, [tag.x + 14, tag.y + 4]);
    }
    const text = ln.text !== undefined ? this._line_text(ln) : "", chars = [...text], n = Math.trunc(lt / TYPE_SEC);
    // 修正(1.7.3): 先に全文で改行の位置を決めてから、1文字ずつ出す（出している途中で言葉が次の行へ飛ばないように）
    const font = F.m_md, full = wrap(font, text, box.w - 56), y = box.y + 24, lines = [];
    let left = n; for (const l of full) { const cs = [...l]; lines.push(cs.slice(0, Math.max(0, left)).join("")); left -= cs.length; }
    if (who === "narration") full.slice(0, 4).forEach((l, i) => { const part = lines[i] || ""; if (part) S.blit(art.text(font, part, INK), [Math.round(W / 2 - font.size(l)[0] / 2), y + i * 30]); });
    else lines.slice(0, 4).forEach((l, i) => S.blit(art.text(font, l, INK), [box.x + 28, y + i * 30]));
    if (ln.note && n >= chars.length) S.blit(art.text(F.m_sm, this.data.fill(ln.note), INK_SUB), [box.x + 28, y + Math.min(3, full.length) * 30]);
    if (n >= chars.length && Math.trunc(this.t * 2.5) % 2 === 0) draw.polygon(S, PINK_DEEP, [[box.right - 34, box.bottom - 26], [box.right - 18, box.bottom - 26], [box.right - 26, box.bottom - 16]]);
    this._tap(R(0, 0, W, H), () => this._dialog_next(), 0.12);
    this._btn(R(W - 128, 12, 116, 34), "スキップ ▶▶", () => this._dialog_end(), "wood", F.m_xs, 0.12);
    const cnt = art.text(F.g_sm, `${d.i + 1} / ${d.lines.length}`, [240, 220, 228]);
    S.blit(cnt, [W - 128 - cnt.w - 10, 20]);
  }

  // ---- 曲を選ぶ ----
  _draw_songs(S) {
    const F = this.F, art = this.art, st = this.st, mode = this.songs_mode, final = mode === "final";
    S.blit(art.bg("table"), [0, 0]);
    let head, sub, titles;
    if (final) { head = this.data.fill(this.data.final.title || "最後のTMCライブ"); sub = "好きな曲と難易度を選んでください"; titles = this.data.all_songs(); }
    else {
      const c = this._ch(), need = c.pass || "C";
      head = `第${st.chapter}章 ${this.data.fill(c.title || "")}`;
      sub = mode === "rehearsal" ? "リハーサル：本番前の練習です（物語は進みません）" : `合格ランク ${need} 以上（${this.rank_score(need).toLocaleString("en-US")}点〜）`;
      titles = this.data.chapter_songs(Number(st.chapter));
    }
    const hr = R(130, 48, 650, 58); this._plate(S, hr, 190);
    art.text_c(S, this._fit([F.m_md, F.m_sm], head, hr.w - 20), head, mode !== "rehearsal" ? GOLD : PINK, hr.centerx, hr.y + 6);
    art.text_c(S, F.m_xs, sub, CREAM, hr.centerx, hr.y + 36);
    if (final) {
      titles.forEach((t, i) => this._song_card(S, R(130 + (i % 4) * 164, 114 + Math.floor(i / 4) * 152, 158, 146), t, null, true));
    } else {
      const diff = this._ch().difficulty || "NORMAL";
      titles.forEach((t, i) => this._song_card(S, R(130 + i * 220, 116, 208, 260), t, diff, false));
    }
    this._btn(R(130, 424, 170, 40), "戻る", () => this._go("hub"), "wood");
  }
  _song_card(S, r, title, diff, final) {
    const F = this.F, art = this.art, hover = this.app.hov(r);
    draw.rect(S, [40, 6, 18], r.move(3, 4), 0, 8);
    draw.rect(S, hover && !final ? [255, 228, 236] : [250, 241, 228], r, 0, 8);
    draw.rect(S, [206, 170, 156], r, 2, 8);
    const tf = final ? F.m_xs : F.m_sm, lines = wrap(tf, title, r.w - 20);
    let y = r.y + (final ? 10 : 16);
    for (const l of lines.slice(0, 3)) { art.text_c(S, tf, l, INK, r.centerx, y); y += final ? 18 : 22; }
    if (final) {
      ["EASY", "NORMAL", "HARD"].forEach((dn, j) => {
        const ok = this.app.storySongOk(title, dn), b = R(r.x + 8, r.y + 58 + j * 28, r.w - 16, 24), hb = this.app.hov(b) && ok;
        draw.rect(S, hb ? [255, 200, 220] : ok ? [240, 226, 216] : [214, 206, 204], b, 0, 5);
        art.text_c(S, F.m_xs, this.data.diff_label(dn) + (ok ? "" : "（準備中）"), ok ? INK : [150, 140, 140], b.centerx, b.y + 4);
        this._tap(b, () => { if (ok) this.start_song(title, dn); else { this.msg = "この曲・難易度は準備中です"; this.msg_t = 2.5; } });
      });
      return;
    }
    const ok = this.app.storySongOk(title, diff);
    art.text_c(S, F.m_sm, `［${this.data.diff_label(diff)}］`, INK_SUB, r.centerx, y + 8);
    const best = ok ? this.app.getRecord(title, diff).high : 0;
    art.text_c(S, F.m_xs, "自己ベスト", INK_SUB, r.centerx, r.y + 140);
    art.text_c(S, F.m_md, best.toLocaleString("en-US"), INK, r.centerx, r.y + 160);
    const rk = best ? this.rank_of(best) : null;
    art.text_c(S, F.m_xs, rk ? `ランク ${rk}` : "ランク －", INK_SUB, r.centerx, r.y + 192);
    if (ok) {
      const b = R(r.x + 14, r.bottom - 46, r.w - 28, 34);
      draw.rect(S, hover ? PINK_DEEP : [214, 90, 130], b, 0, 8);
      art.text_c(S, F.m_sm, this.songs_mode === "trial" ? "この曲で挑戦" : "リハーサルする", [255, 255, 255], b.centerx, b.y + 7);
    } else { const st = art.stamp("準備中", F.m_md, -12); S.blit(st, [r.centerx - Math.floor(st.w / 2), r.bottom - 40 - Math.floor(st.h / 2)]); }
    this._tap(r, () => { if (ok) this.start_song(title, diff); else { this.msg = "この曲・難易度は準備中です"; this.msg_t = 2.5; } });
  }

  // ---- 結果 ----
  _draw_result(S) {
    const F = this.F, art = this.art, r = this.result || {};
    S.blit(r.mode === "trial" ? this._bg(false, r.chapter, r.city) : this._bg(), [0, 0]);
    if (this.fireworks) this.fireworks.draw(S);
    const panel = R(170, 50, 460, 320); this._plate(S, panel, 200);
    if (r.mode === "trial") art.text_c(S, F.m_sm, `第${r.chapter}章 ${this.data.fill((this.data.chapters[r.chapter] || {}).title || "")}`, GOLD, W / 2, panel.y + 14);
    else art.text_c(S, F.m_sm, "リハーサルの結果（物語は進みません）", PINK, W / 2, panel.y + 14);
    art.text_c(S, F.m_xs, "出演料", SUB, W / 2, panel.y + 48);
    art.text_c(S, F.m_xl, `￥${(r.score || 0).toLocaleString("en-US")}`, CREAM, W / 2, panel.y + 66);
    const rk = r.rank || "－", cx = W / 2 - 80, cy = panel.y + 186;
    draw.circle(S, [60, 12, 30], [cx, cy], 46); draw.circle(S, GOLD, [cx, cy], 46, 3);
    art.text_c(S, F.g_xl, rk, GOLD, cx, cy - 30);
    art.text_c(S, F.m_xs, "ランク", SUB, cx, cy + 50);
    if (r.mode === "trial") {
      art.text_c(S, F.m_sm, `合格ライン：ランク ${r.need}`, CREAM, W / 2 + 90, cy - 40);
      art.text_c(S, F.m_xs, `（${this.rank_score(r.need).toLocaleString("en-US")}点〜）`, CREAM, W / 2 + 90, cy - 16);
      if (!r.completed) art.text_c(S, F.m_xs, "途中で中断したため、失敗として数えます", [255, 160, 170], W / 2, panel.bottom - 26);
      const q = (this.view_t - 0.5) / 0.22;
      if (q > 0) {
        const stp = art.stamp(r.ok ? "合格！" : "不合格", F.m_lg, -12, r.ok ? null : [110, 110, 130]);
        if (q < 1) { const sc = 1 + 1.4 * (1 - q), w = stp.w * sc, h = stp.h * sc; S.x.save(); S.x.globalAlpha = q; S.x.drawImage(stp.c, W / 2 + 90 - w / 2, cy + 46 - h / 2, w, h); S.x.restore(); }
        else S.blit(stp, [W / 2 + 90 - Math.floor(stp.w / 2), cy + 46 - Math.floor(stp.h / 2)]);
      }
      if (r.new_title) {   // 新しい称号
        const tb = R(panel.x + 20, panel.bottom - 44, panel.w - 40, 34), q2 = Math.min(1, Math.max(0, (this.view_t - 0.9) / 0.3));
        if (q2 > 0) {
          draw.rect(S, [240, 110, 156, Math.trunc(230 * q2)], tb, 0, tb.h / 2); draw.rect(S, [255, 214, 120, Math.trunc(255 * q2)], tb, 2, tb.h / 2);
          const msg = `称号「${r.new_title}」を手に入れた！`, img = art.text(this._fit([F.m_sm, F.m_xs], msg, tb.w - 20), msg, [255, 255, 255]);
          S.blit(img, [tb.centerx - Math.floor(img.w / 2), tb.centery - Math.floor(img.h / 2)], null, null, q2);
        }
      }
      if (r.ok && r.chapter === this.data.tour_ch) {   // ワールドツアーの章をクリア：回った都市のポスター
        const cities = this.data.cities.filter((ci) => (this.st.cities_done || []).includes(ci.id)).slice(0, 6);
        cities.forEach((ci, i) => S.blit(posterImage(ci.name || "", "", ci.light || [214, 40, 60], [56, 76]), [W / 2 - cities.length * 32 + i * 64, panel.bottom + 12]));
      }
    } else {
      const need = this.st.phase === "trial" ? this._ch().pass || "C" : null;
      if (need) {
        const ok = this.passed(r.score || 0, need);
        art.text_c(S, F.m_sm, `本番なら：${ok ? "合格" : "あと少し"}`, PINK, W / 2 + 90, cy - 30);
        art.text_c(S, F.m_xs, `（合格ライン ランク ${need}）`, CREAM, W / 2 + 90, cy - 4);
      }
    }
    this._tap(R(0, 0, W, H), () => this._after_result(), 0.6);
    if (this.view_t > 0.6 && Math.trunc(this.t * 2) % 2 === 0) art.text_c(S, F.m_xs, "タップで進む", [230, 210, 220], W / 2, r.ok && r.chapter === this.data.tour_ch ? 462 : 452);
  }

  // ---- 記録 ----
  _draw_record(S) {
    const F = this.F, art = this.art, rec = this.record || {};
    S.blit(this._ending_bg || this._bg(true), [0, 0]);
    const paper = R(200, 40, 400, 340);
    draw.rect(S, [40, 6, 18], paper.move(4, 6), 0, 6); draw.rect(S, [250, 241, 228], paper, 0, 6); draw.rect(S, [206, 170, 156], paper, 2, 6);
    art.text_c(S, F.m_lg, "出演の記録", INK, W / 2, paper.y + 18);
    art.text_c(S, F.m_sm, `${this.data.names.band || "Tongue Finger's"}　第${rec.lap || 1}期`, INK_SUB, W / 2, paper.y + 62);
    const cl = Number(rec.cleared || 0), bestTitle = cl ? this.data.fill((this.data.chapters[cl] || {}).title || "") : "（まだ）";
    const rows = [["最高到達章", cl ? `第${cl}章 ${bestTitle}` : "第1章の前"], ["引退時の年齢", `${rec.age || 0}歳`], ["挑戦回数", `${rec.attempts || 0}回（うちミス ${rec.misses || 0}回）`],
      ["エンディング", `「${rec.ending || ""}」`], ["最後のライブ", `￥${Number(rec.final_score || 0).toLocaleString("en-US")}`]];
    let y = paper.y + 104;
    for (const [l, r] of rows) {
      S.blit(art.text(F.m_sm, l, INK_SUB), [paper.x + 26, y]);
      const img = art.text(this._fit([F.m_sm, F.m_xs], r, paper.w - 170), r, INK); S.blit(img, [paper.right - 26 - img.w, y]);
      for (let dx = paper.x + 30 + F.m_sm.size(l)[0]; dx < paper.right - 32 - img.w; dx += 7) S.fill([206, 180, 170], [dx, y + 12, 2, 2]);
      y += 40;
    }
    this._btn(R(200, 400, 230, 50), this.data.final.reunion_text || "再結成する", () => this._go("hub"), "pink", F.m_sm);
    this._btn(R(446, 406, 154, 40), "受付へ戻る", () => this.app.go("LOBBY", "fade"), "wood");
  }
}
