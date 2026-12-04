'use strict';

const express = require('express');
const { GameError } = require('../game/gameService');

// Маршруты пользовательских игр. Монтируется как app.use('/api', ...).
function createCustomRouter(service) {
  const router = express.Router();
  const userId = (req) => (req.session && req.session.userId) || null;

  const handle = (fn, status = 200) => async (req, res, next) => {
    try {
      res.status(status).json(await fn(req));
    } catch (err) {
      next(err);
    }
  };

  const requireAuth = (req, res, next) => {
    if (!userId(req)) return next(new GameError(401, 'UNAUTHORIZED', 'Войдите в аккаунт'));
    next();
  };

  // «mine» объявлен раньше «:code», иначе Express примет его за код игры
  router.get('/custom-games/mine', requireAuth, handle(async (req) => ({ games: await service.mine(userId(req)) })));

  router.post('/custom-games', requireAuth, handle(async (req) => ({ game: await service.create(userId(req), req.body) }), 201));

  router.get('/custom-games/:code', handle(async (req) => ({ game: await service.get(userId(req), req.params.code) })));
  router.delete('/custom-games/:code', requireAuth, handle((req) => service.remove(userId(req), req.params.code)));
  router.post('/custom-games/:code/start', handle((req) => service.start(userId(req), req.params.code)));
  router.get('/custom-games/:code/leaderboard', handle((req) => service.leaderboard(userId(req), req.params.code)));

  return router;
}

module.exports = { createCustomRouter };
