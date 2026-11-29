'use strict';

const express = require('express');
const { createGameHandlers } = require('./gameHandlers');

function createGameRouter(service) {
  const router = express.Router();
  const h = createGameHandlers(service);

  router.get('/categories', h.categories);
  router.post('/game/start', h.start);
  router.post('/game/answer', h.answer);

  return router;
}

module.exports = { createGameRouter };
