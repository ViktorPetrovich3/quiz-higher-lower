'use strict';

// SQL пользовательских игр. Таблицы создаёт db/002_custom_games.sql.
function createCustomRepository(pool) {
  return {
    // Игра и карточки вставляются одной транзакцией. Ошибка 23505 = код занят.
    async create(game, items) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query(
          `INSERT INTO custom_games
             (code, creator_id, title, description, question, unit, icon, color, access, show_values)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id`,
          [game.code, game.creatorId, game.title, game.description, game.question, game.unit,
           game.icon, game.color, game.access, game.showValues]
        );
        const id = rows[0].id;
        const params = [id];
        const tuples = items.map((it, i) => {
          params.push(it.name, it.value, it.image);
          return `($1, $${i * 3 + 2}, $${i * 3 + 3}, $${i * 3 + 4})`;
        });
        await client.query(
          `INSERT INTO custom_game_items (game_id, name, value, image_url) VALUES ${tuples.join(', ')}`,
          params
        );
        await client.query('COMMIT');
        return id;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async countByCreator(userId) {
      const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM custom_games WHERE creator_id = $1', [userId]);
      return rows[0].n;
    },

    async findByCode(code) {
      const { rows } = await pool.query(
        `SELECT g.id, g.code, g.creator_id, u.name AS creator_name, g.title, g.description, g.question,
                g.unit, g.icon, g.color, g.access, g.show_values, g.created_at
           FROM custom_games g JOIN users u ON u.id = g.creator_id
          WHERE g.code = $1`,
        [code]
      );
      return rows[0] || null;
    },

    async getItems(gameId) {
      const { rows } = await pool.query(
        'SELECT id, name, value, image_url FROM custom_game_items WHERE game_id = $1 ORDER BY id',
        [gameId]
      );
      return rows;
    },

    async listByCreator(userId) {
      const { rows } = await pool.query(
        `SELECT g.code, g.title, g.description, g.icon, g.color, g.access, g.created_at,
                (SELECT COUNT(*) FROM custom_game_items i WHERE i.game_id = g.id)::int AS items_count,
                (SELECT COUNT(*) FROM custom_game_scores x WHERE x.game_id = g.id)::int AS players,
                COALESCE(s.best_score, 0) AS best_score,
                COALESCE(s.games_played, 0) AS games_played
           FROM custom_games g
           LEFT JOIN custom_game_scores s ON s.game_id = g.id AND s.user_id = g.creator_id
          WHERE g.creator_id = $1
          ORDER BY g.created_at DESC
          LIMIT 100`,
        [userId]
      );
      return rows;
    },

    async remove(gameId, creatorId) {
      const res = await pool.query('DELETE FROM custom_games WHERE id = $1 AND creator_id = $2', [gameId, creatorId]);
      return res.rowCount > 0;
    },

    async saveScore({ gameId, userId, score }) {
      await pool.query(
        `INSERT INTO custom_game_scores (game_id, user_id, best_score, games_played)
         VALUES ($1, $2, $3, 1)
         ON CONFLICT (game_id, user_id)
         DO UPDATE SET best_score = GREATEST(custom_game_scores.best_score, EXCLUDED.best_score),
                       games_played = custom_game_scores.games_played + 1,
                       updated_at = now()`,
        [gameId, userId, score]
      );
    },

    async getLeaderboard(gameId, limit = 10) {
      const { rows } = await pool.query(
        `SELECT u.name, s.best_score AS score
           FROM custom_game_scores s JOIN users u ON u.id = s.user_id
          WHERE s.game_id = $1 AND s.best_score > 0
          ORDER BY s.best_score DESC, s.updated_at ASC
          LIMIT $2`,
        [gameId, limit]
      );
      return rows;
    },

    async getUserScore(gameId, userId) {
      const { rows } = await pool.query(
        'SELECT best_score, games_played FROM custom_game_scores WHERE game_id = $1 AND user_id = $2',
        [gameId, userId]
      );
      return rows[0] || null;
    },
  };
}

module.exports = { createCustomRepository };
