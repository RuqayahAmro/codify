const express = require('express');
const db = require('../lib/db');
const { authenticate, requireRole } = require('../lib/auth');

const router = express.Router();

router.get('/:lesson_id/quizzes', authenticate, requireRole('student', 'instructor', 'admin'), async (req, res, next) => {
  try {
    const lessonId = req.params.lesson_id;
    const userId = req.user.id || req.user.sub;

    if (req.user.role === 'student') {
      const [enrollment] = await db.execute(
        `SELECT 1 FROM enrollments e JOIN lessons l ON l.course_id=e.course_id
         WHERE l.id=:lessonId AND e.student_id=:userId LIMIT 1`,
        { lessonId, userId }
      );
      if (!enrollment.length) return res.status(403).json({ error: 'Student is not enrolled' });
    } else if (req.user.role === 'instructor') {
      const [owned] = await db.execute(
        `SELECT 1 FROM lessons l JOIN courses c ON c.id=l.course_id
         WHERE l.id=:lessonId AND c.instructor_id=:userId LIMIT 1`,
        { lessonId, userId }
      );
      if (!owned.length) return res.status(403).json({ error: 'You do not own this lesson' });
    }

    const [quizzes] = await db.execute(
      `SELECT q.id,q.title,q.duration_minutes,q.max_attempts,
              COUNT(a.id) attempts_used
       FROM quizzes q LEFT JOIN quiz_attempts a
         ON a.quiz_id=q.id AND a.student_id=:userId
       WHERE q.lesson_id=:lessonId AND q.is_published=true
       GROUP BY q.id,q.title,q.duration_minutes,q.max_attempts`,
      { lessonId, userId }
    );

    res.json({ quizzes: quizzes.map(q => ({
      id: q.id,
      title: q.title,
      duration_minutes: q.duration_minutes,
      max_attempts: q.max_attempts,
      attempts_used: Number(q.attempts_used),
      available: Number(q.attempts_used) < q.max_attempts
    })) });
  } catch (error) { next(error); }
});

module.exports = router;
