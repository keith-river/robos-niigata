/* 単体HTML版：server.js の役割（通信・時間・審査の呼び出し）をブラウザの中で行うアダプタ。
 * main.js が使う socket.io の窓口（on / emit）と同じ形の「偽ソケット」を作り、window.io として渡す。
 * ゲームの進行は game.js、審査とCPUの代筆は critic.js をそのまま使う（サーバ版と同じコード）。
 * 外部への通信はしない。AI審査は「プロンプトをコピー→自分のAIに貼る→回答を貼り戻す」だけ（自動送信なし）。
 */
import { createGame, SPEED } from '../game.js';
import * as critic from '../critic.js';

const params = new URLSearchParams(location.search);
const seedParam = params.get('seed');
const seededRng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const mkGame = () => createGame(seedParam !== null && seedParam !== '' && Number.isFinite(Number(seedParam)) ? { rng: seededRng(Number(seedParam)) } : {});

const ME = 'you';
const MOVE_TIMEOUT_MS = 60000;      // 自分の移動：超えたらCPUが選ぶ（ひとり用なので、サーバ版より長め）
const WRITE_TIMEOUT_MS = 20 * 60000; // 提案・改訂：超えたらCPUが代筆
const BOT_THINK_MS = [900 * SPEED, 1800 * SPEED];
const rnd = (a, b) => a + Math.random() * (b - a);
// eslint-disable-next-line no-control-regex
const cleanName = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) : '');

const game = mkGame();
const handlers = {};
const socket = { on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); }, emit(ev, ...a) { setTimeout(() => dispatch(ev, ...a), 0); } };
const toClient = (ev, ...a) => (handlers[ev] || []).forEach((f) => f(...a));

let judgeMode = 'rules';            // 'rules' | 'paste'
let version = 0, timers = [];
let myName = 'あなた';
window.__single = { game, setJudge: (m) => { judgeMode = m; broadcast(); } };   // 確認用

function broadcast(events = []) {
  toClient('update', { state: { ...game.snapshot(ME), judge: { mode: judgeMode, model: '' }, you: ME }, events });
}
function publish(res) { broadcast(res.events || []); schedule(res.waitMs || 0); }
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; closeModal(); };
const allPlayers = () => game.state.order.map((id) => game.state.players[id]);

function schedule(waitMs) {
  clearTimers();
  const v = ++version;
  const aw = game.awaiting();
  if (!aw) return;
  const later = (ms, fn) => timers.push(setTimeout(() => { if (v === version) fn(); }, ms));

  if (aw.type === 'move') {
    const p = game.state.players[aw.id];
    later(waitMs + (p.bot ? rnd(...BOT_THINK_MS) : MOVE_TIMEOUT_MS), () => publish(game.move(aw.id, game.botMove(aw.id))));
    return;
  }
  if (aw.type === 'write') {
    const p = game.state.players[aw.id];
    const fill = (auto) => {
      const sub = critic.botSubmission({ theme: game.state.theme, writer: p, players: allPlayers(), kind: aw.kind, prev: game.state.debate.critique, hand: p.hand });
      publish(game.submit(aw.id, { ...sub, auto }));
    };
    later(waitMs + (p.bot ? rnd(2500 * SPEED, 5000 * SPEED) : WRITE_TIMEOUT_MS), () => fill(!p.bot));
    return;
  }
  if (aw.type === 'judge') {
    const ctx = { theme: game.state.theme, sub: aw.sub, players: allPlayers(), round: game.state.debate.round, prev: game.state.debate.critique };
    const apply = (j) => { if (v === version) publish(game.applyJudgement(j)); };
    // 演出（提案の再生）が終わってから結果を出す
    timers.push(setTimeout(() => {
      if (v !== version) return;
      if (judgeMode === 'paste') askPasteJudge(ctx, v).then(apply);
      else apply(critic.review(ctx));
    }, waitMs));
  }
}

