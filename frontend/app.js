const translations = {
  en: {
    eyebrow: 'Learn something new', headline: 'Build skills that move you forward.',
    subheadline: 'Explore practical courses, learn at your own pace, and earn certificates as you progress.',
    explore: 'Explore courses', catalogEyebrow: 'Find your next step', catalog: 'Popular courses',
    search: 'Search courses', searchButton: 'Search', footer: 'Learn. Practice. Grow.',
    login: 'Sign in', register: 'Create account', welcome: 'Welcome to Codify',
    account: 'Your learning account', email: 'Email', password: 'Password', name: 'Full name',
    roleInfo: 'New accounts are students. Instructors are invited by an administrator.',
    dashboardEyebrow: 'Your learning', dashboard: 'Dashboard', courses: 'My courses',
    certificates: 'Certificates', progress: 'Progress', students: 'Students',
    enroll: 'Enroll for free', openCourse: 'View course', startLearning: 'Start learning',
    lessons: 'Lessons', noCourses: 'No courses are available yet.', logout: 'Sign out',
    instructor: 'Instructor', createCourse: 'Create a course', courseTitle: 'Course title',
    description: 'Description', create: 'Create', addLesson: 'Add lesson',
    lessonTitle: 'Lesson title', publish: 'Publish', manage: 'Manage',
    noCertificates: 'Certificates you earn will appear here.', verify: 'Verify',
    lesson: 'Lesson', watch: 'Watch video', buildQuiz: 'Build quiz', quizzes: 'Quizzes',
    publishQuiz: 'Publish quiz',
    unavailable: 'Could not load content. Please try again.', enrolled: 'You are enrolled.',
    registerSuccess: 'Account created. You are now signed in.', loginSuccess: 'Signed in.',
    noStudents: 'No students enrolled yet.', total: 'students', completion: 'complete',
    download: 'Download PDF', status: 'Status', issued: 'Issued',
    profile: 'Profile settings', save: 'Save profile'
  },
  ar: {
    eyebrow: 'تعلّم شيئًا جديدًا', headline: 'طوّر مهاراتك واصنع مستقبلك.',
    subheadline: 'اكتشف الدورات العملية، وتعلّم بالسرعة المناسبة لك، واحصل على شهادات مع تقدّمك.',
    explore: 'استكشف الدورات', catalogEyebrow: 'خطوتك التالية', catalog: 'دورات مميزة',
    search: 'ابحث عن دورة', searchButton: 'بحث', footer: 'تعلّم. طبّق. تطوّر.',
    login: 'تسجيل الدخول', register: 'إنشاء حساب', welcome: 'مرحبًا بك في Codify',
    account: 'حسابك التعليمي', email: 'البريد الإلكتروني', password: 'كلمة المرور', name: 'الاسم الكامل',
    roleInfo: 'الحسابات الجديدة للطلاب. تتم إضافة المدرسين بواسطة المسؤول.',
    dashboardEyebrow: 'رحلتك التعليمية', dashboard: 'لوحة التحكم', courses: 'دوراتي',
    certificates: 'الشهادات', progress: 'التقدم', students: 'الطلاب',
    enroll: 'سجّل مجانًا', openCourse: 'عرض الدورة', startLearning: 'ابدأ التعلّم',
    lessons: 'الدروس', noCourses: 'لا توجد دورات متاحة حاليًا.', logout: 'تسجيل الخروج',
    instructor: 'المدرّس', createCourse: 'إنشاء دورة', courseTitle: 'عنوان الدورة',
    description: 'الوصف', create: 'إنشاء', addLesson: 'إضافة درس',
    lessonTitle: 'عنوان الدرس', publish: 'نشر', manage: 'إدارة',
    noCertificates: 'ستظهر شهاداتك هنا بعد إتمام الدورات.', verify: 'تحقق',
    lesson: 'الدرس', watch: 'مشاهدة الفيديو', buildQuiz: 'إنشاء اختبار', quizzes: 'الاختبارات',
    publishQuiz: 'نشر الاختبار',
    unavailable: 'تعذر تحميل المحتوى. حاول مرة أخرى.', enrolled: 'تم تسجيلك في الدورة.',
    registerSuccess: 'تم إنشاء الحساب وتسجيل الدخول.', loginSuccess: 'تم تسجيل الدخول.',
    noStudents: 'لا يوجد طلاب مسجلون بعد.', total: 'طالب', completion: 'مكتمل',
    download: 'تنزيل PDF', status: 'الحالة', issued: 'تاريخ الإصدار',
    profile: 'إعدادات الملف الشخصي', save: 'حفظ الملف الشخصي'
  }
};

