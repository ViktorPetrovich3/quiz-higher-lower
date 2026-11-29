'use strict';

// Хранилище активных игр в памяти сервера.
// Состояние игры (текущая пара карточек, счёт, использованные объекты) живёт ТОЛЬКО здесь.
// Клиент получает лишь gameId, поэтому подделать счёт или узнать значение заранее нельзя.
//
// Ограничение: при перезапуске сервера активные игры пропадают (игрок просто начнёт заново).
// Если приложение будет работать в нескольких процессах, хранилище нужно вынести в БД/Redis.

function createGameStore({ ttlMs = 30 * 60 * 1000, maxGames = 5000, now = Date.now } = {}) {
  const games = new Map();

  function isExpired(state) {
    return now() - state.touchedAt > ttlMs;
  }

  function sweep() {
    for (const [id, state] of games) {
      if (isExpired(state)) games.delete(id);
    }
  }

  return {
    set(state) {
      if (games.size >= maxGames) {
        sweep();
        // Если всё ещё переполнено, удаляем самую старую игру (Map хранит порядок добавления)
        if (games.size >= maxGames) {
          games.delete(games.keys().next().value);
        }
      }
      state.touchedAt = now();
      games.set(state.id, state);
    },

    get(id) {
      const state = games.get(id);
      if (!state) return null;
      if (isExpired(state)) {
        games.delete(id);
        return null;
      }
      state.touchedAt = now();
      return state;
    },

    delete(id) {
      games.delete(id);
    },

    size() {
      return games.size;
    },

    // Периодическая очистка. unref() не даёт таймеру держать процесс живым.
    startSweeper(intervalMs = 60 * 1000) {
      const timer = setInterval(sweep, intervalMs);
      timer.unref();
      return timer;
    },

    sweep,
  };
}

module.exports = { createGameStore };
