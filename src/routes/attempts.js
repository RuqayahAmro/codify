const express = require('express');
const db = require('../lib/db');
const { authenticate, requireRole } = require('../lib/auth');
const { recordEvent } = require('../lib/progress');
const { refreshProgressForQuiz } = require('../lib/course-progress');
const { gradeQuiz } = require('../lib/grading');

const router = express.Router();

router.post('/:attempt_id/submit', authenticate, requireRole('student'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const attemptId = req.params.attempt_id;
    const studentId = req.user.id || req.user.sub;
    await connection.beginTransaction();

    const [[attempt]] = await connection.execute(
      `SELECT a.*,q.duration_minutes,q.passing_score,q.title
       FROM quiz_attempts a JOIN quizzes q ON q.id=a.quiz_id
       WHERE a.id=:attemptId FOR UPDATE`,
      { attemptId }
    );
    if (!attempt) {
      await connection.rollback();
      return res.status(404).json({ error: 'Attempt not found' });
    }
    if (Number(attempt.student_id) !== Number(studentId)) {
      await connection.rollback();
      return res.status(403).json({ error: 'This attempt belongs to another student' });
    }

    if (attempt.status === 'submitted') {
      await connection.commit();
      const progress = attempt.passed
        ? await refreshProgressForQuiz(studentId, attempt.quiz_id)
        : null;
      return res.json({
        message: 'Attempt already submitted',
        attempt_id: attempt.id,
        score: Number(attempt.score),
        percentage: Number(attempt.percentage),
        passed: Boolean(attempt.passed),
        progress
      });
    }

    const deadline = new Date(attempt.started_at);
    deadline.setMinutes(deadline.getMinutes() + attempt.duration_minutes);
    if (deadline.getTime() <= Date.now()) {
      const [unanswered] = await connection.execute(
        `SELECT q.id question_id,q.points FROM questions q WHERE q.quiz_id=:quizId`,
        { quizId: attempt.quiz_id }
      );
      let totalPoints = 0;
      for (const question of unanswered) {
        totalPoints += Number(question.points);
        await connection.execute(
          `INSERT INTO student_answers (attempt_id,question_id,selected_option_id,is_correct,awarded_points)
           VALUES (:attemptId,:questionId,NULL,false,0)
           ON DUPLICATE KEY UPDATE selected_option_id=NULL,is_correct=false,awarded_points=0`,
          { attemptId, questionId: question.question_id }
        );
      }
      await connection.execute(
        `UPDATE quiz_attempts SET status='submitted',submitted_at=CURRENT_TIMESTAMP,
         score=0,total_points=:totalPoints,percentage=0,passed=false WHERE id=:attemptId`,
        { attemptId, totalPoints }
      );
      await connection.commit();
      return res.status(410).json({ error: 'The quiz deadline has passed', attempt_id: attempt.id });
    }

    if (!Array.isArray(req.body.answers)) {
      await connection.rollback();
      return res.status(400).json({ error: 'answers must be an array' });
    }

    const [questions] = await connection.execute(
      `SELECT q.id,q.points,o.id option_id,o.is_correct
       FROM questions q JOIN question_options o ON o.question_id=q.id
       WHERE q.quiz_id=:quizId`,
      { quizId: attempt.quiz_id }
    );

    let graded;
    try {
      graded = gradeQuiz(questions, req.body.answers, attempt.passing_score);
    } catch (error) {
      await connection.rollback();
      return res.status(error.statusCode || 400).json({ error: error.message });
    }

    for (const answer of graded.answers) {
      await connection.execute(
        `INSERT INTO student_answers (attempt_id,question_id,selected_option_id,is_correct,awarded_points)
         VALUES (:attemptId,:questionId,:optionId,:isCorrect,:awarded)
         ON DUPLICATE KEY UPDATE selected_option_id=:optionId,is_correct=:isCorrect,awarded_points=:awarded`,
        {
          attemptId,
          questionId: answer.question_id,
          optionId: answer.selected_option_id,
          isCorrect: answer.is_correct,
          awarded: answer.awarded_points
        }
      );
    }

    const { score, total_points: totalPoints, percentage, passed } = graded;
    await connection.execute(
      `UPDATE quiz_attempts SET submitted_at=CURRENT_TIMESTAMP,status='submitted',score=:score,
       total_points=:totalPoints,percentage=:percentage,passed=:passed WHERE id=:attemptId`,
      { attemptId, score, totalPoints, percentage, passed }
    );
    await connection.commit();

    await recordEvent({
      event: passed ? 'quiz_passed' : 'quiz_submitted',
      studentId,
      quizId: attempt.quiz_id,
      attemptId: attempt.id,
      percentage,
      payload: { score, total_points: totalPoints, passed }
    });
    const progress = await refreshProgressForQuiz(studentId, attempt.quiz_id);

    res.json({ message: 'Quiz submitted successfully', attempt_id: attempt.id,
      quiz_title: attempt.title, score, total_points: totalPoints, percentage, passed, progress });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

router.get('/:attempt_id/result', authenticate, async (req, res, next) => {
  try {
    const attemptId = req.params.attempt_id;
    const userId = req.user.id || req.user.sub;
    const [[attempt]] = await db.execute(
      `SELECT a.*,q.title quiz_title,q.lesson_id
       FROM quiz_attempts a JOIN quizzes q ON q.id=a.quiz_id
       WHERE a.id=:attemptId`, { attemptId }
    );
    if (!attempt) return res.status(404).json({ error: 'Attempt not found' });

    let authorized = Number(attempt.student_id) === Number(userId);
    if (!authorized && ['instructor','admin'].includes(req.user.role)) {
      const [owner] = await db.execute(
        `SELECT 1 FROM lessons l JOIN courses c ON c.id=l.course_id
         WHERE l.id=:lessonId AND c.instructor_id=:userId LIMIT 1`,
        { lessonId: attempt.lesson_id, userId }
      ); authorized = owner.length > 0;
    }
    if (!authorized) return res.status(403).json({ error: 'Forbidden' });
    if (attempt.status !== 'submitted') return res.status(409).json({ error: 'Attempt has not been submitted', status: attempt.status });

    const [answers] = await db.execute(
      `SELECT q.question_text,so.option_text selected_answer,co.option_text correct_answer,
              sa.is_correct,sa.awarded_points
       FROM student_answers sa
       JOIN questions q ON q.id=sa.question_id
       LEFT JOIN question_options so ON so.id=sa.selected_option_id
       JOIN question_options co ON co.question_id=q.id AND co.is_correct=true
       WHERE sa.attempt_id=:attemptId ORDER BY q.order_number`,
      { attemptId }
    );

    res.json({
      attempt_id: attempt.id,
      quiz_title: attempt.quiz_title,
      score: Number(attempt.score),
      total_points: Number(attempt.total_points),
      percentage: Number(attempt.percentage),
      passed: Boolean(attempt.passed),
      answers: answers.map(a => ({
        question: a.question_text,
        selected_answer: a.selected_answer,
        correct_answer: a.correct_answer,
        is_correct: Boolean(a.is_correct),
        awarded_points: Number(a.awarded_points)
      }))
    });
  } catch (error) { next(error); }
});

module.exports = router;
