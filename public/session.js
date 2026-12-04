// Общая шапка: ник игрока с аватаркой и значком человечка, который ведёт в личный кабинет.
//   <body data-require-auth>       гостя отправляет на форму входа
//   <body data-header="compact">   страницы игры: только значок игрока, без кнопки «Выйти», гостю ничего не показываем
//   <body data-header="manual">    шапку рисует auth.js (главная), здесь только общие функции
// Аватар и цвет выбираются в личном кабинете и хранятся в браузере отдельно для каждого аккаунта.
(function () {
  'use strict';

  var DEFAULT_STYLE = { avatar: '⚡', accent: '#7c5cff' };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var mode = document.body.getAttribute('data-header') || 'full';
  var requireAuth = document.body.hasAttribute('data-require-auth');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function styleKey(user) {
    return 'higherLowerProfileV2:' + user.id;
  }

  function getStyle(user) {
    try {
      var raw = JSON.parse(localStorage.getItem(styleKey(user)) || '{}');
      return { avatar: raw.avatar || DEFAULT_STYLE.avatar, accent: raw.accent || DEFAULT_STYLE.accent };
    } catch (e) {
      return { avatar: DEFAULT_STYLE.avatar, accent: DEFAULT_STYLE.accent };
    }
  }

  function saveStyle(user, style) {
    try { localStorage.setItem(styleKey(user), JSON.stringify(style)); } catch (e) { /* хранилище недоступно */ }
  }

  // Значок «человечка»: контур головы и плеч
  function personIcon() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'user__icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var head = document.createElementNS(SVG_NS, 'circle');
    head.setAttribute('cx', '12');
    head.setAttribute('cy', '8');
    head.setAttribute('r', '4');
    var body = document.createElementNS(SVG_NS, 'path');
    body.setAttribute('d', 'M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8');
    svg.appendChild(head);
    svg.appendChild(body);
    return svg;
  }

  // Ссылка на личный кабинет: аватар, ник и человечек
  function userBadge(user) {
    var style = getStyle(user);
    var link = el('a', 'user user--profile');
    link.href = 'profile.html';
    link.title = 'Личный кабинет: ' + user.name;
    link.setAttribute('aria-label', 'Личный кабинет игрока ' + user.name);

    var avatar = el('span', 'user__avatar', style.avatar);
    avatar.style.setProperty('--clr', style.accent);
    link.appendChild(avatar);
    link.appendChild(el('span', 'user__name', user.name));
    link.appendChild(personIcon());
    return link;
  }

  function renderHeader(user) {
    var box = document.querySelector('.auth-box');
    if (!box) return;
    box.textContent = '';

    if (!user) {
      if (mode === 'compact') return;
      var login = el('a', 'btn btn--main btn--small', 'Войти');
      login.href = 'index.html#login';
      box.appendChild(login);
      return;
    }

    box.appendChild(userBadge(user));
    if (mode === 'compact') return;

    var out = el('button', 'btn btn--ghost btn--small', 'Выйти');
    out.type = 'button';
    out.addEventListener('click', function () {
      fetch('/api/logout', { method: 'POST' }).then(function () {
        location.href = 'index.html';
      }, function () {
        location.href = 'index.html';
      });
    });
    box.appendChild(out);
  }

  window.HOL = window.HOL || {};
  window.HOL.getStyle = getStyle;
  window.HOL.saveStyle = saveStyle;
  window.HOL.userBadge = userBadge;
  window.HOL.renderHeader = renderHeader;

  if (mode === 'manual') return;

  window.HOL.ready = fetch('/api/me')
    .then(function (res) { return res.json(); })
    .then(function (data) { return data.user || null; })
    .catch(function () { return null; })
    .then(function (user) {
      if (!user && requireAuth) {
        location.replace('index.html#login');
        return null;
      }
      renderHeader(user);
      return user;
    });
})();