// ---------------------------------------------------------------- AI審査（コピー＆貼り付け）
let modalEl = null;
function closeModal() { if (modalEl) { modalEl.remove(); modalEl = null; } }
const escH = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 依頼文を見せ、回答の貼り戻しを待つ。形が違えばその場でエラーを出して貼り直せる。やめる／時間切れ→ルールベース。 */
function askPasteJudge(ctx, v) {
  return new Promise((resolve) => {
    const { system, user } = critic.buildPrompt(ctx);
    const prompt = `${system}\n\n---\n\n${user}`;
    closeModal();
    const el = document.createElement('div'); modalEl = el;
    el.className = 'panel center-panel'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.style.cssText = 'z-index:50;max-width:min(720px,94vw);max-height:88vh;overflow:auto';
    el.innerHTML = `<h2>🧐 自分のAIに審査してもらう</h2>
      <p class="small muted">アプリからAIへの自動送信はしません。①②③の順に、あなたの手で行ってください。提案の文章が、お使いのAIにそのまま渡る点にご注意ください（個人情報は書かないでください）。</p>
      <b>① 依頼文をコピー</b>（ChatGPT・Claude・Gemini など、ふだん使うAIに貼ります）
      <textarea id="pj-prompt" rows="5" readonly style="width:100%"></textarea>
      <div class="row"><button class="btn" id="pj-copy">依頼文をコピー</button></div>
      <b>② AIの回答（JSON）を、ここに貼る</b>
      <textarea id="pj-answer" rows="6" style="width:100%" placeholder="回答の全文を貼ってください。前後に文章があっても、{ } の部分を取り出します。"></textarea>
      <div id="pj-err" class="small" style="color:#b3261e;min-height:1.4em" role="alert"></div>
      <div class="row"><button class="btn primary" id="pj-ok">③ 貼り戻して審査する</button><button class="btn ghost" id="pj-rule">やめて、ルールベースで審査</button></div>`;
    document.body.appendChild(el);
    el.querySelector('#pj-prompt').value = prompt;
    const done = (j) => { if (modalEl === el) closeModal(); resolve(j); };
    el.querySelector('#pj-copy').onclick = async () => {
      const ta = el.querySelector('#pj-prompt');
      try { await navigator.clipboard.writeText(prompt); el.querySelector('#pj-err').style.color = '#1b5e20'; el.querySelector('#pj-err').textContent = 'コピーしました。'; }
      catch (e) { ta.select(); el.querySelector('#pj-err').style.color = '#b3261e'; el.querySelector('#pj-err').textContent = '自動コピーできませんでした。選択された文字を、手でコピーしてください。'; }
    };
    el.querySelector('#pj-ok').onclick = () => {
      try { done(critic.parseJudgement(el.querySelector('#pj-answer').value, 'あなたのAI')); }
      catch (e) { const er = el.querySelector('#pj-err'); er.style.color = '#b3261e'; er.textContent = `回答を読めませんでした：${e.message}。もう一度貼るか、「やめて、ルールベースで審査」を選んでください。`; }
    };
    el.querySelector('#pj-rule').onclick = () => done(critic.review(ctx));
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(critic.review(ctx)); });
    el.querySelector('#pj-answer').focus();
  });
}

// ---------------------------------------------------------------- 偽サーバ（server.js と同じ受け口）
function dispatch(ev, ...args) {
  try { handle(ev, ...args); } catch (e) { console.error('handler error', e); }
}
function handle(ev, a) {
  const mine = () => game.state.players[ME];
  const lobbyOnly = (fn) => { if (game.state.phase !== 'lobby' || !mine()) return; const r = fn(); if (r.ok) publish(r); };
  switch (ev) {
    case 'setName': { const r = game.setName(ME, a); if (r.ok) myName = mine().name; else if (!mine()) { const n = cleanName(a); if (n) myName = n; } broadcast(); break; }
    case 'setRole': lobbyOnly(() => game.setRole(ME, String(a))); break;
    case 'setAssign': lobbyOnly(() => game.setAssign(String(a))); break;
    case 'addBot': lobbyOnly(() => game.addBot()); break;
    case 'removeBot': lobbyOnly(() => game.removeBot()); break;
    case 'startGame': lobbyOnly(() => game.startGame()); break;
    case 'move': { if (!Number.isInteger(a)) return; const r = game.move(ME, a); if (r.ok) publish(r); break; }
    case 'submit': {
      if (!a || typeof a !== 'object') return;
      const r = game.submit(ME, a);
      if (!r.ok) { toClient('toast', r.error); return; }
      publish(r); break;
    }
    case 'exportMarkdown': toClient('markdown', game.exportMarkdown()); break;
    case 'backToLobby': {
      const r = game.backToLobby(); if (!r.ok) return;
      if (!game.state.players[ME]) game.addPlayer(ME, myName);
      publish(r); break;
    }
    default: break;
  }
}

// ---------------------------------------------------------------- ロビーの追加UI（審査員の選択）と、起動
function mountJudgePicker() {
  const lobby = document.getElementById('lobby'); if (!lobby) return;
  const row = document.createElement('div'); row.className = 'row';
  row.innerHTML = `<span class="muted">審査員：</span><button id="j-rules" class="seg on">ルールベース</button><button id="j-paste" class="seg">自分のAI（コピー＆貼り付け）</button>
    <span class="muted small">※どちらも自動送信なし。点数は案の正しさの予測ではありません</span>`;
  const plist = document.getElementById('plist'); lobby.insertBefore(row, plist);
  const set = (m) => { judgeMode = m; row.querySelector('#j-rules').classList.toggle('on', m === 'rules'); row.querySelector('#j-paste').classList.toggle('on', m === 'paste'); broadcast(); };
  row.querySelector('#j-rules').onclick = () => set('rules');
  row.querySelector('#j-paste').onclick = () => set('paste');
}
window.io = () => socket;
window.addEventListener('DOMContentLoaded', () => {
  mountJudgePicker();
  const sn = document.getElementById('seed-note'); if (sn && seedParam) sn.textContent = `乱数を固定中（seed=${seedParam}）`;
  game.addPlayer(ME, myName);                 // ひとり用：自分だけロビーに入る
  broadcast();
});
