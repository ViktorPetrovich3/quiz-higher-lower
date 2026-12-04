'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { createCustomService, validateNewGame, LIMITS } = require('./customService');
const { createCustomRouter } = require('./customRouter');
const { createGameService, GameError } = require('../game/gameService');
const { createGameStore } = require('../game/gameStore');
const { createGameRouter } = require('../routes/game');

// ---------- Фейковая БД в памяти (повторяет поведение SQL из customRepository) ----------

function createFakeRepo() {
  const db = { users: { 1: 'alice', 2: 'bob', 3: 'carol' }, games: [], items: [], scores: [] };
  let seq = 1;
  return {
    db,
    failCodes: 0,
    async create(game, items) {
      if (this.failCodes > 0) {
        this.failCodes--;
        const e = new Error('duplicate key');
        e.code = '23505';
        throw e;
      }
      const id = seq++;
      db.games.push({ id, ...game, createdAt: new Date() });
      items.forEach((it) => db.items.push({ id: seq++, gameId: id, ...it }));
      return id;
    },
    async countByCreator(userId) { return db.games.filter((g) => g.creatorId === userId).length; },
    async findByCode(code) {
      const g = db.games.find((x) => x.code === code);
      if (!g) return null;
      return {
        id: g.id, code: g.code, creator_id: g.creatorId, creator_name: db.users[g.creatorId], title: g.title,
        description: g.description, question: g.question, unit: g.unit, icon: g.icon, color: g.color,
        access: g.access, show_values: g.showValues, created_at: g.createdAt,
      };
    },
    async getItems(gameId) {
      return db.items.filter((i) => i.gameId === gameId).map((i) => ({ id: i.id, name: i.name, value: i.value, image_url: i.image }));
    },
    async listByCreator(userId) {
      return db.games.filter((g) => g.creatorId === userId).map((g) => {
        const s = db.scores.find((x) => x.gameId === g.id && x.userId === userId);
        return {
          code: g.code, title: g.title, description: g.description, icon: g.icon, color: g.color, access: g.access,
          created_at: g.createdAt, items_count: db.items.filter((i) => i.gameId === g.id).length,
          players: db.scores.filter((x) => x.gameId === g.id).length,
          best_score: s ? s.best : 0, games_played: s ? s.played : 0,
        };
      });
    },
    async remove(gameId, creatorId) {
      const i = db.games.findIndex((g) => g.id === gameId && g.creatorId === creatorId);
      if (i < 0) return false;
      db.games.splice(i, 1);
      db.items = db.items.filter((x) => x.gameId !== gameId);
      db.scores = db.scores.filter((x) => x.gameId !== gameId);
      return true;
    },
    async saveScore({ gameId, userId, score }) {
      const s = db.scores.find((x) => x.gameId === gameId && x.userId === userId);
      if (s) { s.best = Math.max(s.best, score); s.played++; } else db.scores.push({ gameId, userId, best: score, played: 1 });
    },
    async getLeaderboard(gameId, limit) {
      return db.scores.filter((s) => s.gameId === gameId && s.best > 0).sort((a, b) => b.best - a.best)
        .slice(0, limit).map((s) => ({ name: db.users[s.userId], score: s.best }));
    },
    async getUserScore(gameId, userId) {
      const s = db.scores.find((x) => x.gameId === gameId && x.userId === userId);
      return s ? { best_score: s.best, games_played: s.played } : null;
    },
  };
}

const validBody = (extra = {}) => ({
  title: 'Самые высокие здания', description: 'Небоскрёбы', question: 'У какого здания высота больше?', unit: 'м',
  icon: '🏙️', color: '#22d3ee', access: 'link', showValues: true,
  items: [
    { name: 'Бурдж-Халифа', value: '828', image: 'https://example.com/a.jpg' },
    { name: 'Шанхайская башня', value: 632, image: '' },
    { name: 'Эйфелева башня', value: '330' },
  ],
  ...extra,
});

async function rejects(promise, status, code) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof GameError, 'ожидалась GameError, получили: ' + err);
    assert.equal(err.status, status);
    assert.equal(err.code, code);
    return true;
  });
}

function throwsGame(fn, code) {
  assert.throws(fn, (err) => { assert.ok(err instanceof GameError); assert.equal(err.code, code); return true; });
}

// ---------- Валидация ----------

test('валидация: корректная игра, пустые строки отбрасываются, запятая как десятичный знак', () => {
  const { game, items } = validateNewGame(validBody({
    items: [
      { name: 'A', value: '1,5' }, { name: 'B', value: 2 }, { name: '', value: '' }, { name: '  ', value: '   ' },
    ],
  }));
  assert.equal(items.length, 2);
  assert.equal(items[0].value, 1.5);
  assert.equal(game.color, '#22d3ee');
  assert.equal(game.access, 'link');
});

