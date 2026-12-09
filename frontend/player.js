const video = document.getElementById('video');
const lessonInput = document.getElementById('lesson');
const quality = document.getElementById('quality');
const speed = document.getElementById('speed');
const message = document.getElementById('player-message');
const token = localStorage.getItem('token') || '';
let hls = null;
let progressTimer = null;

const initialLesson = new URLSearchParams(location.search).get('lesson_id');
if (initialLesson) lessonInput.value = initialLesson;

async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.authorization = ['Bearer', token].join(' ');
  const response = await fetch(url, { ...options, headers, credentials: 'include' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function showMessage(text, isError = false) {
  message.textContent = text;
  message.className = isError ? 'notice error' : 'notice';
}

async function saveProgress(complete = false, keepalive = false) {
  if (!lessonInput.value || !Number.isFinite(video.currentTime)) return;
  const duration = Number.isFinite(video.duration) ? Math.floor(video.duration) : null;
  if (complete && !duration) return;
  const body = JSON.stringify({
    position_seconds: Math.floor(video.currentTime),
    duration_seconds: duration
  });
  try {
    const data = await request(`/api/videos/${encodeURIComponent(lessonInput.value)}/${complete ? 'complete' : 'progress'}`, {
      method: complete ? 'POST' : 'PUT',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive
    });
    if (complete) showMessage('Lesson marked complete. Course progress has been updated.');
    return data;
  } catch (error) {
    if (!keepalive) showMessage(error.message, true);
  }
}

async function loadLesson() {
  const lessonId = lessonInput.value;
  if (!lessonId) return;
  showMessage('Checking access and loading video…');
  try {
    const playback = await request(`/api/videos/${encodeURIComponent(lessonId)}/playback`);
    if (hls) hls.destroy();
    hls = null;
    if (window.Hls && Hls.isSupported()) {
      hls = new Hls({ xhrSetup: xhr => { xhr.withCredentials = true; } });
      hls.loadSource(playback.playback_url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        quality.innerHTML = '<option value="-1">Auto</option>' +
          hls.levels.map((level, index) => `<option value="${index}">${Number(level.height)}p</option>`).join('');
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) showMessage('Video playback failed. Refresh the page or contact support.', true);
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = playback.playback_url;
    } else {
      throw new Error('This browser does not support HLS playback.');
    }

    const progress = await request(`/api/videos/${encodeURIComponent(lessonId)}/progress`);
    if (progress.position_seconds > 0) {
      video.addEventListener('loadedmetadata', () => {
        const target = Math.min(Number(progress.position_seconds), Number(video.duration) || Number(progress.position_seconds));
        if (target > 0) video.currentTime = target;
      }, { once: true });
    }
    showMessage(progress.completed ? 'This lesson is already marked complete.' : 'Video ready.');
  } catch (error) {
    showMessage(error.message, true);
  }
}

document.getElementById('load-form').addEventListener('submit', event => {
  event.preventDefault();
  loadLesson();
});
quality.addEventListener('change', () => { if (hls) hls.currentLevel = Number(quality.value); });
speed.addEventListener('change', () => { video.playbackRate = Number(speed.value); });
video.addEventListener('pause', () => { saveProgress(false); });
video.addEventListener('ended', () => { saveProgress(true); });
video.addEventListener('play', () => {
  if (progressTimer) clearInterval(progressTimer);
  progressTimer = setInterval(() => { if (!video.paused) saveProgress(false); }, 15000);
});
video.addEventListener('pause', () => {
  if (progressTimer) clearInterval(progressTimer);
});
window.addEventListener('pagehide', () => { saveProgress(false, true); });
if (initialLesson) loadLesson();
