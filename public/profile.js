// Личный кабинет: ник вошедшего игрока, рекорды, место в топе и список созданных игр.
(function () {
  'use strict';

  var SLUGS = ['films', 'stars', 'country', 'games', 'music'];
  var MEDALS = ['🥇', '🥈', '🥉'];
  var currentUser = null;

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function getJson(url) {
    return fetch(url).then(function (res) {
      return res.ok ? res.json() : null;
    }).catch(function () { return null; });
  }

  function plural(n, forms) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return forms[0];
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return forms[1];
    return forms[2];
  }

  // ---------- Оформление (аватар и цвет, только в браузере) ----------

  function applyStyle(style) {
    $('avatarBadge').textContent = style.avatar;
    $('avatarBadge').style.setProperty('--clr', style.accent);
    $('avatarSelect').value = style.avatar;
    $('colorSelect').value = style.accent;
  }

  $('profileForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!currentUser) return;
    var style = { avatar: $('avatarSelect').value, accent: $('colorSelect').value };
    window.HOL.saveStyle(currentUser, style);
    applyStyle(style);
    window.HOL.renderHeader(currentUser);   // аватар в шапке меняется сразу
    $('saveFeedback').textContent = 'Аватар сохранён, он виден в шапке на всех страницах.';
  });

  // ---------- Рекорды и места ----------

  function renderRecords(records) {
    var best = 0;
    var withRecord = 0;
    SLUGS.forEach(function (slug) {
      var value = Number(records[slug]) || 0;
      if (value > best) best = value;
      if (value > 0) withRecord++;
      document.querySelectorAll('[data-cat="' + slug + '"], [data-table-cat="' + slug + '"]').forEach(function (node) {
        node.textContent = value.toLocaleString('ru-RU');
      });
    });
    $('bestTotal').textContent = best.toLocaleString('ru-RU');
    $('catsCount').textContent = String(withRecord);
  }

  function renderPlaces(name, records) {
    SLUGS.forEach(function (slug) {
      var cell = document.querySelector('[data-place-cat="' + slug + '"]');
      if (!cell || !(Number(records[slug]) > 0)) return;
      getJson('/api/leaderboard?category=' + slug).then(function (data) {
        var leaders = data && Array.isArray(data.leaders) ? data.leaders : [];
        var found = leaders.filter(function (l) { return l.player === name; })[0];
        if (found) {
          cell.textContent = (MEDALS[found.rank - 1] || '') + ' ' + found.rank + ' место';
          cell.className = 'status status--ok';
        } else {
          cell.textContent = 'вне топ-10';
          cell.className = 'status status--done';
        }
      });
    });
  }

  // ---------- Мои игры ----------

  function gameUrl(code) {
    return location.origin + location.pathname.replace(/[^/]*$/, '') + 'game.html?custom=' + encodeURIComponent(code);
  }

  function copyLink(code, button) {
    var url = gameUrl(code);
    function done() {
      var old = button.textContent;
      button.textContent = 'Ссылка скопирована ✓';
      setTimeout(function () { button.textContent = old; }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, function () { window.prompt('Скопируйте ссылку:', url); });
    } else {
      window.prompt('Скопируйте ссылку:', url);
    }
  }

  function removeGame(game, card) {
    if (!window.confirm('Удалить игру «' + game.title + '»? Это нельзя отменить.')) return;
    fetch('/api/custom-games/' + encodeURIComponent(game.code), { method: 'DELETE' }).then(function (res) {
      if (!res.ok) throw new Error('fail');
      card.remove();
      var left = $('myGames').querySelectorAll('.game-card').length;
      $('gamesCount').textContent = String(left);
      if (left === 0) renderEmpty();
    }).catch(function () {
      window.alert('Не удалось удалить игру. Попробуйте ещё раз.');
    });
  }

  function renderEmpty() {
    var box = $('myGames');
    box.textContent = '';
    var p = el('p', 'my-games__empty', 'Вы ещё не создали ни одной игры. Придумайте вопрос, добавьте карточки — и играйте сами или с друзьями.');
    var link = el('a', 'btn btn--main btn--small', '+ Создать первую игру');
    link.href = 'create-game.html';
    p.appendChild(document.createElement('br'));
    p.appendChild(link);
    box.appendChild(p);
  }

  function gameCard(game) {
    var card = el('article', 'game-card');
    card.style.setProperty('--clr', game.color || '#7c5cff');

    var top = el('div', 'game-card__top');
    top.appendChild(el('span', 'game-card__icon', game.icon));
    top.appendChild(el('span', 'game-card__badge', game.access === 'private' ? '🔒 Только я' : '🔗 По ссылке'));
    card.appendChild(top);

    card.appendChild(el('h3', 'game-card__title', game.title));
    if (game.description) card.appendChild(el('p', 'game-card__desc', game.description));

    var cards = game.itemsCount + ' ' + plural(game.itemsCount, ['карточка', 'карточки', 'карточек']);
    var meta = cards + ' · лучший счёт: ' + game.myBest;
    if (game.access === 'link') meta += ' · игроков: ' + game.players;
    card.appendChild(el('p', 'game-card__meta', meta));

    var actions = el('div', 'game-card__actions');
    var play = el('a', 'btn btn--main btn--small', 'Играть');
    play.href = 'game.html?custom=' + encodeURIComponent(game.code);
    actions.appendChild(play);

    if (game.access === 'link') {
      var copy = el('button', 'btn btn--ghost btn--small', 'Копировать ссылку');
      copy.type = 'button';
      copy.addEventListener('click', function () { copyLink(game.code, copy); });
      actions.appendChild(copy);
    }

    var del = el('button', 'btn btn--ghost btn--small btn--danger-text', 'Удалить');
    del.type = 'button';
    del.addEventListener('click', function () { removeGame(game, card); });
    actions.appendChild(del);

    card.appendChild(actions);
    return card;
  }

  function renderGames(games) {
    $('gamesCount').textContent = String(games.length);
    if (games.length === 0) {
      renderEmpty();
      return;
    }
    var box = $('myGames');
    box.textContent = '';
    games.forEach(function (g) { box.appendChild(gameCard(g)); });
  }

  // ---------- Загрузка ----------

  window.HOL.ready.then(function (user) {
    if (!user) return;
    currentUser = user;
    $('playerName').textContent = user.name;
    applyStyle(window.HOL.getStyle(user));

    getJson('/api/records').then(function (data) {
      var records = data && data.records ? data.records : {};
      renderRecords(records);
      renderPlaces(user.name, records);
    });

    getJson('/api/custom-games/mine').then(function (data) {
      if (!data) {
        $('myGames').textContent = '';
        $('myGames').appendChild(el('p', 'my-games__empty', 'Не удалось загрузить список игр. Обновите страницу.'));
        return;
      }
      renderGames(data.games || []);
    });
  });
})();
