'use strict';

require('dotenv').config();
const express = require('express');

const { createGameStore } = require('./server/game/gameStore');
const { createGameService, GameError } = require('./server/game/gameService');
const { createGameRouter } = require('./server/routes/game');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10kb' }));

// Игра
// Источник данных: настоящая БД или демо-данные (USE_DEMO_DATA=1), пока БД не заполнена
let repo;
if (process.env.USE_DEMO_DATA === '1') {
  console.log('Режим демо-данных: используются выдуманные объекты, БД не нужна');
  repo = require('./server/demoRepository').createDemoRepository();
} else {
  const { pool } = require('./server/db');
  repo = require('./server/repository').createRepository(pool);
}

const store = createGameStore();
store.startSweeper();
const gameService = createGameService({
  repo,
  store,
  // Этап 3 (Ефимович): здесь подключается сохранение рекорда и истории игры игрока
  // onFinish: async ({ userId, category, score, result }) => { ... },
});
app.use('/api', createGameRouter(gameService));

// Неизвестный адрес API отдаёт JSON, а не HTML
app.use('/api', (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Такого адреса нет' } });
});

// Статические файлы (HTML, CSS, JS, изображения)
app.use(express.static('public'));

// Общий обработчик ошибок: формат { error: { code, message } }
app.use((err, req, res, next) => {
  if (err instanceof GameError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Некорректный JSON' } });
  }
  console.error(err);
  res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Ошибка сервера' } });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен! Смотрите страницу: http://localhost:${PORT}`);
});
