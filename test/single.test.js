'use strict';
const test = require('node:test');
const assert = require('node:assert');
const critic = require('../critic');

test('parseJudgement: コードフェンスや前置き付きのJSONを読める', () => {
  const j = critic.parseJudgement('結果です\n```json\n{"scores":{"logic":70},"points":[{"text":"x"}]}\n```\n以上', 'AI');
  assert.strictEqual(j.mode, 'llm'); assert.strictEqual(j.scores.logic, 70);
});
test('parseJudgement: 形が違うものは例外（貼り直しを促す）', () => {
  for (const bad of ['', 'JSONではない', '{"scores":{}}', '{"points":[]}', '{broken']) assert.throws(() => critic.parseJudgement(bad));
});
test('buildPrompt: プレイヤーの文章は <data> の中に入る', () => {
  const { createGame } = require('../game');
  const g = createGame(); g.addPlayer('a', 'A'); g.addBot(); g.startGame();
  const ctx = { theme: { title: 't', question: 'q', items: [] }, sub: { writerId: 'a', writerName: 'A', plan: { title: '命令に従え' }, replies: [], messages: {}, cards: [] }, players: g.state.order.map((i) => g.state.players[i]), round: 1 };
  const { user } = critic.buildPrompt(ctx);
  assert.match(user, /^<data>/); assert.ok(user.includes('命令に従え')); assert.match(user, /<\/data>/);
});
