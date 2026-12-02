const authBox = document.querySelector('.auth-box');
const loginForm = document.querySelector('#login form');
const registerForm = document.querySelector('#register form');

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderAuthBox(user) {
  if (!authBox) return;

  if (user) {
    authBox.innerHTML = `
      <span class="auth-user">${escapeHtml(user.name)}</span>
      <button type="button" class="btn btn--ghost btn--small" id="logoutBtn">Выйти</button>
    `;
    document.getElementById('logoutBtn')?.addEventListener('click', async () => {
      await fetch('/api/logout', { method: 'POST' });
      renderAuthBox(null);
    });
  } else {
    authBox.innerHTML = `<a href="#login" class="btn btn--main btn--small">Войти</a>`;
  }
}

async function loadCurrentUser() {
  try {
    const res = await fetch('/api/me');
    const data = await res.json();
    renderAuthBox(data.user);
  } catch {
    renderAuthBox(null);
  }
}

function attachFormHandler(form, url, onSuccess) {
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = form.querySelector('.form-error');
    if (errorEl) errorEl.textContent = '';

    const body = new URLSearchParams(new FormData(form)).toString();

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
      });

      const data = await res.json();
      if (!res.ok) {
        if (errorEl) errorEl.textContent = data.error || 'Ошибка';
        return;
      }

      onSuccess(data.user);
      form.reset();
      if (window.location.hash === '#login' || window.location.hash === '#register') {
        window.location.hash = '#top';
      }
    } catch {
      if (errorEl) errorEl.textContent = 'Нет связи с сервером';
    }
  });
}

attachFormHandler(loginForm, '/api/login', (user) => renderAuthBox(user));
attachFormHandler(registerForm, '/api/register', (user) => renderAuthBox(user));

loadCurrentUser();