const state = {
  lang: localStorage.getItem('codify-language') || 'en',
  token: localStorage.getItem('token') || '',
  user: null
};

const text = key => translations[state.lang][key] || translations.en[key] || key;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, { ...options, headers, credentials: 'include' });
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function applyLanguage() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(element => {
    element.textContent = text(element.dataset.i18n);
  });
  const languageButton = document.getElementById('language');
  if (languageButton) languageButton.textContent = state.lang === 'ar' ? 'English' : 'العربية';
  document.getElementById('year')?.replaceChildren(String(new Date().getFullYear()));
}

async function loadUser() {
  try {
    const data = await api('/api/auth/me');
    state.user = data.user;
    return state.user;
  } catch {
    state.token = '';
    localStorage.removeItem('token');
    return null;
  }
}

function renderNav() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  nav.innerHTML = state.user
    ? `<a href="/dashboard.html">${escapeHtml(state.user.name)}</a><a href="/profile.html">${escapeHtml(text('profile'))}</a><a href="/#catalog">${escapeHtml(text('catalog'))}</a><a href="#" id="logout">${escapeHtml(text('logout'))}</a>`
    : `<a href="/#catalog">${escapeHtml(text('catalog'))}</a><a href="/auth.html">${escapeHtml(text('login'))}</a>`;
  document.getElementById('logout')?.addEventListener('click', event => {
    event.preventDefault();
    api('/api/auth/logout', { method: 'POST' }).finally(() => {
      localStorage.removeItem('token');
      location.href = '/';
    });
  });
}

function courseCard(course) {
  const initial = escapeHtml(String(course.title || 'C').slice(0, 1).toUpperCase());
  return `<article class="course-card">
    <div class="course-art" aria-hidden="true">${initial}</div>
    <div class="course-body">
      <p class="eyebrow">${escapeHtml(course.instructor_name || text('instructor'))}</p>
      <h3>${escapeHtml(course.title)}</h3>
      <p>${escapeHtml(course.description || '')}</p>
      <div class="course-meta"><span>${Number(course.lesson_count || 0)} ${escapeHtml(text('lessons'))}</span><span>${Number(course.student_count || 0)} ${escapeHtml(text('students'))}</span></div>
      <a class="button button-primary" href="/course.html?id=${encodeURIComponent(course.id)}">${escapeHtml(text('openCourse'))}</a>
    </div>
  </article>`;
}

async function loadCatalog(search = '') {
  const grid = document.getElementById('course-grid');
  if (!grid) return;
  const message = document.getElementById('catalog-message');
  try {
    const data = await api(`/api/courses?search=${encodeURIComponent(search)}`);
    grid.innerHTML = data.courses.length ? data.courses.map(courseCard).join('') : '';
    if (message) message.textContent = data.courses.length ? '' : text('noCourses');
  } catch (error) {
    if (message) { message.textContent = error.message || text('unavailable'); message.className = 'notice error'; }
  }
}

function renderInstructorTools() {
  const section = document.getElementById('instructor-tools');
  if (!section || !state.user || !['instructor', 'admin'].includes(state.user.role)) return;
  section.hidden = false;
  section.innerHTML = `<div class="section-heading"><div><p class="eyebrow">${escapeHtml(text('instructor'))}</p><h2>${escapeHtml(text('createCourse'))}</h2></div></div>
    <form id="course-form" class="panel form-grid">
      <label>${escapeHtml(text('courseTitle'))}<input name="title" required minlength="3" maxlength="255"></label>
      <label>${escapeHtml(text('description'))}<textarea name="description"></textarea></label>
      <button class="button button-primary" type="submit">${escapeHtml(text('create'))}</button>
      <p class="notice" role="status"></p>
    </form>`;
  section.querySelector('#course-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = form.querySelector('.notice');
    const body = Object.fromEntries(new FormData(form));
    try {
      const result = await api('/api/courses', { method: 'POST', body: JSON.stringify(body) });
      status.textContent = `${text('create')}: ${result.title}`;
      status.className = 'notice success';
    } catch (error) {
      status.textContent = error.message;
      status.className = 'notice error';
    }
  });
}