test('валидация: необязательные поля получают значения по умолчанию, чужой цвет заменяется', () => {
  const { game } = validateNewGame({ title: 't', question: 'q', color: 'red', items: [{ name: 'a', value: 1 }, { name: 'b', value: 2 }] });
  assert.equal(game.icon, '🎯');
  assert.equal(game.color, '#7c5cff');
  assert.equal(game.access, 'link');
  assert.equal(game.showValues, true);
});

test('валидация: ошибки полей', () => {
  throwsGame(() => validateNewGame(validBody({ title: '   ' })), 'INVALID_GAME');
  throwsGame(() => validateNewGame(validBody({ question: '' })), 'INVALID_GAME');
  throwsGame(() => validateNewGame(validBody({ title: 'x'.repeat(LIMITS.title + 1) })), 'INVALID_GAME');
  throwsGame(() => validateNewGame(validBody({ access: 'everyone' })), 'INVALID_ACCESS');
  throwsGame(() => validateNewGame(null), 'INVALID_GAME');
});

test('валидация: ошибки карточек', () => {
  const two = [{ name: 'a', value: 1 }, { name: 'b', value: 2 }];
  throwsGame(() => validateNewGame(validBody({ items: undefined })), 'INVALID_ITEMS');
  throwsGame(() => validateNewGame(validBody({ items: [two[0]] })), 'NOT_ENOUGH_ITEMS');
  throwsGame(() => validateNewGame(validBody({ items: [{ name: 'a', value: 5 }, { name: 'b', value: 5 }] })), 'NOT_ENOUGH_ITEMS');
  throwsGame(() => validateNewGame(validBody({ items: [...two, { name: 'c' }] })), 'INVALID_ITEM');
  throwsGame(() => validateNewGame(validBody({ items: [...two, { value: 3 }] })), 'INVALID_ITEM');
  throwsGame(() => validateNewGame(validBody({ items: [...two, { name: 'c', value: 'abc' }] })), 'INVALID_ITEM');
  throwsGame(() => validateNewGame(validBody({ items: [...two, { name: 'c', value: Infinity }] })), 'INVALID_ITEM');
  throwsGame(() => validateNewGame(validBody({ items: [...two, { name: 'c', value: 1e20 }] })), 'INVALID_ITEM');
  throwsGame(() => validateNewGame(validBody({ items: Array.from({ length: LIMITS.items + 1 }, (_, i) => ({ name: 'n' + i, value: i })) })), 'INVALID_ITEMS');
});

test('валидация: картинка только по http(s), javascript: и data: отклоняются', () => {
  const two = [{ name: 'a', value: 1 }, { name: 'b', value: 2 }];
  for (const url of ['javascript:alert(1)', 'data:image/png;base64,AAA', 'ftp://x.y/z.png', '//evil.com/x.png', 'https://a b.com']) {
    throwsGame(() => validateNewGame(validBody({ items: [...two, { name: 'c', value: 3, image: url }] })), 'INVALID_ITEM');
  }
  const ok = validateNewGame(validBody({ items: [...two, { name: 'c', value: 3, image: ' http://example.com/i.png ' }] }));
  assert.equal(ok.items[2].image, 'http://example.com/i.png');
});

// ---------- Сервис ----------

function makeService() {
  const repo = createFakeRepo();
  const started = [];
  const service = createCustomService({
    repo,
    startGame: async (category, userId, extra) => { started.push({ category, userId, extra }); return { gameId: 'g1' }; },
  });
  return { repo, service, started };
}

