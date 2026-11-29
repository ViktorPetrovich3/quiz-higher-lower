'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createGameService, GameError } = require('./gameService');
const { createGameStore } = require('./gameStore');
const { createGameHandlers } = require('../routes/gameHandlers');

// Фальшивое хранилище данных вместо PostgreSQL
function makeObjects(n, valueOf = (i) => (i + 1) * 100) {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: `Объект ${i + 1}`,
    image: `/img/${i + 1}.jpg`,
    unit: 'млн',
    value: valueOf(i),
  }));
}

function makeService(objects, extra = {}) {
  const repo = {
    async getCategories() {
      return [{ slug: 'films', name: 'Фильмы', unit: 'млн' }];
    },
    async getObjectsByCategory(slug) {
      return slug === 'films' ? objects.map((o) => ({ ...o })) : null;
    },
  };
  const store = createGameStore();
  return { service: createGameService({ repo, store, ...extra }), store };
}

// Идеальный игрок: всегда выбирает карточку с большим значением
function bestChoice(objects, game) {
  const v = (id) => objects.find((o) => o.id === id).value;
  return v(game.left.id) > v(game.right.id) ? game.left.id : game.right.id;
}

test('старт: две разные карточки, значения не отправляются клиенту', async () => {
  const objects = makeObjects(15);
  const { service } = makeService(objects);
  const game = await service.startGame('films');

  assert.notEqual(game.left.id, game.right.id);
  assert.equal(game.score, 0);
  assert.ok(game.gameId);
  assert.ok(!JSON.stringify(game).includes('"value"'), 'значение утекло клиенту');
});

test('верный ответ: счёт растёт, выбранная остаётся, невыбранная заменяется, значения раскрыты', async () => {
  const objects = makeObjects(15);
  const { service } = makeService(objects);
  const game = await service.startGame('films');

  const choice = bestChoice(objects, game);
  const res = service.answer(game.gameId, choice);

  assert.equal(res.correct, true);
  assert.equal(res.score, 1);
  assert.equal(res.finished, false);
  assert.equal(res.revealed.length, 2);

  const keptSide = game.left.id === choice ? 'left' : 'right';
  const otherSide = keptSide === 'left' ? 'right' : 'left';
  assert.equal(res[keptSide].id, choice, 'выбранная карточка должна остаться на месте');
  assert.notEqual(res[otherSide].id, game[otherSide].id, 'невыбранная должна смениться');
  assert.ok(!JSON.stringify({ left: res.left, right: res.right }).includes('"value"'));
});

test('неверный ответ завершает игру, повторный ответ невозможен', async () => {
  const objects = makeObjects(15);
  const { service } = makeService(objects);
  const game = await service.startGame('films');

  const best = bestChoice(objects, game);
  const worst = best === game.left.id ? game.right.id : game.left.id;
  const res = service.answer(game.gameId, worst);

  assert.equal(res.correct, false);
  assert.equal(res.finished, true);
  assert.equal(res.result, 'lost');
  assert.equal(res.correctId, best);

  assert.throws(() => service.answer(game.gameId, best), (e) => e.code === 'GAME_NOT_FOUND');
});

test('победа при исчерпании объектов: идеальная игра на 15 объектах даёт счёт 14', async () => {
  const objects = makeObjects(15);
  const { service } = makeService(objects);
  let game = await service.startGame('films');
  const seen = new Set([game.left.id, game.right.id]);

  let res;
  do {
    res = service.answer(game.gameId, bestChoice(objects, game));
    if (!res.finished) {
      for (const card of [res.left, res.right]) seen.add(card.id);
      game = { ...game, left: res.left, right: res.right };
    }
  } while (!res.finished);

  assert.equal(res.result, 'won');
  assert.equal(res.score, 14);
  assert.equal(seen.size, 15, 'каждый объект должен был показаться ровно один раз');
});

test('объекты не повторяются в течение игры', async () => {
  const objects = makeObjects(15);
  const { service } = makeService(objects);
  let game = await service.startGame('films');
  const shown = [game.left.id, game.right.id];

  for (;;) {
    const res = service.answer(game.gameId, bestChoice(objects, game));
    if (res.finished) break;
    const kept = res.left.id === game.left.id ? res.left : res.right;
    const fresh = kept === res.left ? res.right : res.left;
    shown.push(fresh.id);
    game = { ...game, left: res.left, right: res.right };
  }
  assert.equal(new Set(shown).size, shown.length);
});

test('чужой id карточки и неизвестная игра отклоняются', async () => {
  const { service } = makeService(makeObjects(15));
  const game = await service.startGame('films');

  assert.throws(() => service.answer(game.gameId, 9999), (e) => e.code === 'INVALID_CHOICE' && e.status === 400);
  assert.throws(() => service.answer('нет-такой-игры', 1), (e) => e.code === 'GAME_NOT_FOUND' && e.status === 404);
  assert.throws(() => service.answer(undefined, 1), (e) => e.code === 'GAME_NOT_FOUND');
});