async function renderStudentDashboard(container) {
  const [coursesData, progressData, certificatesData] = await Promise.all([
    api('/api/courses/mine'), api('/api/progress/mine'), api('/api/certificates/mine')
  ]);
  const progressById = new Map(progressData.courses.map(course => [Number(course.course_id), course]));
  container.innerHTML = `<div class="dashboard-grid">
    ${coursesData.courses.map(course => {
      const progress = progressById.get(Number(course.id)) || { percentage: 0 };
      return `<article class="panel"><h3>${escapeHtml(course.title)}</h3>
        <p>${escapeHtml(course.description || '')}</p>
        <div class="progress-track" aria-label="${Number(progress.percentage)}%"><span style="width:${Math.max(0, Math.min(100, Number(progress.percentage)))}%"></span></div>
        <p>${Number(progress.percentage)}% ${escapeHtml(text('completion'))}</p>
        <a class="button button-quiet" href="/course.html?id=${encodeURIComponent(course.id)}">${escapeHtml(text('startLearning'))}</a>
      </article>`;
    }).join('')}
  </div>
  <h2>${escapeHtml(text('certificates'))}</h2>
  <div class="dashboard-grid">${certificatesData.certificates.length
    ? certificatesData.certificates.map(certificate => `<article class="certificate-card"><h3>${escapeHtml(certificate.course_title)}</h3>
      <p>${escapeHtml(text('issued'))}: ${new Date(certificate.issued_at).toLocaleDateString(state.lang)}</p>
      <a class="button button-quiet" href="/api/certificates/${encodeURIComponent(certificate.id)}/download">${escapeHtml(text('download'))}</a>
      <a class="button button-quiet" target="_blank" rel="noopener" href="/api/certificates/verify/${encodeURIComponent(certificate.certificate_code)}">${escapeHtml(text('verify'))}</a></article>`).join('')
    : `<p class="notice">${escapeHtml(text('noCertificates'))}</p>`}
  </div>`;
}

async function renderInstructorDashboard(container) {
  const data = await api('/api/courses/instructor/mine');
  container.innerHTML = `<div class="dashboard-grid">${data.courses.map(course => `<article class="panel">
    <p class="eyebrow">${course.is_published ? escapeHtml(text('publish')) : escapeHtml(text('status'))}</p>
    <h3>${escapeHtml(course.title)}</h3><p>${Number(course.lesson_count)} ${escapeHtml(text('lessons'))} · ${Number(course.student_count)} ${escapeHtml(text('students'))}</p>
    <a class="button button-quiet" href="/course.html?id=${encodeURIComponent(course.id)}">${escapeHtml(text('manage'))}</a>
    <button class="button button-quiet publish-course" data-course="${escapeHtml(course.id)}">${escapeHtml(text('publish'))}</button>
  </article>`).join('')}</div>
  <section class="content-section"><h2>${escapeHtml(text('students'))}</h2><div id="student-list"></div></section>`;
  if (state.user.role === 'admin') {
    container.insertAdjacentHTML('afterbegin', `<section class="panel form-panel"><h2>Create instructor account</h2>
      <form id="instructor-form" class="form-grid">
        <label>${escapeHtml(text('name'))}<input name="name" required minlength="2"></label>
        <label>${escapeHtml(text('email'))}<input name="email" type="email" required></label>
        <label>${escapeHtml(text('password'))}<input name="password" type="password" minlength="10" required></label>
        <button class="button button-primary">${escapeHtml(text('create'))}</button>
        <p class="notice" role="status"></p>
      </form></section>`);
    container.querySelector('#instructor-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const notice = form.querySelector('.notice');
      try {
        const result = await api('/api/auth/instructors', {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(new FormData(form)))
        });
        notice.textContent = `Instructor account created for ${result.user.email}.`;
        notice.className = 'notice success';
        form.reset();
      } catch (error) {
        notice.textContent = error.message;
        notice.className = 'notice error';
      }
    });
  }
  container.querySelectorAll('.publish-course').forEach(button => button.addEventListener('click', async () => {
    try {
      await api(`/api/courses/${button.dataset.course}`, { method: 'PATCH', body: JSON.stringify({ is_published: true }) });
      location.reload();
    } catch (error) { alert(error.message); }
  }));
  const students = await Promise.all(data.courses.map(async course => {
    const result = await api(`/api/courses/${course.id}/students`);
    return result.students.map(student => ({ ...student, course_title: course.title }));
  }));
  const list = container.querySelector('#student-list');
  const allStudents = students.flat();
  list.innerHTML = allStudents.length ? `<div class="dashboard-grid">${allStudents.map(student => `<article class="panel"><h3>${escapeHtml(student.name)}</h3><p>${escapeHtml(student.email)}</p><p>${escapeHtml(student.course_title)} · ${Number(student.percentage || 0)}%</p></article>`).join('')}</div>` : `<p>${escapeHtml(text('noStudents'))}</p>`;
}

