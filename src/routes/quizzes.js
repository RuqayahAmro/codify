const express = require('express');
const db = require('../lib/db');
const { authenticate, requireRole } = require('../lib/auth');

const router = express.Router();

async function ownsLesson(userId, lessonId, role) {
  if (role === 'admin') return true;
  const [rows] = await db.execute(
    `SELECT l.id FROM lessons l JOIN courses c ON c.id=l.course_id
     WHERE l.id=:lessonId AND c.instructor_id=:userId LIMIT 1`,
    { lessonId, userId }
  );
  return rows.length > 0;
}

async function ownsQuiz(userId, quizId, role) {
  if (role === 'admin') return true;
  const [rows] = await db.execute(
    `SELECT q.id FROM quizzes q JOIN lessons l ON l.id=q.lesson_id
     JOIN courses c ON c.id=l.course_id
     WHERE q.id=:quizId AND c.instructor_id=:userId LIMIT 1`,
    { quizId, userId }
  );
  return rows.length > 0;
}

router.get('/lesson/:lesson_id', authenticate, async (req, res, next) => {
  try {
    const lessonId = req.params.lesson_id;
    const userId = req.user.id || req.user.sub;
    if (req.user.role === 'student') {
      const [enrollment] = await db.execute(
        `SELECT 1 FROM enrollments e JOIN lessons l ON l.course_id=e.course_id
         WHERE l.id=:lessonId AND e.student_id=:userId AND e.status='active' LIMIT 1`,
        { lessonId, userId }
      );
      if (!enrollment.length) return res.status(403).json({ error: 'Student is not enrolled' });
    } else if (req.user.role === 'instructor' && !await ownsLesson(userId, lessonId)) {
      return res.status(403).json({ error: 'You do not own this lesson' });
    } else if (!['instructor', 'admin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const [quizzes] = await db.execute(
      `SELECT q.id,q.title,q.is_published,q.duration_minutes,q.max_attempts,
              COUNT(a.id) attempts_used
       FROM quizzes q LEFT JOIN quiz_attempts a
         ON a.quiz_id=q.id AND a.student_id=:userId
       WHERE q.lesson_id=:lessonId AND (:canManage=true OR q.is_published=true)
       GROUP BY q.id,q.title,q.is_published,q.duration_minutes,q.max_attempts
       ORDER BY q.created_at`,
      { lessonId, userId, canManage: req.user.role !== 'student' }
    );
    res.json({ quizzes });
  } catch (error) { next(error); }
});

router.post('/', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const { lesson_id, title, description, duration_minutes, max_attempts = 1, passing_score = 50 } = req.body;
    if (!lesson_id || !title || !duration_minutes || duration_minutes < 1) {
      return res.status(400).json({ error: 'lesson_id, title and positive duration_minutes are required' });
    }
    if (max_attempts < 1 || passing_score < 0 || passing_score > 100) {
      return res.status(400).json({ error: 'Invalid attempt limit or passing score' });
    }
    if (!await ownsLesson(req.user.id || req.user.sub, lesson_id, req.user.role)) return res.status(403).json({ error: 'You do not own this lesson' });

    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO quizzes (lesson_id,title,description,duration_minutes,max_attempts,passing_score,is_published)
       VALUES (:lessonId,:title,:description,:duration,:attempts,:passingScore,false)`,
      { lessonId: lesson_id, title: String(title).trim(), description: description || null,
        duration: duration_minutes, attempts: max_attempts, passingScore: passing_score }
    );
    await connection.commit();
    res.status(201).json({ message: 'Quiz created successfully', quiz_id: result.insertId });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

router.post('/:quiz_id/questions', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const quizId = req.params.quiz_id;
    const userId = req.user.id || req.user.sub;
    if (!await ownsQuiz(userId, quizId, req.user.role)) return res.status(403).json({ error: 'You do not own this quiz' });

    const [published] = await connection.execute('SELECT is_published FROM quizzes WHERE id=:quizId', { quizId });
    if (published[0]?.is_published) return res.status(409).json({ error: 'Published quizzes cannot be edited' });

    const { question_text, question_type, points = 1, options } = req.body;
    if (!question_text || !['mcq', 'true_false'].includes(question_type)) {
      return res.status(400).json({ error: 'Valid question_text and question_type are required' });
    }
    if (!Array.isArray(options) || !options.length) return res.status(400).json({ error: 'Options are required' });
    if (points <= 0) return res.status(400).json({ error: 'Points must be positive' });

    const correctCount = options.filter(option => option.is_correct === true).length;
    if (question_type === 'mcq') {
      if (options.length < 2 || correctCount !== 1) return res.status(400).json({ error: 'MCQ requires at least two options and exactly one correct option' });
    } else {
      if (options.length !== 2 || correctCount !== 1) return res.status(400).json({ error: 'True/false requires exactly two options and one correct answer' });
      const texts = options.map(o => String(o.option_text).toLowerCase()).sort();
      if (texts[0] !== 'false' || texts[1] !== 'true') return res.status(400).json({ error: 'True/false options must be True and False' });
    }

    await connection.beginTransaction();
    const [[orderRow]] = await connection.execute('SELECT COALESCE(MAX(order_number),0)+1 AS nextOrder FROM questions WHERE quiz_id=:quizId', { quizId });
    const [question] = await connection.execute(
      `INSERT INTO questions (quiz_id,question_text,question_type,points,order_number)
       VALUES (:quizId,:text,:type,:points,:orderNumber)`,
      { quizId, text: question_text, type: question_type, points, orderNumber: orderRow.nextOrder }
    );
    for (const option of options) {
      if (!String(option.option_text || '').trim()) throw Object.assign(new Error('Option text is required'), { statusCode: 400 });
      await connection.execute(
        'INSERT INTO question_options (question_id,option_text,is_correct) VALUES (:questionId,:text,:correct)',
        { questionId: question.insertId, text: String(option.option_text).trim(), correct: Boolean(option.is_correct) }
      );
    }
    await connection.commit();
    res.status(201).json({ message: 'Question added successfully', question_id: question.insertId });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

router.patch('/:quiz_id/publish', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const quizId = req.params.quiz_id;
    const userId = req.user.id || req.user.sub;
    if (!await ownsQuiz(userId, quizId, req.user.role)) return res.status(403).json({ error: 'You do not own this quiz' });

    const [[quiz]] = await db.execute('SELECT duration_minutes,max_attempts,passing_score FROM quizzes WHERE id=:quizId', { quizId });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.duration_minutes < 1 || quiz.max_attempts < 1 || quiz.passing_score < 0 || quiz.passing_score > 100) {
      return res.status(400).json({ error: 'Invalid quiz configuration' });
    }

    const [questions] = await db.execute(
      `SELECT q.id,q.question_type,COUNT(o.id) option_count,
              SUM(o.is_correct=1) correct_count
       FROM questions q LEFT JOIN question_options o ON o.question_id=q.id
       WHERE q.quiz_id=:quizId GROUP BY q.id,q.question_type`,
      { quizId }
    );
    if (!questions.length) return res.status(400).json({ error: 'Quiz must contain at least one question' });
    const valid = questions.every(q => Number(q.correct_count) === 1 &&
      ((q.question_type === 'mcq' && q.option_count >= 2) ||
       (q.question_type === 'true_false' && q.option_count === 2)));
    if (!valid) return res.status(400).json({ error: 'Every question must have valid options and exactly one correct answer' });

    await db.execute('UPDATE quizzes SET is_published=true WHERE id=:quizId', { quizId });
    res.json({ message: 'Quiz published successfully', quiz_id: Number(quizId) });
  } catch (error) { next(error); }
});

router.post('/:quiz_id/start', authenticate, requireRole('student'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const quizId = req.params.quiz_id;
    const studentId = req.user.id || req.user.sub;
    await connection.beginTransaction();

    const [[quiz]] = await connection.execute(
      'SELECT id,lesson_id,title,duration_minutes,max_attempts,is_published FROM quizzes WHERE id=:quizId FOR UPDATE', { quizId }
    );
    if (!quiz) {
      await connection.rollback();
      return res.status(404).json({ error: 'Quiz not found' });
    }
    if (!quiz.is_published) {
      await connection.rollback();
      return res.status(404).json({ error: 'Quiz is not published' });
    }

    const [enrollment] = await connection.execute(
      `SELECT 1 FROM enrollments e JOIN lessons l ON l.course_id=e.course_id
       WHERE l.id=:lessonId AND e.student_id=:studentId LIMIT 1`,
      { lessonId: quiz.lesson_id, studentId }
    );
    if (!enrollment.length) {
      await connection.rollback();
      return res.status(403).json({ error: 'Student is not enrolled' });
    }

    const [[countRow]] = await connection.execute(
      'SELECT COUNT(*) usedAttempts FROM quiz_attempts WHERE quiz_id=:quizId AND student_id=:studentId',
      { quizId, studentId }
    );
    if (countRow.usedAttempts >= quiz.max_attempts) {
      await connection.rollback();
      return res.status(409).json({ error: 'Maximum attempts exceeded' });
    }

    const [active] = await connection.execute(
      `SELECT id FROM quiz_attempts WHERE quiz_id=:quizId AND student_id=:studentId
       AND status='in_progress' LIMIT 1`, { quizId, studentId }
    );
    if (active.length) {
      await connection.rollback();
      return res.status(409).json({ error: 'A quiz attempt is already in progress', attempt_id: active[0].id });
    }

    const attemptNumber = countRow.usedAttempts + 1;
    const [attempt] = await connection.execute(
      `INSERT INTO quiz_attempts (quiz_id,student_id,attempt_number,status)
       VALUES (:quizId,:studentId,:attemptNumber,'in_progress')`,
      { quizId, studentId, attemptNumber }
    );
    const [questions] = await connection.execute(
      `SELECT q.id,q.question_text,q.question_type,q.points,
              o.id option_id,o.option_text
       FROM questions q JOIN question_options o ON o.question_id=q.id
       WHERE q.quiz_id=:quizId ORDER BY q.order_number,o.id`,
      { quizId }
    );

    const grouped = [];
    for (const row of questions) {
      let question = grouped.find(q => q.id === row.id);
      if (!question) {
        question = { id: row.id, question_text: row.question_text, question_type: row.question_type, points: Number(row.points), options: [] };
        grouped.push(question);
      }
      question.options.push({ id: row.option_id, text: row.option_text });
    }

    const [[started]] = await connection.execute('SELECT started_at FROM quiz_attempts WHERE id=:attemptId', { attemptId: attempt.insertId });
    await connection.commit();
    res.status(201).json({
      attempt_id: attempt.insertId,
      quiz_title: quiz.title,
      duration_seconds: quiz.duration_minutes * 60,
      started_at: started.started_at,
      questions: grouped
    });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

router.get('/:quiz_id/results', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const quizId = req.params.quiz_id;
    const userId = req.user.id || req.user.sub;
    if (!await ownsQuiz(userId, quizId, req.user.role)) return res.status(403).json({ error: 'You do not own this quiz' });

    const [attempts] = await db.execute(
      `SELECT a.id attempt_id,a.student_id,a.attempt_number,a.started_at,a.submitted_at,
              a.score,a.total_points,a.percentage,a.passed,a.status
       FROM quiz_attempts a
       WHERE a.quiz_id=:quizId
       ORDER BY a.student_id,a.attempt_number`,
      { quizId }
    );

    const [[summary]] = await db.execute(
      `SELECT COUNT(*) total_attempts,
              COUNT(DISTINCT student_id) total_students,
              SUM(status='submitted') submitted_attempts,
              SUM(passed=true) passed_attempts,
              AVG(CASE WHEN status='submitted' THEN percentage ELSE NULL END) average_percentage
       FROM quiz_attempts WHERE quiz_id=:quizId`,
      { quizId }
    );

    res.json({
      quiz_id: Number(quizId),
      summary: {
        total_attempts: Number(summary.total_attempts),
        total_students: Number(summary.total_students),
        submitted_attempts: Number(summary.submitted_attempts),
        passed_attempts: Number(summary.passed_attempts),
        average_percentage: summary.average_percentage == null ? null : Number(Number(summary.average_percentage).toFixed(2))
      },
      attempts: attempts.map(attempt => ({
        attempt_id: attempt.attempt_id,
        student_id: attempt.student_id,
        attempt_number: attempt.attempt_number,
        started_at: attempt.started_at,
        submitted_at: attempt.submitted_at,
        score: attempt.score == null ? null : Number(attempt.score),
        total_points: attempt.total_points == null ? null : Number(attempt.total_points),
        percentage: attempt.percentage == null ? null : Number(attempt.percentage),
        passed: attempt.passed == null ? null : Boolean(attempt.passed),
        status: attempt.status
      }))
    });
  } catch (error) { next(error); }
});

module.exports = router;
