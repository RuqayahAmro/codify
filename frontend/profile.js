const form = document.getElementById('profile-form');
const notice = form.querySelector('.notice');

async function loadProfile() {
  const response = await fetch('/api/auth/me', { credentials: 'include' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Please sign in to manage your profile.');
  form.elements.name.value = data.user.name;
  document.getElementById('email').value = data.user.email;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  try {
    const response = await fetch('/api/auth/me', {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(values)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Unable to save profile');
    notice.textContent = 'Profile updated.';
    notice.className = 'notice success';
    form.elements.current_password.value = '';
    form.elements.new_password.value = '';
  } catch (error) {
    notice.textContent = error.message;
    notice.className = 'notice error';
  }
});

loadProfile().catch(error => {
  notice.textContent = error.message;
  notice.className = 'notice error';
});
