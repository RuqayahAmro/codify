const db = require('./db');
const { issueCertificate } = require('./certificates');

async function updateCourseProgress(studentId, courseId) {
  const [[counts]] = await db.execute(
    `SELECT
       (SELECT COUNT(*) FROM lessons WHERE course_id=:courseId) lesson_count,
       (SELECT COUNT(*) FROM lesson_video_progress p
          JOIN lessons l ON l.id=p.lesson_id
         WHERE l.course_id=:courseId AND p.student_id=:studentId AND p.completed=true) video_count,
       (SELECT COUNT(*) FROM quizzes q
          JOIN lessons l ON l.id=q.lesson_id
         WHERE l.course_id=:courseId AND q.is_published=true) quiz_count,
       (SELECT COUNT(DISTINCT a.quiz_id) FROM quiz_attempts a
          JOIN quizzes q ON q.id=a.quiz_id
          JOIN lessons l ON l.id=q.lesson_id
         WHERE l.course_id=:courseId AND a.student_id=:studentId
           AND a.status='submitted' AND a.passed=true) passed_quiz_count`,
    { courseId, studentId }
  );
  const total = Number(counts.lesson_count) + Number(counts.quiz_count);
  const completed = Number(counts.video_count) + Number(counts.passed_quiz_count);
  const percentage = total > 0 ? Math.min(100, Math.round(completed / total * 10000) / 100) : 0;
  const [[enrollment]] = await db.execute(
    `SELECT id FROM enrollments
     WHERE course_id=:courseId AND student_id=:studentId AND status='active'`,
    { courseId, studentId }
  );
  if (!enrollment) return null;

  await db.execute(
    `INSERT INTO course_progress (course_id,student_id,percentage,completed_at)
     VALUES (:courseId,:studentId,:percentage,IF(:isComplete=true,CURRENT_TIMESTAMP,NULL))
     ON DUPLICATE KEY UPDATE percentage=VALUES(percentage),
       completed_at=IF(VALUES(percentage)>=100,COALESCE(completed_at,CURRENT_TIMESTAMP),completed_at)`,
    { courseId, studentId, percentage, isComplete: percentage >= 100 }
  );

  let certificate = null;
  let certificate_error = null;
  if (percentage >= 100) {
    try {
      certificate = await issueCertificate(studentId, courseId);
    } catch (error) {
      console.error(`Certificate issuance failed for student ${studentId}, course ${courseId}:`, error.message);
      certificate_error = 'Your course is complete, but the certificate could not be issued yet.';
    }
  }
  return {
    course_id: Number(courseId),
    percentage,
    completed_lessons: Number(counts.video_count),
    total_lessons: Number(counts.lesson_count),
    passed_quizzes: Number(counts.passed_quiz_count),
    total_quizzes: Number(counts.quiz_count),
    certificate,
    certificate_error
  };
}

async function refreshProgressForLesson(studentId, lessonId) {
  const [[lesson]] = await db.execute('SELECT course_id FROM lessons WHERE id=:lessonId', { lessonId });
  if (!lesson) throw new Error('Lesson not found');
  return updateCourseProgress(studentId, lesson.course_id);
}

async function refreshProgressForQuiz(studentId, quizId) {
  const [[quiz]] = await db.execute(
    `SELECT l.course_id FROM quizzes q JOIN lessons l ON l.id=q.lesson_id WHERE q.id=:quizId`,
    { quizId }
  );
  if (!quiz) throw new Error('Quiz not found');
  return updateCourseProgress(studentId, quiz.course_id);
}

module.exports = { updateCourseProgress, refreshProgressForLesson, refreshProgressForQuiz };
