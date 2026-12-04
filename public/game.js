// Игровой экран «Выше или ниже»: связь страницы с сервером через fetch.
// Значения показателей сервер присылает только после ответа игрока.
(function () {
  'use strict';

  // Подписи для категорий (slug из ссылки game.html?category=...)
  var INFO = {
    films:   { emoji: '🎬', name: 'Фильмы',       tag: 'Фильм',       metric: 'Мировые сборы', question: 'У какого фильма сборы', accent: 'выше?' },
    stars:   { emoji: '⭐', name: 'Знаменитости', tag: 'Знаменитость', metric: 'Подписчиков',   question: 'У кого подписчиков',    accent: 'больше?' },
    country: { emoji: '🌍', name: 'Страны',       tag: 'Страна',      metric: 'Население',     question: 'В какой стране население', accent: 'больше?' },
    games:   { emoji: '🎮', name: 'Видеоигры',    tag: 'Видеоигра',   metric: 'Продано копий', question: 'Какая игра продалась',  accent: 'лучше?' },
    music:   { emoji: '🎵', name: 'Музыка',       tag: 'Трек',        metric: 'Прослушиваний', question: 'У какого трека прослушиваний', accent: 'больше?' }
  };
  var DEFAULT_INFO = { emoji: '🎯', name: 'Игра', tag: 'Объект', metric: 'Значение', question: 'У какого объекта значение', accent: 'больше?' };

  var REVEAL_MS = 1600;   // сколько показываем результат раунда до смены карточки
  var NBSP = ' ';

  var params = new URLSearchParams(location.search);
  // game.html?category=films — игра категории, game.html?custom=ABC123 — пользовательская игра
  var customCode = params.get('custom');
  var category = customCode ? 'custom:' + customCode.toUpperCase() : (params.get('category') || 'films');
  var info = INFO[category] || DEFAULT_INFO;
  var recordKey = 'hol_record_' + category;

  function $(id) { return document.getElementById(id); }

  var els = {
    category: $('game-category'),
    question: $('question-title'),
    hint: $('round-hint'),
    score: $('score'),
    record: $('record'),
    comparison: $('comparison'),
    result: $('result'),
    resultTitle: $('result-title'),
    resultText: $('result-text'),
    again: $('btn-again')
  };
  var cardEls = { left: $('card-left'), right: $('card-right') };

  // Состояние игры
  var state = {
    gameId: null,
    cards: { left: null, right: null },   // { id, name, image, unit, value? }
    score: 0,
    startRecord: 0,
    busy: false
  };

  // ---------- Рекорд гостя (localStorage) ----------

  function getRecord() {
    try { return Number(localStorage.getItem(recordKey)) || 0; } catch (e) { return 0; }
  }

  function saveRecord(value) {
    try { localStorage.setItem(recordKey, String(value)); } catch (e) { /* хранилище недоступно */ }
  }

  // ---------- Форматирование значений ----------

  function num(n, maxFraction) {
    return n.toLocaleString('ru-RU', { maximumFractionDigits: maxFraction });
  }

  // 2942661253 + "$" → «2,94 млрд $»; если единица уже «млн …», сокращение не нужно
  function formatValue(value, unit) {
    unit = unit || '';
    var text;
    if (/^(млн|млрд|тыс)/i.test(unit)) {
      text = num(value, 2);
    } else if (value >= 1e9) {
      text = num(value / 1e9, 2) + NBSP + 'млрд';
    } else if (value >= 1e6) {
      text = num(value / 1e6, 2) + NBSP + 'млн';
    } else {
      text = num(value, 0);
    }
    return unit ? text + NBSP + unit : text;
  }

  // ---------- Запросы к серверу ----------

  function ApiError(code, message) {
    this.code = code;
    this.message = message;
  }

  function post(path, body) {
    return fetch('/api' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) {
          var err = data && data.error ? data.error : {};
          throw new ApiError(err.code || 'SERVER_ERROR', err.message || 'Ошибка сервера');
        }
        return data;
      });
    }, function () {
      throw new ApiError('NETWORK', 'Нет связи с сервером. Проверь подключение и попробуй снова.');
    });
  }

  function get(path) {
    return fetch('/api' + path).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) {
          var err = data && data.error ? data.error : {};
          throw new ApiError(err.code || 'SERVER_ERROR', err.message || 'Ошибка сервера');
        }
        return data;
      });
    }, function () {
      throw new ApiError('NETWORK', 'Нет связи с сервером. Проверь подключение и попробуй снова.');
    });
  }

  // ---------- Отрисовка ----------

  function setScore(value) {
    state.score = value;
    els.score.textContent = String(value);
  }

  function setRecordText(value) {
    els.record.textContent = num(value, 0);
  }

  function renderCard(side, card, knownValue) {
    var el = cardEls[side];
    var img = el.querySelector('img');

    el.classList.remove('correct', 'incorrect', 'is-revealed');
    el.querySelector('.movie-card__status').textContent = '';

    img.removeAttribute('data-fallback');
    img.onerror = function () {
      if (!img.getAttribute('data-fallback')) {
        img.setAttribute('data-fallback', '1');
        img.src = '/img/demo.svg';   // запасная картинка, если файл не найден
      }
    };
    img.src = card.image || '/img/demo.svg';
    img.alt = card.name;

    el.querySelector('.movie-card__tag').textContent = info.tag;
    el.querySelector('h3').textContent = card.name;
    el.querySelector('.js-label').textContent = info.metric;
    el.setAttribute('aria-label', card.name + ' — выбрать эту карточку');

    state.cards[side] = { id: card.id, name: card.name, image: card.image, unit: card.unit };
    setValue(side, knownValue);
  }

  // value === undefined → значение скрыто («?»)
  function setValue(side, value) {
    var el = cardEls[side];
    var strong = el.querySelector('.js-value');
    if (value === undefined || value === null) {   // null: автор игры скрыл значения
      strong.textContent = '?';
      el.classList.add('is-unknown');
    } else {
      strong.textContent = formatValue(value, state.cards[side].unit);
      el.classList.remove('is-unknown');
      state.cards[side].value = value;
    }
  }

  function lock(on) {
    els.comparison.classList.toggle('is-locked', on);
  }

  function showResult(kind, title, text, canReplay) {
    els.result.className = 'result' + (kind ? ' result--' + kind : '');
    els.resultTitle.textContent = title;
    els.resultText.textContent = text;
    els.again.hidden = !canReplay;
    els.result.hidden = false;
    els.hint.textContent = '';
    if (canReplay) els.again.focus();
  }

  function showError(err, canReplay) {
    showResult('lose', 'Что-то пошло не так', err.message, canReplay);
  }

  // ---------- Ход игры ----------

  function startGame() {
    state.busy = true;
    state.gameId = null;
    els.result.hidden = true;
    els.hint.textContent = 'Нажми на карточку, у которой значение больше';
    els.comparison.classList.add('is-loading');
    lock(true);
    setScore(0);
    state.startRecord = getRecord();
    setRecordText(state.startRecord);

    var startRequest = customCode
      ? post('/custom-games/' + encodeURIComponent(customCode) + '/start', {})
      : post('/game/start', { category: category });
    return startRequest.then(function (game) {
      state.gameId = game.gameId;
      renderCard('left', game.left);
      renderCard('right', game.right);
      els.comparison.classList.remove('is-loading');
      lock(false);
      state.busy = false;
    }).catch(function (err) {
      els.comparison.classList.remove('is-loading');
      var text = err.code === 'NOT_ENOUGH_OBJECTS' || err.code === 'CATEGORY_NOT_FOUND'
        ? 'В этой категории пока нет данных для игры. Выбери другую категорию.'
        : err.message;
      showResult('lose', 'Не удалось начать игру', text, err.code === 'NETWORK' || err.code === 'SERVER_ERROR');
    });
  }

  function choose(side) {
    if (state.busy || !state.gameId) return;
    state.busy = true;
    lock(true);

    var other = side === 'left' ? 'right' : 'left';

    post('/game/answer', { gameId: state.gameId, choiceId: state.cards[side].id }).then(function (res) {
      // Раскрываем значения обеих карточек
      res.revealed.forEach(function (r) {
        var s = state.cards.left.id === r.id ? 'left' : 'right';
        setValue(s, r.value);
      });
      cardEls[side].classList.add(res.correct ? 'correct' : 'incorrect');
      cardEls[side].querySelector('.movie-card__status').textContent = res.correct ? '✓ Верно' : '✕ Неверно';
      cardEls[other].classList.add('is-revealed');
      setScore(res.score);

      if (res.correct && res.score > getRecord()) {
        saveRecord(res.score);
        setRecordText(res.score);
      }

      if (res.finished) {
        finishGame(res);
        return;
      }

      // Игра продолжается: выбранная карточка остаётся (со своим значением), вторая меняется
      setTimeout(function () {
        var keptValue = state.cards[side].value;
        renderCard(side, res[side], keptValue);
        cardEls[side].classList.remove('is-unknown');
        renderCard(other, res[other]);
        cardEls[other].classList.remove('is-new');
        void cardEls[other].offsetWidth;   // перезапуск анимации
        cardEls[other].classList.add('is-new');
        lock(false);
        state.busy = false;
      }, REVEAL_MS);
    }).catch(function (err) {
      if (err.code === 'GAME_NOT_FOUND') {
        showResult('lose', 'Игра устарела', 'Игра была неактивна слишком долго. Начни заново.', true);
      } else {
        // сеть или сервер: даём повторить тот же ответ
        els.hint.textContent = err.message;
        lock(false);
        state.busy = false;
      }
    });
  }

  // Победа или поражение: после короткой паузы (видно верный ответ) открывается страница результата
  function finishGame(res) {
    var record = getRecord();
    var isNew = res.score > state.startRecord && res.score > 0;
    var target = new URLSearchParams({
      result: res.result === 'won' ? 'won' : 'lost',
      score: String(res.score),
      record: String(record),
      isNew: isNew ? '1' : '0'
    });
    if (customCode) target.set('custom', customCode.toUpperCase());
    else target.set('category', category);

    state.gameId = null;
    state.busy = true;
    lock(true);
    setTimeout(function () { location.href = 'result.html?' + target.toString(); }, REVEAL_MS);
  }

  // ---------- Подготовка страницы ----------

  function prepare() {
    els.category.textContent = info.emoji + ' ' + info.name;
    els.question.textContent = '';
    els.question.appendChild(document.createTextNode(info.question + ' '));
    var accent = document.createElement('span');
    accent.className = 'grad';
    accent.textContent = info.accent;
    els.question.appendChild(accent);
    document.title = 'Выше или ниже — ' + info.name;
  }

  ['left', 'right'].forEach(function (side) {
    var el = cardEls[side];
    el.addEventListener('click', function () { choose(side); });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        choose(side);
      }
    });
  });

  els.again.addEventListener('click', startGame);

  if (customCode) {
    // Пользовательская игра: подписи берём из её описания, потом стартуем
    state.busy = true;
    lock(true);
    get('/custom-games/' + encodeURIComponent(customCode)).then(function (data) {
      var g = data.game;
      var words = g.question.split(/\s+/);
      var last = words.pop();
      info = {
        emoji: g.icon,
        name: g.title,
        tag: 'Карточка',
        metric: g.unit ? 'Значение, ' + g.unit : 'Значение',
        question: words.join(' '),
        accent: last
      };
      prepare();
      startGame();
    }).catch(function (err) {
      prepare();
      showResult('lose', 'Игра недоступна', err.message, false);
    });
  } else {
    prepare();
    startGame();
  }
})();
