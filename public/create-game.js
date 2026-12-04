// Форма создания пользовательской игры: собирает поля, отправляет на /api/custom-games
// и возвращает автора в личный кабинет, где игра появляется в списке «Мои игры».
(function () {
  'use strict';

  var MAX_CARDS = 30;
  var form = document.getElementById('createForm');
  var errorEl = document.getElementById('createError');
  var addBtn = document.getElementById('addCardBtn');
  var submitBtn = document.getElementById('createSubmit');

  var MIN_CARDS = 2;

  function rows() {
    return form.querySelectorAll('.card-row');
  }

  // Кнопка «удалить» в конце строки карточки
  function deleteButton() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card-row__del';
    btn.textContent = '✕';
    btn.title = 'Удалить карточку';
    btn.setAttribute('aria-label', 'Удалить карточку');
    return btn;
  }

  // Номера по порядку, кнопки удаления выключены, когда осталось минимум карточек
  function refreshRows() {
    var list = rows();
    list.forEach(function (row, i) {
      row.querySelector('.card-row__num').textContent = String(i + 1);
      var del = row.querySelector('.card-row__del');
      if (!del) {
        del = deleteButton();
        row.appendChild(del);
      }
      del.disabled = list.length <= MIN_CARDS;
    });
    addBtn.disabled = list.length >= MAX_CARDS;
  }

  function showError(text) {
    errorEl.textContent = text || '';
    if (text) errorEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function input(type, name, placeholder, extra) {
    var el = document.createElement('input');
    el.className = 'input';
    el.type = type;
    el.name = name;
    el.placeholder = placeholder;
    if (extra) Object.keys(extra).forEach(function (k) { el.setAttribute(k, extra[k]); });
    return el;
  }

  addBtn.addEventListener('click', function () {
    if (rows().length >= MAX_CARDS) {
      showError('Не больше ' + MAX_CARDS + ' карточек');
      return;
    }
    showError('');
    var row = document.createElement('div');
    row.className = 'card-row';
    var num = document.createElement('span');
    num.className = 'card-row__num';
    num.textContent = String(rows().length + 1);
    var name = input('text', 'item_name[]', 'Название', { maxlength: '80' });
    row.appendChild(num);
    row.appendChild(name);
    row.appendChild(input('number', 'item_value[]', '0', { step: 'any' }));
    row.appendChild(input('url', 'item_image[]', 'https://...', { maxlength: '500' }));
    addBtn.parentNode.insertBefore(row, addBtn);
    refreshRows();
    name.focus();
  });

  // Удаление карточки (делегирование: работает и для добавленных строк)
  form.addEventListener('click', function (e) {
    var del = e.target.closest ? e.target.closest('.card-row__del') : null;
    if (!del || del.disabled) return;
    if (rows().length <= MIN_CARDS) return;
    showError('');
    del.closest('.card-row').remove();
    refreshRows();
  });

  refreshRows();

  function checked(name) {
    var el = form.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : undefined;
  }

  function collect() {
    var items = [];
    rows().forEach(function (row) {
      items.push({
        name: row.querySelector('[name="item_name[]"]').value,
        value: row.querySelector('[name="item_value[]"]').value,
        image: row.querySelector('[name="item_image[]"]').value
      });
    });
    return {
      title: form.elements.title.value,
      description: form.elements.description.value,
      question: form.elements.question.value,
      unit: form.elements.unit.value,
      icon: checked('icon'),
      color: checked('color'),
      access: checked('access'),
      showValues: form.elements.show_values.checked,
      items: items
    };
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    showError('');
    submitBtn.disabled = true;

    fetch('/api/custom-games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(collect())
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (res.status === 401) {
          location.href = 'index.html#login';
          return;
        }
        if (!res.ok) {
          showError(data && data.error && data.error.message ? data.error.message : 'Не удалось создать игру');
          submitBtn.disabled = false;
          return;
        }
        location.href = 'profile.html#my-games';
      });
    }, function () {
      showError('Нет связи с сервером. Проверь подключение и попробуй снова.');
      submitBtn.disabled = false;
    });
  });
})();
