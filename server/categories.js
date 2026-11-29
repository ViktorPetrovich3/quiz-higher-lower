'use strict';

// В таблице categories нет поля slug, а ссылки на главной ведут на game.html?category=films.
// Поэтому соответствие «slug → название категории в БД» задано здесь.
// Названия должны совпадать с теми, что внесёт в таблицу categories Ковш/Ефимович
// (регистр не важен). Также игру можно запустить по числовому id: game.html?category=3.
const CATEGORY_NAMES = {
  films: 'Фильмы',
  stars: 'Знаменитости',
  country: 'Страны',
  games: 'Видеоигры',
  music: 'Музыка',
};

function slugByName(name) {
  const lower = String(name).toLowerCase();
  for (const [slug, n] of Object.entries(CATEGORY_NAMES)) {
    if (n.toLowerCase() === lower) return slug;
  }
  return null;
}

module.exports = { CATEGORY_NAMES, slugByName };
