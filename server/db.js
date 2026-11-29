'use strict';

require('dotenv').config();
const { Pool } = require('pg');

// Пул соединений к PostgreSQL на Aiven. Параметры берутся из .env (в репозиторий не попадает).
// Aiven требует SSL. Для строгой проверки скачайте CA-сертификат сервиса в консоли Aiven
// и передайте его в ssl.ca; rejectUnauthorized: false подходит для учебного проекта.
const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('Ошибка соединения с БД:', err.message);
});

module.exports = { pool };
