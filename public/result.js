// Экран результата. Адрес: result.html?result=won|lost&score=7&record=12&isNew=1&category=films
// (или &custom=КОД для пользовательской игры). От исхода зависит и вид страницы: победа или поражение.
(function () {
  'use strict';

  var CATEGORIES = {
    films: '🎬 Фильмы',
    stars: '⭐ Знаменитости',
    country: '🌍 Страны',
    games: '🎮 Видеоигры',
    music: '🎵 Музыка'
  };

  function $(id) { return document.getElementById(id); }

  function plural(n, forms) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return forms[0];
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return forms[1];
    return forms[2];
  }

  function int(value) {
    var n = parseInt(value, 10);
    return isFinite(n) && n > 0 ? n : 0;
  }

  var params = new URLSearchParams(location.search);
  var outcome = params.get('result');

  // Без результата на этой странице делать нечего
  if (outcome !== 'won' && outcome !== 'lost') {
    location.replace('index.html');
    return;
  }

  var won = outcome === 'won';
  var score = int(params.get('score'));
  var record = Math.max(int(params.get('record')), score);
  var isNew = params.get('isNew') === '1' && score > 0;

  var rawCustom = params.get('custom') || '';
  var customCode = /^[A-Za-z0-9]{4,8}$/.test(rawCustom) ? rawCustom.toUpperCase() : '';
  var rawCategory = params.get('category') || 'films';
  var category = /^[a-z0-9_]{1,20}$/.test(rawCategory) ? rawCategory : 'films';

  // ---------- Вид экрана ----------

  var box = $('result');
  box.className = 'result ' + (won ? 'result--win' : 'result--lose');
  document.title = (won ? 'Победа' : 'Игра окончена') + ' — Выше или ниже';

  $('resultIcon').textContent = won ? '🏆' : '💔';
  $('resultEyebrow').textContent = won ? 'ПОБЕДА' : 'ИГРА ОКОНЧЕНА';

  var title = $('resultTitle');
  var accent = document.createElement('span');
  accent.className = 'grad';
  if (won) {
    title.appendChild(document.createTextNode('Ты прошёл '));
    accent.textContent = 'все карточки!';
  } else {
    title.appendChild(document.createTextNode('Не угадал, '));
    accent.textContent = 'но можно ещё!';
  }
  title.appendChild(accent);

  if (won) {
    $('resultText').textContent = 'Ты ответил верно на каждый вопрос и дошёл до конца. Идеальная игра!';
  } else if (score === 0) {
    $('resultText').textContent = 'Первый же ответ оказался неверным. Попробуй ещё раз, у тебя получится.';
  } else {
    $('resultText').textContent = 'Ты ответил верно ' + score + ' ' + plural(score, ['раз', 'раза', 'раз']) +
      ' подряд. Сыграй ещё раз и попробуй побить свой рекорд.';
  }

  $('resultNew').hidden = !isNew;
  $('resultScore').textContent = score.toLocaleString('ru-RU');
  $('resultRecord').textContent = record.toLocaleString('ru-RU');

  // ---------- Кнопки и подпись ----------

  var play = $('actionPlay');
  var second = $('actionSecond');
  var third = $('actionThird');

  if (customCode) {
    play.href = 'game.html?custom=' + encodeURIComponent(customCode);
    second.href = 'profile.html#my-games';
    second.textContent = 'Мои игры';
    third.href = 'index.html#categories';
    third.textContent = 'Выбрать категорию';
    $('resultCategory').textContent = '🎯 Своя игра';

    fetch('/api/custom-games/' + encodeURIComponent(customCode))
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && data.game) $('resultCategory').textContent = data.game.icon + ' ' + data.game.title;
      })
      .catch(function () { /* оставляем общую подпись */ });
  } else {
    play.href = 'game.html?category=' + encodeURIComponent(category);
    second.href = 'index.html#leaders';
    third.href = 'index.html#categories';
    $('resultCategory').textContent = CATEGORIES[category] || '🎯 Игра';
  }
})();
