const token = localStorage.getItem('token') || '';
const headers = () => ({ 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) });
let quizId;
let questionNumber = 0;

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: headers(), credentials: 'include' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function optionInputs() {
  const container = document.getElementById('options');
  const trueFalse = document.getElementById('question-type').value === 'true_false';
  const options = trueFalse ? ['True', 'False'] : ['', '', '', ''];
  container.innerHTML = `<fieldset class="form-grid"><legend>Answer options (choose the correct one)</legend>${options.map((value, index) => `
    <label>Option ${index + 1}
      <span style="display:flex;gap:8px;align-items:center">
        <input data-option-text value="${value}" ${trueFalse ? 'readonly' : ''} required>
        <input type="radio" name="correct-option" value="${index}" ${index === 0 ? 'checked' : ''} aria-label="Mark option ${index + 1} correct">
      </span>
    </label>`).join('')}</fieldset>`;
}

const queryLesson = new URLSearchParams(location.search).get('lesson_id');
if (queryLesson) document.getElementById('lesson_id').value = queryLesson;
optionInputs();
document.getElementById('question-type').addEventListener('change', optionInputs);

document.getElementById('quiz-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const notice = form.querySelector('.notice');
  const values = Object.fromEntries(new FormData(form));
  try {
    const data = await request('/api/quizzes', {
      method: 'POST',
      body: JSON.stringify({
        ...values,
        lesson_id: Number(values.lesson_id),
        duration_minutes: Number(values.duration_minutes),
        max_attempts: Number(values.max_attempts),
        passing_score: Number(values.passing_score)
      })
    });
    quizId = data.quiz_id;
    document.getElementById('active-quiz').textContent = values.title;
    document.getElementById('question-builder').hidden = false;
    notice.textContent = `Quiz ${quizId} created. Add at least one question before publishing.`;
    notice.className = 'notice success';
  } catch (error) {
    notice.textContent = error.message;
    notice.className = 'notice error';
  }
});

document.getElementById('question-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const notice = form.querySelector('.notice');
  const values = Object.fromEntries(new FormData(form));
  const correctIndex = Number(new FormData(form).get('correct-option'));
  const options = [...form.querySelectorAll('[data-option-text]')].map((input, index) => ({
    option_text: input.value.trim(),
    is_correct: index === correctIndex
  }));
  try {
    const data = await request(`/api/quizzes/${quizId}/questions`, {
      method: 'POST',
      body: JSON.stringify({
        question_text: values.question_text,
        question_type: values.question_type,
        points: Number(values.points),
        options
      })
    });
    questionNumber += 1;
    const list = document.getElementById('question-list');
    const item = document.createElement('li');
    item.textContent = `${questionNumber}. ${values.question_text}`;
    list.append(item);
    form.reset();
    optionInputs();
    notice.textContent = `Question ${data.question_id} added.`;
    notice.className = 'notice success';
  } catch (error) {
    notice.textContent = error.message;
    notice.className = 'notice error';
  }
});

document.getElementById('publish').addEventListener('click', async () => {
  const notice = document.getElementById('publish-message');
  try {
    await request(`/api/quizzes/${quizId}/publish`, { method: 'PATCH' });
    notice.textContent = 'Quiz published. Students can now take it.';
    notice.className = 'notice success';
  } catch (error) {
    notice.textContent = error.message;
    notice.className = 'notice error';
  }
});
