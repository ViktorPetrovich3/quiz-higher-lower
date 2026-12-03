(function () {
  'use strict';

  var CATEGORIES = ['films', 'stars', 'country', 'games', 'music'];
  var MEDALS = ['🥇', '🥈', '🥉'];

  function getLocalRecord(slug) {
    try {
      return Number(localStorage.getItem('hol_record_' + slug)) || 0;
    } catch (e) {
      return 0;
    }
  }

  function setLocalRecord(slug, value) {
    try {
      localStorage.setItem('hol_record_' + slug, String(value));
    } catch (e) {
      /* хранилище недоступно */
    }
  }

  function renderLocalRecords() {
    document.querySelectorAll('a.cat[href*="category="]').forEach(function (card) {
      var slug = new URL(card.getAttribute('href'), location.href).searchParams.get('category');
      var out = card.querySelector('.cat__rec b');
      if (!slug || !out) return;
      out.textContent = getLocalRecord(slug).toLocaleString('ru-RU');
    });
  }

  function renderBoard(slug, leaders) {
    var tbody = document.querySelector('.board--' + slug + ' tbody');
    if (!tbody) return;

    tbody.textContent = '';

    if (!Array.isArray(leaders) || leaders.length === 0) {
      var emptyRow = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 3;
      td.textContent = 'Пока нет рекордов — сыграй первым!';
      td.style.textAlign = 'center';
      td.style.color = 'var(--muted)';
      emptyRow.appendChild(td);
      tbody.appendChild(emptyRow);
      return;
    }

    leaders.forEach(function (item, idx) {
      var tr = document.createElement('tr');

      var tdRank = document.createElement('td');
      tdRank.textContent = MEDALS[idx] || String(item.rank || idx + 1);

      var tdPlayer = document.createElement('td');
      tdPlayer.textContent = item.player;

      var tdScore = document.createElement('td');
      tdScore.textContent = Number(item.score || 0).toLocaleString('ru-RU');

      tr.appendChild(tdRank);
      tr.appendChild(tdPlayer);
      tr.appendChild(tdScore);
      tbody.appendChild(tr);
    });
  }

  function loadLeaderboards() {
    CATEGORIES.forEach(function (slug) {
      fetch('/api/leaderboard?category=' + encodeURIComponent(slug))
        .then(function (res) {
          return res.ok ? res.json() : null;
        })
        .then(function (data) {
          if (data && Array.isArray(data.leaders)) {
            renderBoard(slug, data.leaders);
          }
        })
        .catch(function () {
          /* при ошибке оставляем текущие строки */
        });
    });
  }

  renderLocalRecords();
  loadLeaderboards();

  fetch('/api/records')
    .then(function (res) {
      return res.ok ? res.json() : { records: {} };
    })
    .then(function (data) {
      var dbRecords = data && data.records ? data.records : {};
      document.querySelectorAll('a.cat[href*="category="]').forEach(function (card) {
        var slug = new URL(card.getAttribute('href'), location.href).searchParams.get('category');
        var out = card.querySelector('.cat__rec b');
        if (!slug || !out || typeof dbRecords[slug] !== 'number') return;

        var localVal = getLocalRecord(slug);
        var best = Math.max(localVal, dbRecords[slug]);
        if (best > localVal) {
          setLocalRecord(slug, best);
        }
        out.textContent = best.toLocaleString('ru-RU');
      });
    })
    .catch(function () {
      /* оставляем локальные значения */
    });
})();