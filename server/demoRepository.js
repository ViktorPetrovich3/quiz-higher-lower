'use strict';

// Демо-данные для разработки, пока БД не заполнена. Включается так: USE_DEMO_DATA=1 npm start
// Все названия и значения ВЫДУМАНЫ для проверки игры и не имеют отношения к реальности.
// Удалить режим можно, когда в БД появятся настоящие данные.

const { CATEGORY_NAMES } = require('./categories');

const UNITS = {
  films: 'млн $',
  stars: 'млн подписчиков',
  country: 'млн человек',
  games: 'млн копий',
  music: 'млн прослушиваний',
};

function build() {
  const categories = [];
  const items = new Map();
  let itemId = 1;
  let catId = 1;

  for (const [slug, name] of Object.entries(CATEGORY_NAMES)) {
    const id = catId++;
    categories.push({ id, slug, name, unit: UNITS[slug] });
    const list = [];
    for (let i = 1; i <= 15; i++) {
      list.push({
        id: itemId++,
        name: `${name}: тестовый объект ${i}`,
        image: '/img/demo.svg',
        unit: UNITS[slug],
        // значения разные в пределах категории (псевдослучайные, но постоянные)
        value: ((i * 7919 + id * 104729) % 9973) * 10 + i,
      });
    }
    items.set(slug, list);
    items.set(String(id), list);
  }
  return { categories, items };
}

function createDemoRepository() {
  const { categories, items } = build();
  return {
    async getCategories() {
      return categories.map((c) => ({ ...c }));
    },
    async getObjectsByCategory(category) {
      const list = items.get(String(category).trim().toLowerCase());
      return list ? list.map((o) => ({ ...o })) : null;
    },
  };
}

module.exports = { createDemoRepository };
