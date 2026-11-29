'use strict';

// Обработчики запросов. Отделены от Express-роутера, чтобы их можно было тестировать
// без установленного express (в них только req.body, req.session и res.json).

function createGameHandlers(service) {
  return {
    async categories(req, res, next) {
      try {
        res.json({ categories: await service.listCategories() });
      } catch (err) {
        next(err);
      }
    },

    async start(req, res, next) {
      try {
        const body = req.body || {};
        // userId появится, когда Ефимович подключит сессии (req.session.userId)
        const userId = (req.session && req.session.userId) || null;
        res.json(await service.startGame(body.category, userId));
      } catch (err) {
        next(err);
      }
    },

    answer(req, res, next) {
      try {
        const body = req.body || {};
        res.json(service.answer(body.gameId, body.choiceId));
      } catch (err) {
        next(err);
      }
    },
  };
}

module.exports = { createGameHandlers };
