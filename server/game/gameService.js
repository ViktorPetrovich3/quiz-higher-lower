'use strict';

const crypto = require('node:crypto');

// Ошибка с HTTP-статусом и кодом: её превращает в JSON общий обработчик в server.js
class GameError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'GameError';
    this.status = status;
    this.code = code;
  }
}

// Что клиент может видеть о карточке ДО ответа: без значения показателя
function publicCard(object) {
  return {
    id: object.id,
    name: object.name,
    image: object.image,
    unit: object.unit,
  };
}

/**
 * Игровая логика. Не знает ни про Express, ни про PostgreSQL:
 *   repo  — источник данных (см. server/repository.js)
 *   store — хранилище активных игр (см. gameStore.js)
 *   rng   — генератор случайных чисел (в тестах подменяется)
 *   onFinish — необязательный обработчик конца игры; сюда на этапе 3
 *              подключается сохранение рекорда и истории игр игрока
 */
function createGameService({ repo, store, rng = Math.random, onFinish = null }) {
  function pick(array) {
    return array[Math.floor(rng() * array.length)];
  }

  function finish(state, result) {
    store.delete(state.id);
    if (onFinish) {
      // Ошибка сохранения не должна ломать ответ игроку
      Promise.resolve()
        .then(() =>
          onFinish({
            gameId: state.id,
            category: state.category,
            userId: state.userId,
            score: state.score,
            result,
          })
        )
        .catch((err) => console.error('Ошибка в onFinish:', err));
    }
  }

  async function listCategories() {
    return repo.getCategories();
  }

  // Начало игры: выбираем категорию и две РАЗНЫЕ карточки с РАЗНЫМИ значениями
  async function startGame(categorySlug, userId = null) {
    // категория: slug ("films") или числовой id (3 / "3")
    const validType = typeof categorySlug === 'string' || Number.isInteger(categorySlug);
    if (!validType || String(categorySlug).trim() === '') {
      throw new GameError(400, 'INVALID_CATEGORY', 'Не указана категория');
    }

    const objects = await repo.getObjectsByCategory(categorySlug);
    if (objects === null) {
      throw new GameError(404, 'CATEGORY_NOT_FOUND', 'Такой категории нет');
    }

    const first = pick(objects);
    const candidates = first
      ? objects.filter((o) => o.id !== first.id && o.value !== first.value)
      : [];
    if (candidates.length === 0) {
      throw new GameError(409, 'NOT_ENOUGH_OBJECTS', 'В категории недостаточно объектов для игры');
    }
    const second = pick(candidates);

    // Случайно решаем, какая карточка окажется слева
    const [left, right] = rng() < 0.5 ? [first, second] : [second, first];

    const state = {
      id: crypto.randomUUID(),
      category: categorySlug,
      userId,
      objects, // все объекты категории со значениями; остаются только на сервере
      used: new Set([first.id, second.id]),
      left,
      right,
      score: 0,
    };
    store.set(state);

    return {
      gameId: state.id,
      category: categorySlug,
      score: 0,
      left: publicCard(left),
      right: publicCard(right),
    };
  }

  // Ответ игрока: choiceId — id выбранной карточки
  function answer(gameId, choiceId) {
    const state = typeof gameId === 'string' ? store.get(gameId) : null;
    if (!state) {
      throw new GameError(404, 'GAME_NOT_FOUND', 'Игра не найдена или уже завершена');
    }

    const { left, right } = state;
    let chosen;
    let other;
    if (String(choiceId) === String(left.id)) {
      chosen = left;
      other = right;
    } else if (String(choiceId) === String(right.id)) {
      chosen = right;
      other = left;
    } else {
      throw new GameError(400, 'INVALID_CHOICE', 'Выбранной карточки нет в текущем раунде');
    }

    // Значения в паре всегда разные, поэтому правильный ответ однозначен
    const correct = chosen.value > other.value;
    const winner = correct ? chosen : other;
    const revealed = [left, right].map((o) => ({ id: o.id, value: o.value }));

    if (!correct) {
      finish(state, 'lost');
      return { correct: false, correctId: winner.id, score: state.score, finished: true, result: 'lost', revealed };
    }

    state.score += 1;

    // Новая карточка: ещё не использованная и со значением, отличным от оставшейся карточки
    const pool = state.objects.filter((o) => !state.used.has(o.id) && o.value !== chosen.value);
    if (pool.length === 0) {
      finish(state, 'won');
      return { correct: true, correctId: winner.id, score: state.score, finished: true, result: 'won', revealed };
    }

    const next = pick(pool);
    state.used.add(next.id);
    // Выбранная карточка остаётся на месте, невыбранная заменяется новой
    if (chosen === left) state.right = next;
    else state.left = next;

    return {
      correct: true,
      correctId: winner.id,
      score: state.score,
      finished: false,
      revealed,
      left: publicCard(state.left),
      right: publicCard(state.right),
    };
  }

  return { listCategories, startGame, answer };
}

module.exports = { createGameService, GameError };
