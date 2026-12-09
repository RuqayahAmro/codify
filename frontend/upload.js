const form = document.getElementById('upload-form');
const output = document.getElementById('out');
const lessonInput = document.getElementById('lesson');
const fileInput = document.getElementById('file');
const token = localStorage.getItem('token') || '';

const lessonId = new URLSearchParams(location.search).get('lesson_id');
if (lessonId) lessonInput.value = lessonId;

async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(url, { ...options, headers, credentials: 'include' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const file = fileInput.files[0];
  if (!file || file.type !== 'video/mp4' && !file.name.toLowerCase().endsWith('.mp4')) {
    output.textContent = 'Choose an MP4 video.';
    output.className = 'notice error';
    return;
  }
  const button = form.querySelector('button');
  button.disabled = true;
  output.textContent = 'Requesting secure upload…';
  try {
    const upload = await request('/api/videos/upload-url', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lesson_id: Number(lessonInput.value), filename: file.name, content_type: 'video/mp4' })
    });
    const put = await fetch(upload.upload_url, {
      method: 'PUT',
      headers: { 'content-type': 'video/mp4' },
      body: file
    });
    if (!put.ok) throw new Error(`S3 upload failed (${put.status})`);
    const completed = await request('/api/videos/upload-complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lesson_id: Number(lessonInput.value), object_key: upload.object_key })
    });
    output.textContent = `Upload accepted. Processing status: ${completed.status}.`;
    output.className = 'notice success';
  } catch (error) {
    output.textContent = error.message;
    output.className = 'notice error';
  } finally {
    button.disabled = false;
  }
});
