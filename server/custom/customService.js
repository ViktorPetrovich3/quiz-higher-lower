'use strict';

const crypto = require('node:crypto');
const { GameError } = require('../game/gameService');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без 0/O и 1/I
const CODE_LENGTH = 6;
const MAX_CODE_ATTEMPTS = 5;

const LIMITS = { title: 60, description: 200, question: 120, unit: 20, icon: 16, itemName: 80, image: 500, items: 30, gamesPerUser: 20 };
const COLORS = ['#7c5cff', '#22d3ee', '#ff4fa3', '#facc15', '#34d399']; // палитра формы
const MAX_ABS_VALUE = 1e15;

function bad(message, code = 'INVALID_GAME') {
  return new GameError(400, code, message);
}

function text(value, name, max, { required = false } = {}) {
  const s = value === undefined || value === null ? '' : String(value).trim();
  if (required && s === '') throw bad(`Заполните поле «${name}»`);
  if ([...s].length > max) throw bad(`Поле «${name}» длиннее ${max} символов`);
  return s;
}

// Проверка тела запроса создания игры. Возвращает чистые данные для записи.
function validateNewGame(body) {
  const b = body && typeof body === 'object' ? body : {};
  const access = b.access === undefined || b.access === '' ? 'link' : b.access;
  if (access !== 'link' && access !== 'private') throw bad('Неверный режим доступа', 'INVALID_ACCESS');

  const game = {
    title: text(b.title, 'Название игры', LIMITS.title, { required: true }),
    description: text(b.description, 'Описание', LIMITS.description),
    question: text(b.question, 'Вопрос', LIMITS.question, { required: true }),
    unit: text(b.unit, 'Единица измерения', LIMITS.unit),
    icon: text(b.icon, 'Иконка', LIMITS.icon) || '🎯',
    color: COLORS.includes(b.color) ? b.color : COLORS[0],
    access,
    showValues: b.showValues === undefined ? true : b.showValues === true || b.showValues === 'true' || b.showValues === 'on',
  };

  if (!Array.isArray(b.items)) throw bad('Добавьте карточки', 'INVALID_ITEMS');
  const items = [];
  b.items.forEach((raw, i) => {
    const row = i + 1;
    const r = raw && typeof raw === 'object' ? raw : {};
    const name = r.name === undefined || r.name === null ? '' : String(r.name).trim();
    const hasValue = !(r.value === undefined || r.value === null || String(r.value).trim() === '');
    if (name === '' && !hasValue) return; // пустая строка не сохраняется
    if (name === '') throw bad(`Карточка ${row}: укажите название`, 'INVALID_ITEM');
    if ([...name].length > LIMITS.itemName) throw bad(`Карточка ${row}: название длиннее ${LIMITS.itemName} символов`, 'INVALID_ITEM');
    if (!hasValue) throw bad(`Карточка ${row}: укажите значение`, 'INVALID_ITEM');
    const value = typeof r.value === 'number' ? r.value : Number(String(r.value).trim().replace(',', '.'));
    if (!Number.isFinite(value) || Math.abs(value) > MAX_ABS_VALUE) throw bad(`Карточка ${row}: значение должно быть числом`, 'INVALID_ITEM');
    let image = r.image === undefined || r.image === null ? '' : String(r.image).trim();
    if (image !== '') {
      if (image.length > LIMITS.image) throw bad(`Карточка ${row}: ссылка на картинку слишком длинная`, 'INVALID_ITEM');
      if (!/^https?:\/\/[^\s]+$/i.test(image)) throw bad(`Карточка ${row}: ссылка должна начинаться с http:// или https://`, 'INVALID_ITEM');
    }
    items.push({ name, value, image });
  });

  if (items.length > LIMITS.items) throw bad(`Не больше ${LIMITS.items} карточек`, 'INVALID_ITEMS');
  if (items.length < 2) throw bad('Нужно минимум 2 карточки', 'NOT_ENOUGH_ITEMS');
  if (new Set(items.map((it) => it.value)).size < 2) throw bad('Нужны хотя бы две карточки с разными значениями', 'NOT_ENOUGH_ITEMS');

  return { game, items };
}

/**
 * Пользовательские игры.
 *   repo       — SQL (customRepository.js)
 *   startGame  — (category, userId, extra) → первый раунд (gameService.startGame)
 * Создавать и смотреть «мои игры» могут только вошедшие; играть в игру «по ссылке» можно и гостю
 * (результат гостя нигде не сохраняется), «только я» — только создателю.
 */
