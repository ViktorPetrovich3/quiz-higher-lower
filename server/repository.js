'use strict';

const { CATEGORY_NAMES, slugByName } = require('./categories');

// Все SQL-запросы игры собраны здесь. Запросы параметризованные ($1, $2).
//
// Схема БД (Aiven, public):
//   categories(id int4, name text, unit text)
//   items(id int4, name text, category_id int4, value int8, image_url text)
//   users(id, name, password_hash)           — Ефимович
//   records(id, user_id, category_id, best_score) — Ефимович

function createRepository(pool) {
  // category: числовой id ("3") или slug ("films")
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

    // Возвращает null, если категории нет, и массив объектов (возможно пустой) иначе
    async getObjectsByCategory(category) {
      const found = await findCategory(category);
      if (!found) return null;

      const { rows } = await pool.query(
        'SELECT id, name, image_url, value FROM items WHERE category_id = $1',
        [found.id]
      );

      return rows
        .filter((row) => row.value !== null) // объект без значения играть не может
        .map((row) => ({
          id: row.id,
          name: row.name,
          image: row.image_url,
          unit: found.unit,
          // pg отдаёт int8 строкой; значения до 2^53 безопасно помещаются в Number
          value: Number(row.value),
        }));
    },
  };
}

module.exports = { createRepository };
