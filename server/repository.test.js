'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createRepository } = require('./repository');
const { createDemoRepository } = require('./demoRepository');
const { createGameService } = require('./game/gameService');
const { createGameStore } = require('./game/gameStore');

// Фальшивый пул: отвечает по тексту SQL, как отвечала бы БД из схемы на Aiven
function fakePool() {
  const categories = [{ id: 1, name: 'Фильмы', unit: 'млн $' }, { id: 2, name: 'Страны', unit: 'млн человек' }];
  const items = [
    { id: 10, name: 'A', category_id: 1, value: '2923', image_url: '/a.jpg' }, // int8 приходит строкой
    { id: 11, name: 'B', category_id: 1, value: '2800', image_url: '/b.jpg' },
    { id: 12, name: 'Без значения', category_id: 1, value: null, image_url: null },
    { id: 20, name: 'C', category_id: 2, value: '125', image_url: null },
  ];
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      let rows;
      if (/FROM categories WHERE id/.test(sql)) rows = categories.filter((c) => c.id === params[0]);
      else if (/FROM categories WHERE lower/.test(sql)) rows = categories.filter((c) => c.name.toLowerCase() === params[0].toLowerCase());
      else if (/FROM categories ORDER/.test(sql)) rows = categories;
      else if (/FROM items/.test(sql)) rows = items.filter((i) => i.category_id === params[0]);
      else throw new Error('Неожиданный запрос: ' + sql);
      return { rows, rowCount: rows.length };
    },
  };
}

test('репозиторий: категория по slug и по числовому id, значения приводятся к числу', async () => {
  const repo = createRepository(fakePool());
  for (const key of ['films', 'FILMS', '1', 1]) {
    const objs = await repo.getObjectsByCategory(key);
    assert.equal(objs.length, 2, `ключ ${key}`);
    assert.equal(objs[0].value, 2923);
    assert.equal(typeof objs[0].value, 'number');
    assert.equal(objs[0].unit, 'млн $');
    assert.equal(objs[0].image, '/a.jpg');
  }
});

test('репозиторий: неизвестная категория даёт null, а в SQL нет подстановки строк', async () => {
  const pool = fakePool();
  const repo = createRepository(pool);
  assert.equal(await repo.getObjectsByCategory('нет'), null);
  assert.equal(await repo.getObjectsByCategory('999'), null);
  assert.equal(await repo.getObjectsByCategory("1; DROP TABLE items"), null);
  for (const c of pool.calls) assert.ok(!/DROP|;/.test(c.sql));
});

test('репозиторий: список категорий со slug', async () => {
  const repo = createRepository(fakePool());
  const cats = await repo.getCategories();
  assert.deepEqual(cats.map((c) => c.slug), ['films', 'country']);
});

test('игра на репозитории с реальной схемой: сервис принимает slug и числовой id', async () => {
  const service = createGameService({ repo: createRepository(fakePool()), store: createGameStore() });
  const a = await service.startGame('films');
  const b = await service.startGame(1);
  assert.ok(a.gameId && b.gameId);
  // в категории из одного объекта играть нельзя
  await assert.rejects(service.startGame('country'), (e) => e.code === 'NOT_ENOUGH_OBJECTS');
});

test('демо-данные: 5 категорий по 15 объектов, игра проходится до победы', async () => {
  const demo = createDemoRepository();
  assert.equal((await demo.getCategories()).length, 5);
  const service = createGameService({ repo: demo, store: createGameStore() });

  for (const slug of ['films', 'stars', 'country', 'games', 'music']) {
    const objs = await demo.getObjectsByCategory(slug);
    assert.equal(objs.length, 15);
    const byId = new Map(objs.map((o) => [o.id, o.value]));
    let game = await service.startGame(slug);
    let res;
    do {
      const choice = byId.get(game.left.id) > byId.get(game.right.id) ? game.left.id : game.right.id;
      res = service.answer(game.gameId, choice);
      if (!res.finished) game = { ...game, left: res.left, right: res.right };
    } while (!res.finished);
    assert.equal(res.result, 'won', slug);
    assert.equal(res.score, 14, slug);
  }
});