async function renderDashboard() {
  const container = document.getElementById('dashboard-content');
  if (!container) return;
  if (!state.user) {
    container.innerHTML = `<p><a class="button button-primary" href="/auth.html">${escapeHtml(text('login'))}</a></p>`;
    return;
  }
  try {
    if (state.user.role === 'student') await renderStudentDashboard(container);
    else await renderInstructorDashboard(container);
  } catch (error) {
    container.innerHTML = `<p class="notice error">${escapeHtml(error.message || text('unavailable'))}</p>`;
  }
}

async function renderCourse() {
  const container = document.getElementById('course-detail');
  if (!container) return;
  const courseId = new URLSearchParams(location.search).get('id');
  if (!courseId) { container.innerHTML = `<p class="notice error">${escapeHtml(text('unavailable'))}</p>`; return; }
  try {
    const data = await api(`/api/courses/${encodeURIComponent(courseId)}`);
    const mine = state.user?.role === 'student' ? await api('/api/courses/mine') : { courses: [] };
    const isEnrolled = mine.courses.some(course => Number(course.id) === Number(courseId));
    const owned = Boolean(data.course.can_manage);
    const quizzesByLesson = owned ? await Promise.all(data.lessons.map(lesson =>
      api(`/api/quizzes/lesson/${encodeURIComponent(lesson.id)}`).then(result => result.quizzes)
    )) : [];
    container.innerHTML = `<p class="eyebrow">${escapeHtml(data.course.instructor_name)}</p><h1>${escapeHtml(data.course.title)}</h1>
      <p>${escapeHtml(data.course.description || '')}</p>
      ${state.user?.role === 'student' && !isEnrolled ? `<button class="button button-primary" id="enroll">${escapeHtml(text('enroll'))}</button>` : ''}
      ${!state.user ? `<a class="button button-primary" href="/auth.html">${escapeHtml(text('login'))}</a>` : ''}
      ${owned ? `<div class="panel"><h2>${escapeHtml(text('addLesson'))}</h2><form id="lesson-form" class="form-grid"><label>${escapeHtml(text('lessonTitle'))}<input name="title" required></label><label>${escapeHtml(text('description'))}<textarea name="description"></textarea></label><button class="button button-primary">${escapeHtml(text('addLesson'))}</button><p class="notice"></p></form></div>` : ''}
      <h2>${escapeHtml(text('lessons'))}</h2><ul class="lesson-list">${data.lessons.map((lesson,index) => {
        const lessonQuizzes = quizzesByLesson[index] || [];
        return `<li class="lesson-card"><div><strong>${index+1}. ${escapeHtml(lesson.title)}</strong><p>${escapeHtml(lesson.description || '')}</p>
        ${owned ? lessonQuizzes.map(quiz => `<p>${escapeHtml(quiz.title)} ${quiz.is_published ? '' : `(draft) <button class="button button-quiet publish-quiz" type="button" data-quiz="${escapeHtml(quiz.id)}">${escapeHtml(text('publishQuiz'))}</button>`} <button class="button button-quiet quiz-results" type="button" data-quiz="${escapeHtml(quiz.id)}">View results</button><span id="results-${escapeHtml(quiz.id)}"></span><span id="publish-status-${escapeHtml(quiz.id)}" role="status"></span></p>`).join('') : ''}
        </div>
        ${isEnrolled || owned ? `<div><a class="button button-quiet" href="/player.html?lesson_id=${encodeURIComponent(lesson.id)}">${escapeHtml(text('watch'))}</a>
          ${owned ? `<a class="button button-quiet" href="/upload.html?lesson_id=${encodeURIComponent(lesson.id)}">Upload</a><a class="button button-quiet" href="/quiz-builder.html?lesson_id=${encodeURIComponent(lesson.id)}">${escapeHtml(text('buildQuiz'))}</a>` : ''}
          ${Number(lesson.quiz_count) ? `<a class="button button-quiet" href="/quiz.html?lesson_id=${encodeURIComponent(lesson.id)}">${escapeHtml(text('quizzes'))}</a>` : ''}
        </div>` : `<span>${escapeHtml(text('enroll'))}</span>`}</li>`;
      }).join('')}</ul>`;

    document.getElementById('enroll')?.addEventListener('click', async event => {
      try {
        await api(`/api/courses/${encodeURIComponent(courseId)}/enroll`, { method: 'POST' });
        event.currentTarget.textContent = text('enrolled');
        event.currentTarget.disabled = true;
        setTimeout(() => location.reload(), 700);
      } catch (error) { alert(error.message); }
    });
    document.getElementById('lesson-form')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const notice = form.querySelector('.notice');
      try {
        await api(`/api/courses/${encodeURIComponent(courseId)}/lessons`, { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) });
        location.reload();
      } catch (error) { notice.textContent = error.message; notice.className = 'notice error'; }
    });
    container.querySelectorAll('.quiz-results').forEach(button => button.addEventListener('click', async () => {
      const target = container.querySelector(`#results-${CSS.escape(button.dataset.quiz)}`);
      button.disabled = true;
      try {
        const report = await api(`/api/quizzes/${encodeURIComponent(button.dataset.quiz)}/results`);
        target.innerHTML = `<br>${Number(report.summary.submitted_attempts)} submitted · ${Number(report.summary.passed_attempts)} passed · average ${report.summary.average_percentage ?? 0}%<br>
          ${report.attempts.map(attempt => `Student ${escapeHtml(attempt.student_id)}: ${attempt.status === 'submitted' ? `${Number(attempt.percentage)}% (${attempt.passed ? 'passed' : 'not passed'})` : escapeHtml(attempt.status)}`).join('<br>')}`;
      } catch (error) {
        target.textContent = error.message;
      } finally { button.disabled = false; }
    }));
    container.querySelectorAll('.publish-quiz').forEach(button => button.addEventListener('click', async () => {
      const target = container.querySelector(`#publish-status-${CSS.escape(button.dataset.quiz)}`);
      button.disabled = true;
      try {
        await api(`/api/quizzes/${encodeURIComponent(button.dataset.quiz)}/publish`, { method: 'PATCH' });
        location.reload();
      } catch (error) {
        target.textContent = error.message;
        target.className = 'notice error';
        button.disabled = false;
      }
    }));
  } catch (error) {
    container.innerHTML = `<p class="notice error">${escapeHtml(error.message || text('unavailable'))}</p>`;
  }
}

