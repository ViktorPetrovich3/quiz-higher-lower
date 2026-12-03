'use strict';

const { CATEGORY_NAMES, slugByName } = require('./categories');

function createRepository(pool) {
  async function findCategory(category) {
    const key = String(category).trim();
    if (/^\d+$/.test(key)) {
      const { rows } = await pool.query(
        'SELECT id, name, unit FROM categories WHERE id = $1',
        [Number(key)]
      );
      return rows[0] || null;
    }
    const name = CATEGORY_NAMES[key.toLowerCase()];
    if (!name) return null;
    const { rows } = await pool.query(
      'SELECT id, name, unit FROM categories WHERE lower(name) = lower($1)',
      [name]
    );
    return rows[0] || null;
  }

  return {
    async getCategories() {
      const { rows } = await pool.query('SELECT id, name, unit FROM categories ORDER BY id');
      return rows.map((r) => ({ id: r.id, slug: slugByName(r.name), name: r.name, unit: r.unit }));
    },

    async getObjectsByCategory(category) {
      const found = await findCategory(category);
      if (!found) return null;

      const { rows } = await pool.query(
        'SELECT id, name, image_url, value FROM items WHERE category_id = $1',
        [found.id]
      );

      return rows
        .filter((row) => row.value !== null)
        .map((row) => ({
          id: row.id,
          name: row.name,
          image: row.image_url,
          unit: found.unit,
          value: Number(row.value),
        }));
    },

    async getUserBestScores(userId) {
      if (!userId) return {};

      const { rows } = await pool.query(
        `SELECT c.name, r.best_score
         FROM records r
         JOIN categories c ON c.id = r.category_id
         WHERE r.user_id = $1`,
        [userId]
      );

      const result = {};
      for (const row of rows) {
        const slug = slugByName(row.name);
        if (slug) {
          result[slug] = Number(row.best_score) || 0;
        }
      }
      return result;
    },

    async saveBestScore(userId, category, score) {
      if (!userId || typeof score !== 'number' || score < 0) return null;

      const found = await findCategory(category);
      if (!found) return null;

      const { rows } = await pool.query(
        `INSERT INTO records (user_id, category_id, best_score)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, category_id)
         DO UPDATE SET best_score = GREATEST(records.best_score, EXCLUDED.best_score)
         RETURNING best_score`,
        [userId, found.id, Math.floor(score)]
      );

      return rows[0] ? Number(rows[0].best_score) : null;
    },

    async getLeaderboard(category, limit = 10) {
      const found = await findCategory(category);
      if (!found) return [];

      const safeLimit = Math.max(1, Math.min(50, Number(limit) || 10));
      const { rows } = await pool.query(
        `SELECT u.name AS player, r.best_score
         FROM records r
         JOIN users u ON u.id = r.user_id
         WHERE r.category_id = $1 AND r.best_score > 0
         ORDER BY r.best_score DESC, r.id ASC
         LIMIT $2`,
        [found.id, safeLimit]
      );

      return rows.map((row, index) => ({
        rank: index + 1,
        player: row.player,
        score: Number(row.best_score) || 0,
      }));
    },
  };
}

module.exports = { createRepository };