test('ошибки старта: нет категории, пустое имя, мало объектов', async () => {
  const { service } = makeService(makeObjects(15));
  await assert.rejects(service.startGame('нет'), (e) => e.code === 'CATEGORY_NOT_FOUND' && e.status === 404);
  await assert.rejects(service.startGame(''), (e) => e.code === 'INVALID_CATEGORY');
  await assert.rejects(service.startGame(undefined), (e) => e.code === 'INVALID_CATEGORY');

  const { service: one } = makeService(makeObjects(1));
  await assert.rejects(one.startGame('films'), (e) => e.code === 'NOT_ENOUGH_OBJECTS' && e.status === 409);

  const { service: empty } = makeService([]);
  await assert.rejects(empty.startGame('films'), (e) => e.code === 'NOT_ENOUGH_OBJECTS');
});

test('равные значения: пара всегда с разными значениями, при исчерпании различимых объектов победа', async () => {
  // 6 объектов, но только 3 разных значения (по два объекта на значение)
  const objects = makeObjects(6, (i) => (Math.floor(i / 2) + 1) * 100);
  const { service } = makeService(objects);

  for (let run = 0; run < 50; run++) {
    let game = await service.startGame('films');
    for (;;) {
      const l = objects.find((o) => o.id === game.left.id).value;
      const r = objects.find((o) => o.id === game.right.id).value;
      assert.notEqual(l, r, 'в паре не должно быть равных значений');
      const res = service.answer(game.gameId, bestChoice(objects, game));
      assert.equal(res.correct, true);
      if (res.finished) {
        assert.equal(res.result, 'won');
        break;
      }
      game = { ...game, left: res.left, right: res.right };
    }
  }
});

test('onFinish вызывается один раз с результатом и userId', async () => {
  const calls = [];
  const objects = makeObjects(15);
  const { service } = makeService(objects, { onFinish: (data) => calls.push(data) });
  const game = await service.startGame('films', 42);
  const best = bestChoice(objects, game);
  const worst = best === game.left.id ? game.right.id : game.left.id;
  service.answer(game.gameId, worst);

  await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].userId, 42);
  assert.equal(calls[0].result, 'lost');
  assert.equal(calls[0].score, 0);
  assert.equal(calls[0].category, 'films');
});

test('ошибка в onFinish не ломает ответ игроку', async () => {
  const objects = makeObjects(15);
  const orig = console.error;
  console.error = () => {};
  try {
    const { service } = makeService(objects, { onFinish: () => { throw new Error('БД недоступна'); } });
    const game = await service.startGame('films');
    const best = bestChoice(objects, game);
    const worst = best === game.left.id ? game.right.id : game.left.id;
    const res = service.answer(game.gameId, worst);
    assert.equal(res.finished, true);
    await new Promise((r) => setImmediate(r));
  } finally {
    console.error = orig;
  }
});

test('хранилище: игра истекает по времени и очищается', () => {
  let t = 0;
  const store = createGameStore({ ttlMs: 1000, now: () => t });
  store.set({ id: 'a' });
  assert.ok(store.get('a'));
  t = 1500;
  assert.equal(store.get('a'), null);

  store.set({ id: 'b' });
  t = 5000;
  store.sweep();
  assert.equal(store.size(), 0);
});

test('хранилище: при переполнении вытесняется самая старая игра', () => {
  const store = createGameStore({ maxGames: 2 });
  store.set({ id: '1' });
  store.set({ id: '2' });
  store.set({ id: '3' });
  assert.equal(store.get('1'), null);
  assert.ok(store.get('2') && store.get('3'));
});

test('обработчики: передают тело запроса в сервис и ошибки в next', async () => {
  const { service } = makeService(makeObjects(15));
  const h = createGameHandlers(service);

  let out;
  const res = { json: (x) => (out = x) };
  await h.start({ body: { category: 'films' }, session: { userId: 7 } }, res, (e) => { throw e; });
  assert.ok(out.gameId);

  let err;
  await h.start({ body: { category: 'нет' } }, res, (e) => (err = e));
  assert.ok(err instanceof GameError);
  assert.equal(err.status, 404);

  err = null;
  h.answer({ body: { gameId: 'x', choiceId: 1 } }, res, (e) => (err = e));
  assert.equal(err.code, 'GAME_NOT_FOUND');

  await h.start({}, res, (e) => (err = e)); // req.body отсутствует
  assert.equal(err.code, 'INVALID_CATEGORY');
});