function setupAuth() {
  const login = document.getElementById('login-form');
  const register = document.getElementById('register-form');
  if (!login || !register) return;
  document.getElementById('show-login').addEventListener('click', () => { login.hidden = false; register.hidden = true; });
  document.getElementById('show-register').addEventListener('click', () => { register.hidden = false; login.hidden = true; });
  const showError = message => {
    const element = document.getElementById('form-message');
    element.textContent = message;
    element.className = 'notice error';
  };
  login.addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(login))) });
      state.user = data.user;
      location.href = '/dashboard.html';
    } catch (error) { showError(error.message); }
  });
  register.addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const data = await api('/api/auth/register', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(register))) });
      state.user = data.user;
      location.href = '/dashboard.html';
    } catch (error) { showError(error.message); }
  });
}

async function init() {
  applyLanguage();
  document.getElementById('language')?.addEventListener('click', () => {
    state.lang = state.lang === 'en' ? 'ar' : 'en';
    localStorage.setItem('codify-language', state.lang);
    location.reload();
  });
  await loadUser();
  renderNav();
  setupAuth();

  const searchForm = document.getElementById('search-form');
  searchForm?.addEventListener('submit', event => {
    event.preventDefault();
    loadCatalog(document.getElementById('search').value);
  });

  await Promise.all([loadCatalog(), renderDashboard(), renderCourse()]);
  renderInstructorTools();
}

init();
