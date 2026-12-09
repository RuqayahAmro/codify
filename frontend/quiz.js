const token = localStorage.getItem('token') || '';
const headers = () => ({ 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) });
const lessonInput = document.getElementById('lesson_id');
const quizSelection = document.getElementById('quiz-selection');
const answerForm = document.getElementById('answers');
const message = document.getElementById('message');
const timer = document.getElementById('timer');
const result = document.getElementById('result');
let attemptId = null;
let quizId = null;
let quizQuestions = [];
let countdown = null;

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: headers(), credentials: 'include' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function showMessage(text, error = false) {
  message.textContent = text;
  message.className = error ? 'notice error' : 'notice';
}

async function loadQuizzes(lessonId) {
  try {
    const data = await request(`/api/lessons/${encodeURIComponent(lessonId)}/quizzes`);
    quizSelection.innerHTML = data.quizzes.length
      ? `<label>Choose a quiz<select id="quiz-choice">${data.quizzes.map(quiz => `<option value="${Number(quiz.id)}" ${quiz.available ? '' : 'disabled'}>${quiz.title} · ${quiz.attempts_used}/${quiz.max_attempts} attempts${quiz.available ? '' : ' · unavailable'}</option>`).join('')}</select></label><button id="start-quiz" class="button button-primary" type="button">Start quiz</button>`
      : '<p>No published quizzes available.</p>';
    document.getElementById('start-quiz')?.addEventListener('click', () => startQuiz(Number(document.getElementById('quiz-choice').value)));
  } catch (error) {
    showMessage(error.message, true);
  }
}

function renderQuestions(questions) {
  quizQuestions = questions;
  answerForm.innerHTML = questions.map((question, index) => `<fieldset class="panel">
    <legend><strong>${index + 1}. ${question.question_text}</strong> (${Number(question.points)} pts)</legend>
    ${question.options.map(option => `<label style="display:block;margin:8px 0"><input type="radio" name="question-${Number(question.id)}" value="${Number(option.id)}"> ${option.text}</label>`).join('')}
  </fieldset>`).join('');
}

async function startQuiz(id) {
  try {
    const data = await request(`/api/quizzes/${id}/start`, { method: 'POST', body: '{}' });
    quizId = id;
    attemptId = data.attempt_id;
    renderQuestions(data.questions);
    document.getElementById('submit-quiz').hidden = false;
    quizSelection.hidden = true;
    const deadline = new Date(data.started_at).getTime() + Number(data.duration_seconds) * 1000;
    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      timer.textContent = `Time remaining: ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
      if (remaining === 0) submitQuiz();
    };
    updateTimer();
    countdown = setInterval(updateTimer, 1000);
  } catch (error) {
    showMessage(error.message, true);
  }
}

function collectAnswers() {
  return quizQuestions.map(question => {
    const selected = answerForm.querySelector(`input[name="question-${Number(question.id)}"]:checked`);
    return { question_id: Number(question.id), selected_option_id: selected ? Number(selected.value) : null };
  });
}

async function submitQuiz() {
  if (!attemptId) return;
  const button = document.getElementById('submit-quiz');
  if (button.disabled) return;
  button.disabled = true;
  if (countdown) clearInterval(countdown);
  let submission = null;
  try {
    submission = await request(`/api/quiz-attempts/${attemptId}/submit`, {
      method: 'POST', body: JSON.stringify({ answers: collectAnswers() })
    });
  } catch (error) {
    if (error.status !== 410) {
      button.disabled = false;
      showMessage(error.message, true);
      return;
    }
    submission = { error: error.message };
  }
  try {
    const data = await request(`/api/quiz-attempts/${attemptId}/result`);
    timer.textContent = '';
    answerForm.innerHTML = '';
    button.hidden = true;
    const certificate = submission?.progress?.certificate;
    result.innerHTML = `<section class="panel"><h2>${Number(data.percentage)}% — ${data.passed ? 'Passed' : 'Not passed'}</h2>
      <p>Score: ${Number(data.score)} / ${Number(data.total_points)}</p>
      <ol>${data.answers.map(answer => `<li><p>${answer.question}</p><p>Your answer: ${answer.selected_answer || 'Not answered'}</p><p>Correct answer: ${answer.correct_answer}</p><strong>${answer.is_correct ? 'Correct' : 'Incorrect'}</strong></li>`).join('')}</ol>
      ${certificate ? `<p>Certificate issued. <a href="/api/certificates/verify/${encodeURIComponent(certificate.certificate_code)}">Verify certificate</a></p>` : ''}</section>`;
    const certificateError = submission?.progress?.certificate_error;
    showMessage(
      submission?.error || certificateError || 'Your attempt has been graded.',
      Boolean(submission?.error || certificateError)
    );
  } catch (error) {
    button.disabled = false;
    showMessage(error.message, true);
  }
}

document.getElementById('load-quizzes').addEventListener('submit', event => {
  event.preventDefault();
  loadQuizzes(lessonInput.value);
});
document.getElementById('submit-quiz').addEventListener('click', submitQuiz);

const initialLessonId = new URLSearchParams(location.search).get('lesson_id');
if (initialLessonId) {
  lessonInput.value = initialLessonId;
  loadQuizzes(initialLessonId);
}
