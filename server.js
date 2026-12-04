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

app.post('/api/reset-password', async (req, res) => {
  const login = (req.body.login || '').trim();
  const password = req.body.newPassword || req.body.password || '';
  const password2 = req.body.newPassword2 || req.body.password2 || '';

  if (!login) {
    return res.status(400).json({ error: 'Введите логин' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });
  }
  if (password !== password2) {
    return res.status(400).json({ error: 'Пароли не совпадают' });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    const { rowCount } = await pool.query(
      'UPDATE users SET password_hash = $1 WHERE Name = $2',
      [hash, login]
    );

    if (!rowCount) {
      return res.status(404).json({ error: 'Пользователь с таким логином не найден' });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при сбросе пароля' });
  }
});

app.post('/api/profile/login', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  const newLogin = (req.body.login || req.body.newLogin || '').trim();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(newLogin)) {
    return res.status(400).json({ error: 'Логин: 3–20 символов (латиница, цифры, _)' });
  }

  try {
    const { rows } = await pool.query(
      'UPDATE users SET Name = $1 WHERE Id = $2 RETURNING Id, Name',
      [newLogin, req.session.userId]
    );

    if (!rows[0]) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }

    const userId = rows[0].id ?? rows[0].Id;
    const userName = rows[0].name ?? rows[0].Name;
    req.session.userName = userName;

    res.json({ user: { id: userId, name: userName } });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Такой логин уже занят' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при смене логина' });
  }
});

app.post('/api/profile/password', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  const currentPassword = req.body.currentPassword || req.body.oldPassword || '';
  const newPassword = req.body.newPassword || req.body.password || '';
  const newPassword2 = req.body.newPassword2 || req.body.password2 || newPassword;

  if (!currentPassword) {
    return res.status(400).json({ error: 'Введите текущий пароль' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Новый пароль должен быть не короче 6 символов' });
  }
  if (newPassword !== newPassword2) {
    return res.status(400).json({ error: 'Новые пароли не совпадают' });
  }

  try {
    const { rows } = await pool.query(
      'SELECT password_hash FROM users WHERE Id = $1',
      [req.session.userId]
    );
    const user = rows[0];
    if (!user || !user.password_hash) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }

    const ok = await bcrypt.compare(currentPassword, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Неверный текущий пароль' });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query(
      'UPDATE users SET password_hash = $1 WHERE Id = $2',
      [hash, req.session.userId]
    );

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при смене пароля' });
  }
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