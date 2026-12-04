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

function formatErrorMessage(err) {
  if (!err) return 'Ошибка';
  if (typeof err === 'string') return err;
  if (typeof err === 'object') {
    if (typeof err.message === 'string' && err.message) return err.message;
    if (typeof err.error === 'string' && err.error) return err.error;
    try {
      return JSON.stringify(err);
    } catch {
      return 'Ошибка';
    }
  }
  return String(err);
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
    authBox.textContent = '';
    authBox.appendChild(window.HOL.userBadge(user));
    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.id = 'logoutBtn';
    logoutBtn.className = 'btn btn--ghost btn--small';
    logoutBtn.textContent = 'Выйти';
    authBox.appendChild(logoutBtn);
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
        if (errorEl) errorEl.textContent = formatErrorMessage(data.error ?? data);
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