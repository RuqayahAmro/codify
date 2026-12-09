const express = require('express');
const db = require('../lib/db');
const { authenticate, requireRole } = require('../lib/auth');

const router = express.Router();

router.get('/mine', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const [courses] = await db.execute(
      `SELECT c.id course_id,c.title,COALESCE(cp.percentage,0) percentage,
              cp.completed_at,
              (SELECT COUNT(*) FROM lessons l WHERE l.course_id=c.id) total_lessons,
              (SELECT COUNT(*) FROM lesson_video_progress p JOIN lessons l2 ON l2.id=p.lesson_id
               WHERE l2.course_id=c.id AND p.student_id=e.student_id AND p.completed=true) completed_lessons,
              (SELECT COUNT(*) FROM quizzes q JOIN lessons l3 ON l3.id=q.lesson_id
               WHERE l3.course_id=c.id AND q.is_published=true) total_quizzes,
              (SELECT COUNT(DISTINCT a.quiz_id) FROM quiz_attempts a
               JOIN quizzes q2 ON q2.id=a.quiz_id JOIN lessons l4 ON l4.id=q2.lesson_id
               WHERE l4.course_id=c.id AND a.student_id=e.student_id AND a.passed=true) passed_quizzes
       FROM enrollments e JOIN courses c ON c.id=e.course_id
       LEFT JOIN course_progress cp ON cp.course_id=e.course_id AND cp.student_id=e.student_id
       WHERE e.student_id=:studentId AND e.status='active'
       ORDER BY e.enrolled_at DESC`,
      { studentId: req.user.id || req.user.sub }
    );
    res.json({
      courses: courses.map(course => ({
        ...course,
        percentage: Number(course.percentage),
        total_lessons: Number(course.total_lessons),
        completed_lessons: Number(course.completed_lessons),
        total_quizzes: Number(course.total_quizzes),
        passed_quizzes: Number(course.passed_quizzes)
      }))
    });
  } catch (error) { next(error); }
});

module.exports = router;