test('создание: только для вошедших, код из 6 символов, автор определяется', async () => {
  const { service } = makeService();
  await rejects(service.create(null, validBody()), 401, 'UNAUTHORIZED');
  const game = await service.create(1, validBody());
  assert.match(game.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(game.itemsCount, 3);
  assert.equal(game.isCreator, true);
  assert.equal(game.creator, 'alice');
});

test('создание: занятый код заменяется, при полной неудаче 500', async () => {
  const { repo, service } = makeService();
  repo.failCodes = 2;
  assert.equal((await service.create(1, validBody())).code.length, 6);
  repo.failCodes = 99;
  await rejects(service.create(1, validBody()), 500, 'CODE_GENERATION_FAILED');
});

test('создание: не больше 20 игр на пользователя', async () => {
  const { service } = makeService();
  for (let i = 0; i < LIMITS.gamesPerUser; i++) await service.create(1, validBody());
  await rejects(service.create(1, validBody()), 409, 'TOO_MANY_GAMES');
  await service.create(2, validBody()); // у другого пользователя лимит свой
});

test('доступ: «по ссылке» открыт всем, «только я» только автору', async () => {
  const { service } = makeService();
  const open = await service.create(1, validBody({ access: 'link' }));
  const secret = await service.create(1, validBody({ access: 'private' }));

  assert.equal((await service.get(null, open.code)).title, 'Самые высокие здания');
  assert.equal((await service.get(2, open.code.toLowerCase())).isCreator, false);
  assert.equal((await service.get(1, secret.code)).access, 'private');

  await rejects(service.get(2, secret.code), 403, 'PRIVATE_GAME');
  await rejects(service.get(null, secret.code), 403, 'PRIVATE_GAME');
  await rejects(service.start(2, secret.code), 403, 'PRIVATE_GAME');
  await rejects(service.leaderboard(null, secret.code), 403, 'PRIVATE_GAME');
  await rejects(service.get(1, 'ZZZZZZ'), 404, 'CUSTOM_GAME_NOT_FOUND');
  await rejects(service.get(1, '!!'), 400, 'INVALID_CODE');
});

test('запуск: карточки и данные игры передаются в игровой сервис, гость играть может', async () => {
  const { service, started } = makeService();
  const game = await service.create(1, validBody({ showValues: false }));
  await service.start(null, game.code);
  assert.equal(started[0].category, 'custom:' + game.code);
  assert.equal(started[0].userId, null);
  assert.equal(started[0].extra.objects.length, 3);
  assert.equal(started[0].extra.objects[0].unit, 'м');
  assert.equal(started[0].extra.objects[0].value, 828);
  assert.equal(started[0].extra.meta.hideValues, true);
});

test('«мои игры»: только свои, только для вошедших; удаление только автором', async () => {
  const { service } = makeService();
  const a = await service.create(1, validBody());
  await service.create(2, validBody({ title: 'Чужая' }));
  await rejects(service.mine(null), 401, 'UNAUTHORIZED');
  const list = await service.mine(1);
  assert.equal(list.length, 1);
  assert.equal(list[0].code, a.code);
  assert.equal(list[0].itemsCount, 3);

  await rejects(service.remove(2, a.code), 403, 'NOT_CREATOR');
  await rejects(service.remove(null, a.code), 401, 'UNAUTHORIZED');
  assert.deepEqual(await service.remove(1, a.code), { ok: true });
  assert.equal((await service.mine(1)).length, 0);
  await rejects(service.remove(1, a.code), 404, 'CUSTOM_GAME_NOT_FOUND');
});

test('результаты: гость и игра без meta не сохраняются', async () => {
  const { repo, service } = makeService();
  const g = await service.create(1, validBody());
  const gameId = repo.db.games[0].id;
  await service.saveResult({ userId: null, score: 5, meta: { customGameId: gameId } });
  await service.saveResult({ userId: 2, score: 5, meta: null });
  await service.saveResult({ userId: 2, score: 5, meta: {} });
  assert.equal(repo.db.scores.length, 0);
  await service.saveResult({ userId: 2, score: 5, meta: { customGameId: gameId } });
  await service.saveResult({ userId: 2, score: 3, meta: { customGameId: gameId } });
  assert.equal(repo.db.scores[0].best, 5);
  assert.equal(repo.db.scores[0].played, 2);
  assert.equal((await service.get(2, g.code)).myBest, 5);
});

// ---------- HTTP: роутеры + настоящая игра ----------

async function withServer(fn) {
  const repo = createFakeRepo();
  const categoryRecords = []; // то, что попало бы в records
  const gameRepo = { async getCategories() { return []; }, async getObjectsByCategory() { return null; } };
  const custom = createCustomService({ repo, startGame: (c, u, e) => gameService.startGame(c, u, e) });
  const gameService = createGameService({
    repo: gameRepo,
    store: createGameStore(),
    onFinish: async ({ userId, category, score, meta }) => {
      if (!userId) return;
      if (meta && meta.customGameId) return custom.saveResult({ userId, score, meta });
      categoryRecords.push({ userId, category, score });
    },
  });

  const app = express();
  app.use(express.json({ limit: '64kb' }));
  app.use((req, res, next) => {
    req.session = req.headers['x-user'] ? { userId: Number(req.headers['x-user']) } : {};
    next();
  });
  app.use('/api', createGameRouter(gameService));
  app.use('/api', createCustomRouter(custom));
  app.use((err, req, res, next) => {
    if (err instanceof GameError) return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: String(err) } });
  });

  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const call = async (method, path, user, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(user ? { 'x-user': String(user) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  };
  try { await fn({ call, repo, categoryRecords }); } finally { server.close(); }
}

const tick = () => new Promise((r) => setImmediate(r));

test('HTTP: гостю нельзя создавать игры и открывать «мои игры», /mine не путается с кодом', () =>
  withServer(async ({ call }) => {
    const created = await call('POST', '/custom-games', null, validBody());
    assert.equal(created.status, 401);
    assert.equal(created.json.error.code, 'UNAUTHORIZED');
    assert.equal((await call('GET', '/custom-games/mine', null)).status, 401);
    assert.equal((await call('DELETE', '/custom-games/ABCDEF', null)).status, 401);
    const mine = await call('GET', '/custom-games/mine', 1);
    assert.equal(mine.status, 200);
    assert.deepEqual(mine.json.games, []);
  }));

test('HTTP: создание, список в профиле, неверные данные дают 400', () =>
  withServer(async ({ call }) => {
    const bad = await call('POST', '/custom-games', 1, validBody({ items: [{ name: 'a', value: 1 }] }));
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error.code, 'NOT_ENOUGH_ITEMS');

    const ok = await call('POST', '/custom-games', 1, validBody());
    assert.equal(ok.status, 201);
    const mine = await call('GET', '/custom-games/mine', 1);
    assert.equal(mine.json.games.length, 1);
    assert.equal(mine.json.games[0].code, ok.json.game.code);
    assert.equal(mine.json.games[0].title, 'Самые высокие здания');
    assert.equal((await call('GET', '/custom-games/mine', 2)).json.games.length, 0);
  }));

