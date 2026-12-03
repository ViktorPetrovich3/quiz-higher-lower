'use strict';

require('dotenv').config();
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const { Pool } = require('pg');

const { createGameStore } = require('./server/game/gameStore');
const { createGameService, GameError } = require('./server/game/gameService');
const { createGameRouter } = require('./server/routes/game');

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

app.use(express.urlencoded({ extended: true }));
app.use(express.json({ limit: '10kb' }));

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

    req.session.userId = rows[0].id;
    req.session.userName = rows[0].name;

    res.status(201).json({
      user: { id: rows[0].id, name: rows[0].name }
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Такой логин уже занят' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при регистрации' });
  }
});

app.post('/api/reset-password', async (req, res) => {
  const login = (req.body.login || '').trim();
  const newPassword = req.body.newPassword || '';
  const newPassword2 = req.body.newPassword2 || '';

  if (!/^[A-Za-z0-9_]{3,20}$/.test(login)) {
    return res.status(400).json({ error: 'Логин: 3–20 символов (латиница, цифры, _)' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Новый пароль должен быть не короче 6 символов' });
  }
  if (newPassword !== newPassword2) {
    return res.status(400).json({ error: 'Пароли не совпадают' });
  }

  try {
    const hash = await bcrypt.hash(newPassword, 10);
    const { rowCount } = await pool.query(
      'UPDATE users SET password_hash = $1 WHERE Name = $2',
      [hash, login]
    );

    if (rowCount === 0) {
      return res.status(404).json({ error: 'Пользователь с таким логином не найден' });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при смене пароля' });
  }
});

app.post('/api/profile/login', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Требуется вход в аккаунт' });
  }

  const newLogin = (req.body.newLogin || '').trim();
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

    const updatedId = rows[0].id ?? rows[0].Id;
    const updatedName = rows[0].name ?? rows[0].Name;
    req.session.userName = updatedName;

    res.json({ user: { id: updatedId, name: updatedName } });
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
    return res.status(401).json({ error: 'Требуется вход в аккаунт' });
  }

  const currentPassword = req.body.currentPassword || '';
  const newPassword = req.body.newPassword || '';
  const newPassword2 = req.body.newPassword2 || '';

  if (!currentPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'Новый пароль должен быть не короче 6 символов' });
  }
  if (newPassword !== newPassword2) {
    return res.status(400).json({ error: 'Новые пароли не совпадают' });
  }

  try {
    const { rows } = await pool.query(
      'SELECT Id, Name, password_hash FROM users WHERE Id = $1',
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

    req.session.userId = user.id;
    req.session.userName = user.name;

    res.json({
      user: { id: user.id, name: user.name }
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

// Игра
const repo = require('./server/repository').createRepository(pool);

const store = createGameStore();
store.startSweeper();

const gameService = createGameService({
  repo,
  store,
  onFinish: async ({ userId, category, score, result }) => {
    if (!userId) return;
    await pool.query(
      'INSERT INTO records (user_id, category, score, result) VALUES ($1, $2, $3, $4)',
      [userId, category, score, JSON.stringify(result)]
    );
  }
});

app.use('/api', createGameRouter(gameService));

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