const authBox = document.querySelector('.auth-box');
const loginForm = document.querySelector('#login form');
const registerForm = document.querySelector('#register form');
const resetPasswordForm = document.querySelector('#reset-password form');
const changeLoginForm = document.querySelector('#changeLoginForm');
const changePasswordForm = document.querySelector('#changePasswordForm');

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderAuthBox(user) {
  const ctaSection = document.querySelector('.cta-guest');
  if (ctaSection) {
    ctaSection.style.display = user ? 'none' : '';
  }

  document.querySelectorAll('.guest-only').forEach((el) => {
    el.style.display = user ? 'none' : '';
  });

  if (!authBox) return;

  if (user) {
    authBox.innerHTML = `
      <a href="#profile" class="auth-user">${escapeHtml(user.name)}</a>
      <button type="button" class="btn btn--ghost btn--small" id="logoutBtn">Выйти</button>
    `;
    document.getElementById('logoutBtn')?.addEventListener('click', async () => {
      await fetch('/api/logout', { method: 'POST' });
      renderAuthBox(null);
      if (window.location.hash === '#profile') {
        window.location.hash = '#top';
      }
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
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.style.color = '';
    }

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

      onSuccess(data);
      form.reset();
      if (window.location.hash === '#login' || window.location.hash === '#register') {
        window.location.hash = '#top';
      }
    } catch {
      if (errorEl) errorEl.textContent = 'Нет связи с сервером';
    }
  });
}

attachFormHandler(loginForm, '/api/login', (data) => renderAuthBox(data.user));
attachFormHandler(registerForm, '/api/register', (data) => renderAuthBox(data.user));

attachFormHandler(resetPasswordForm, '/api/reset-password', () => {
  const errorEl = resetPasswordForm.querySelector('.form-error');
  if (errorEl) {
    errorEl.style.color = '#34d399';
    errorEl.textContent = 'Пароль обновлён. Теперь можно войти.';
  }
});

attachFormHandler(changeLoginForm, '/api/profile/login', (data) => {
  if (data.user) renderAuthBox(data.user);
  const errorEl = changeLoginForm.querySelector('.form-error');
  if (errorEl) {
    errorEl.style.color = '#34d399';
    errorEl.textContent = 'Логин обновлён.';
  }
});

attachFormHandler(changePasswordForm, '/api/profile/password', () => {
  const errorEl = changePasswordForm.querySelector('.form-error');
  if (errorEl) {
    errorEl.style.color = '#34d399';
    errorEl.textContent = 'Пароль изменён.';
  }
});

loadCurrentUser();