function createCustomService({ repo, startGame, randomInt = crypto.randomInt }) {
  function requireUser(userId) {
    if (!userId) throw new GameError(401, 'UNAUTHORIZED', 'Войдите в аккаунт');
  }

  function normalizeCode(raw) {
    const code = String(raw || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(code)) throw new GameError(400, 'INVALID_CODE', 'Некорректный код игры');
    return code;
  }

  function generateCode() {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    return code;
  }

  // Загружает игру и проверяет доступ
  async function loadAccessible(rawCode, userId) {
    const game = await repo.findByCode(normalizeCode(rawCode));
    if (!game) throw new GameError(404, 'CUSTOM_GAME_NOT_FOUND', 'Такой игры нет');
    if (game.access === 'private' && game.creator_id !== userId) {
      throw new GameError(403, 'PRIVATE_GAME', 'Эта игра доступна только её автору');
    }
    return game;
  }

  function view(game, itemsCount, userId, mine) {
    return {
      code: game.code,
      title: game.title,
      description: game.description,
      question: game.question,
      unit: game.unit,
      icon: game.icon,
      color: game.color,
      access: game.access,
      showValues: game.show_values,
      itemsCount,
      creator: game.creator_name,
      isCreator: !!userId && game.creator_id === userId,
      createdAt: game.created_at,
      myBest: mine ? mine.best_score : null,
      myGames: mine ? mine.games_played : null,
    };
  }

  return {
    validateNewGame,

    async create(userId, body) {
      requireUser(userId);
      const { game, items } = validateNewGame(body);
      if ((await repo.countByCreator(userId)) >= LIMITS.gamesPerUser) {
        throw new GameError(409, 'TOO_MANY_GAMES', `Можно создать не больше ${LIMITS.gamesPerUser} игр. Удалите ненужные в профиле.`);
      }
      for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
        const code = generateCode();
        try {
          await repo.create({ ...game, code, creatorId: userId }, items);
          const saved = await repo.findByCode(code);
          return view(saved, items.length, userId, null);
        } catch (err) {
          if (err && err.code === '23505') continue; // код занят
          throw err;
        }
      }
      throw new GameError(500, 'CODE_GENERATION_FAILED', 'Не удалось создать код игры, попробуйте ещё раз');
    },

    async get(userId, rawCode) {
      const game = await loadAccessible(rawCode, userId);
      const items = await repo.getItems(game.id);
      const mine = userId ? await repo.getUserScore(game.id, userId) : null;
      return view(game, items.length, userId, mine);
    },

    async mine(userId) {
      requireUser(userId);
      const rows = await repo.listByCreator(userId);
      return rows.map((g) => ({
        code: g.code,
        title: g.title,
        description: g.description,
        icon: g.icon,
        color: g.color,
        access: g.access,
        createdAt: g.created_at,
        itemsCount: g.items_count,
        players: g.players,
        myBest: g.best_score,
        myGames: g.games_played,
      }));
    },

    async remove(userId, rawCode) {
      requireUser(userId);
      const game = await repo.findByCode(normalizeCode(rawCode));
      if (!game) throw new GameError(404, 'CUSTOM_GAME_NOT_FOUND', 'Такой игры нет');
      if (game.creator_id !== userId) throw new GameError(403, 'NOT_CREATOR', 'Удалить игру может только её автор');
      await repo.remove(game.id, userId);
      return { ok: true };
    },

    async start(userId, rawCode) {
      const game = await loadAccessible(rawCode, userId);
      const items = await repo.getItems(game.id);
      const objects = items.map((it) => ({
        id: it.id,
        name: it.name,
        image: it.image_url,
        unit: game.unit,
        value: Number(it.value),
      }));
      return startGame('custom:' + game.code, userId, {
        objects,
        meta: { customGameId: game.id, hideValues: !game.show_values },
      });
    },

    async leaderboard(userId, rawCode) {
      const game = await loadAccessible(rawCode, userId);
      const rows = await repo.getLeaderboard(game.id, 10);
      return {
        game: { code: game.code, title: game.title, icon: game.icon, unit: game.unit },
        entries: rows.map((r, i) => ({ place: i + 1, name: r.name, score: r.score })),
      };
    },

    // Вызывается из onFinish: результат попадает в таблицу игры только у вошедших игроков
    async saveResult({ userId, score, meta }) {
      if (!userId || !meta || !meta.customGameId) return;
      await repo.saveScore({ gameId: meta.customGameId, userId, score });
    },
  };
}

module.exports = { createCustomService, validateNewGame, LIMITS, COLORS };