test('HTTP: полная игра, счёт идёт в таблицу этой игры только у вошедших и не попадает в рекорды категорий', () =>
  withServer(async ({ call, categoryRecords }) => {
    const { game } = (await call('POST', '/custom-games', 1, validBody())).json;
    const code = game.code;
    const values = { first: 828, second: 632, third: 330 };

    async function playPerfect(user) {
      const start = await call('POST', `/custom-games/${code}/start`, user);
      assert.equal(start.status, 200);
      assert.equal(start.json.category, 'custom:' + code);
      const byName = { 'Бурдж-Халифа': 828, 'Шанхайская башня': 632, 'Эйфелева башня': 330 };
      let round = start.json;
      const gameId = round.gameId;
      let last;
      for (let i = 0; i < 10; i++) {
        const pick = byName[round.left.name] > byName[round.right.name] ? round.left : round.right;
        last = await call('POST', '/game/answer', user, { gameId, choiceId: pick.id });
        if (last.json.finished) break;
        round = last.json;
      }
      return last.json;
    }

    const bob = await playPerfect(2);
    assert.equal(bob.result, 'won');
    assert.equal(bob.score, 2);
    assert.deepEqual(bob.revealed.map((r) => typeof r.value), ['number', 'number']);

    const guest = await playPerfect(null);
    assert.equal(guest.result, 'won');
    await tick();

    const board = await call('GET', `/custom-games/${code}/leaderboard`, null);
    assert.deepEqual(board.json.entries, [{ place: 1, name: 'bob', score: 2 }]); // гость в таблице не появился
    assert.equal(categoryRecords.length, 0);

    const info = await call('GET', `/custom-games/${code}`, 2);
    assert.equal(info.json.game.myBest, 2);
    assert.equal(info.json.game.myGames, 1);
    assert.equal(values.first > values.second, true);
  }));

test('HTTP: «Показывать значение после ответа» выключено — значения скрыты', () =>
  withServer(async ({ call }) => {
    const { game } = (await call('POST', '/custom-games', 1, validBody({ showValues: false }))).json;
    const start = await call('POST', `/custom-games/${game.code}/start`, null);
    assert.equal(start.json.left.value, undefined);
    const ans = await call('POST', '/game/answer', null, { gameId: start.json.gameId, choiceId: start.json.left.id });
    assert.deepEqual(ans.json.revealed.map((r) => r.value), [null, null]);
  }));

test('HTTP: приватную игру запускает только автор, удаление только автором', () =>
  withServer(async ({ call }) => {
    const { game } = (await call('POST', '/custom-games', 1, validBody({ access: 'private' }))).json;
    assert.equal((await call('GET', `/custom-games/${game.code}`, 2)).status, 403);
    assert.equal((await call('POST', `/custom-games/${game.code}/start`, null)).status, 403);
    assert.equal((await call('POST', `/custom-games/${game.code}/start`, 1)).status, 200);
    assert.equal((await call('DELETE', `/custom-games/${game.code}`, 2)).status, 403);
    assert.equal((await call('DELETE', `/custom-games/${game.code}`, 1)).status, 200);
    assert.equal((await call('GET', `/custom-games/${game.code}`, 1)).status, 404);
  }));
