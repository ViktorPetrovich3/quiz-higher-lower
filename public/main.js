// Главная страница: подставляет личный рекорд гостя в карточки категорий.
// Подключение: <script src="main.js" defer></script> перед </body> в index.html
(function () {
  'use strict';
  document.querySelectorAll('a.cat[href*="category="]').forEach(function (card) {
    var slug = new URL(card.getAttribute('href'), location.href).searchParams.get('category');
    var out = card.querySelector('.cat__rec b');
    if (!slug || !out) return;
    try {
      out.textContent = (Number(localStorage.getItem('hol_record_' + slug)) || 0).toLocaleString('ru-RU');
    } catch (e) { /* хранилище недоступно */ }
  });
})();
