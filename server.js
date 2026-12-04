'use strict';

require('dotenv').config();
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const { Pool } = require('pg');

const { createGameStore } = require('./server/game/gameStore');
const { createGameService, GameError } = require('./server/game/gameService');
const { createGameRouter } = require('./server/routes/game');
const { createRepository } = require('./server/repository');
const { createCustomRepository } = require('./server/custom/customRepository');
const { createCustomService } = require('./server/custom/customService');
const { createCustomRouter } = require('./server/custom/customRouter');

const app = express();
const PORT = process.env.PORT || 3000;

const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: { rejectUnauthorized: false }
});

const repo = createRepository(pool);

app.use(express.urlencoded({ extended: true }));
app.use(express.json({ limit: '64kb' }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'change_this_secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 * 7
  }
}));

// Авторизация
app.get('/api/me', (req, res) => {
  if (!req.session.userId) {
    return res.json({ user: null });
  }
  res.json({
    user: {
      id: req.session.userId,
      name: req.session.userName
    }
  });
});

app.post('/api/register', async (req, res) => {
  const login = (req.body.login || '').trim();
  const password = req.body.password || '';
  const password2 = req.body.password2 || '';

  if (!/^[A-Za-z0-9_]{3,20}$/.test(login)) {
    return res.status(400).json({ error: 'Логин: 3–20 символов (латиница, цифры, _)' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });
  }
  if (password !== password2) {
    return res.status(400).json({ error: 'Пароли не совпадают' });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      'INSERT INTO users (Name, password_hash) VALUES ($1, $2) RETURNING Id, Name',
      [login, hash]
    );

    const userId = rows[0].id ?? rows[0].Id;
    const userName = rows[0].name ?? rows[0].Name;
    req.session.userId = userId;
    req.session.userName = userName;

    res.status(201).json({
      user: { id: userId, name: userName }
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Такой логин уже занят' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при регистрации' });
  }
});

app.post('/api/login', async (req, res) => {
  const login = (req.body.login || '').trim();
  const password = req.body.password || '';

  if (!login || !password) {
    return res.status(400).json({ error: 'Введите логин и пароль' });
  }

  try {
    const { rows } = await pool.query(
      'SELECT Id, Name, password_hash FROM users WHERE Name = $1',
      [login]
    );
    const user = rows[0];

    if (!user || !user.password_hash) {
      return res.status(401).json({ error: 'Проверьте логин и пароль' });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Проверьте логин и пароль' });
    }

    const userId = user.id ?? user.Id;
    const userName = user.name ?? user.Name;
    req.session.userId = userId;
    req.session.userName = userName;

    res.json({
      user: { id: userId, name: userName }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при входе' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Не удалось выйти' });
    }
    res.clearCookie('connect.sid');
    res.json({ ok: true });
  });
});

// Рекорды и лидерборд
app.get('/api/records', async (req, res) => {
  if (!req.session.userId) {
    return res.json({ records: {} });
  }

  try {
    const records = await repo.getUserBestScores(req.session.userId);
    res.json({ records });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при загрузке рекордов' });
  }
});

app.get('/api/leaderboard', async (req, res) => {
  const category = (req.query.category || 'films').trim();
  try {
    const leaders = await repo.getLeaderboard(category, 10);
    res.json({ category, leaders });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при загрузке таблицы лидеров' });
  }
});

// Игра
const store = createGameStore();
store.startSweeper();

// Пользовательские игры: создание, список в профиле, запуск по коду
const custom = createCustomService({
  repo: createCustomRepository(pool),
  startGame: (category, userId, extra) => gameService.startGame(category, userId, extra)
});

const gameService = createGameService({
  repo,
  store,
  // Результат сохраняется только для вошедшего игрока: рекорд категории или счёт в пользовательской игре
  onFinish: async ({ userId, category, score, meta }) => {
    if (!userId) return;
    if (meta && meta.customGameId) {
      await custom.saveResult({ userId, score, meta });
      return;
    }
    await repo.saveBestScore(userId, category, score);
  }
});

app.use('/api', createGameRouter(gameService));
app.use('/api', createCustomRouter(custom));

app.use('/api', (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Такого адреса API не существует' } });
});

app.use(express.static('public'));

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