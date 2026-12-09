const express = require('express');
const db = require('../lib/db');
const { authenticate, optionalAuthenticate, requireRole } = require('../lib/auth');

const router = express.Router();

async function ownsCourse(userId, courseId) {
  const [rows] = await db.execute(
    'SELECT id FROM courses WHERE id=:courseId AND instructor_id=:userId LIMIT 1',
    { courseId, userId }
  );
  return rows.length > 0;
}

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const [courses] = await db.execute(
      `SELECT c.id,c.title,c.description,c.thumbnail_url,c.created_at,
              u.name instructor_name,COUNT(DISTINCT l.id) lesson_count,
              COUNT(DISTINCT e.student_id) student_count
       FROM courses c
       JOIN users u ON u.id=c.instructor_id
       LEFT JOIN lessons l ON l.course_id=c.id
       LEFT JOIN enrollments e ON e.course_id=c.id AND e.status='active'
       WHERE c.is_published=true
         AND (:search='' OR c.title LIKE :pattern OR c.description LIKE :pattern)
       GROUP BY c.id,c.title,c.description,c.thumbnail_url,c.created_at,u.name
       ORDER BY c.created_at DESC`,
      { search, pattern: `%${search}%` }
    );
    res.json({ courses });
  } catch (error) { next(error); }
});

router.get('/mine', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const studentId = req.user.id || req.user.sub;
    const [courses] = await db.execute(
      `SELECT c.id,c.title,c.description,c.thumbnail_url,e.enrolled_at,
              COALESCE(cp.percentage,0) percentage,cp.completed_at,
              (SELECT COUNT(*) FROM lessons l WHERE l.course_id=c.id) lesson_count
       FROM enrollments e JOIN courses c ON c.id=e.course_id
       LEFT JOIN course_progress cp ON cp.course_id=c.id AND cp.student_id=e.student_id
       WHERE e.student_id=:studentId AND e.status='active'
       ORDER BY e.enrolled_at DESC`,
      { studentId }
    );
    res.json({ courses });
  } catch (error) { next(error); }
});

router.get('/instructor/mine', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const instructorId = req.user.id || req.user.sub;
    const [courses] = await db.execute(
      `SELECT c.id,c.title,c.description,c.is_published,c.created_at,
              COUNT(DISTINCT l.id) lesson_count,
              COUNT(DISTINCT e.student_id) student_count
       FROM courses c
       LEFT JOIN lessons l ON l.course_id=c.id
       LEFT JOIN enrollments e ON e.course_id=c.id AND e.status='active'
       WHERE (:isAdmin=true OR c.instructor_id=:instructorId)
       GROUP BY c.id ORDER BY c.created_at DESC`,
      { isAdmin: req.user.role === 'admin', instructorId }
    );
    res.json({ courses });
  } catch (error) { next(error); }
});

router.get('/:course_id/students', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const courseId = req.params.course_id;
    const userId = req.user.id || req.user.sub;
    if (req.user.role !== 'admin' && !await ownsCourse(userId, courseId)) {
      return res.status(403).json({ error: 'You do not own this course' });
    }
    const [students] = await db.execute(
      `SELECT u.id student_id,u.name,u.email,e.enrolled_at,
              COALESCE(cp.percentage,0) percentage,cp.completed_at
       FROM enrollments e JOIN users u ON u.id=e.student_id
       LEFT JOIN course_progress cp ON cp.course_id=e.course_id AND cp.student_id=e.student_id
       WHERE e.course_id=:courseId AND e.status='active'
       ORDER BY u.name`,
      { courseId }
    );
    res.json({ students });
  } catch (error) { next(error); }
});

router.get('/:course_id', optionalAuthenticate, async (req, res, next) => {
  try {
    const [[course]] = await db.execute(
      `SELECT c.id,c.title,c.description,c.thumbnail_url,c.is_published,
              c.instructor_id,u.name instructor_name
       FROM courses c JOIN users u ON u.id=c.instructor_id
       WHERE c.id=:courseId`,
      { courseId: req.params.course_id }
    );
    if (!course) return res.status(404).json({ error: 'Course not found' });
    const userId = req.user?.id || req.user?.sub;
    const canManage = req.user?.role === 'admin' ||
      (req.user?.role === 'instructor' && Number(course.instructor_id) === Number(userId));
    if (!course.is_published && !canManage) return res.status(404).json({ error: 'Course not found' });
    course.can_manage = canManage;
    const [lessons] = await db.execute(
      `SELECT l.id,l.title,l.description,l.order_number,
              (v.id IS NOT NULL) has_video,
              (SELECT COUNT(*) FROM quizzes q WHERE q.lesson_id=l.id AND q.is_published=true) quiz_count
       FROM lessons l LEFT JOIN lesson_videos v ON v.lesson_id=l.id
       WHERE l.course_id=:courseId ORDER BY l.order_number`,
      { courseId: req.params.course_id }
    );
    delete course.instructor_id;
    res.json({ course, lessons });
  } catch (error) { next(error); }
});

router.post('/', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    if (title.length < 3 || title.length > 255) return res.status(400).json({ error: 'Title must be 3–255 characters' });
    const [result] = await db.execute(
      `INSERT INTO courses (instructor_id,title,description,thumbnail_url)
       VALUES (:instructorId,:title,:description,:thumbnailUrl)`,
      {
        instructorId: req.user.id || req.user.sub,
        title,
        description: description || null,
        thumbnailUrl: req.body.thumbnail_url || null
      }
    );
    res.status(201).json({ course_id: result.insertId, title, is_published: false });
  } catch (error) { next(error); }
});

router.patch('/:course_id', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const courseId = req.params.course_id;
    const userId = req.user.id || req.user.sub;
    if (req.user.role !== 'admin' && !await ownsCourse(userId, courseId)) {
      return res.status(403).json({ error: 'You do not own this course' });
    }
    const [[course]] = await db.execute('SELECT * FROM courses WHERE id=:courseId', { courseId });
    if (!course) return res.status(404).json({ error: 'Course not found' });
    const title = req.body.title == null ? course.title : String(req.body.title).trim();
    const description = req.body.description == null ? course.description : String(req.body.description).trim();
    const thumbnailUrl = req.body.thumbnail_url == null ? course.thumbnail_url : req.body.thumbnail_url;
    if (req.body.is_published != null && typeof req.body.is_published !== 'boolean') {
      return res.status(400).json({ error: 'is_published must be a boolean' });
    }
    const isPublished = req.body.is_published == null ? course.is_published : req.body.is_published;
    if (title.length < 3 || title.length > 255) return res.status(400).json({ error: 'Title must be 3–255 characters' });
    if (isPublished) {
      const [[count]] = await db.execute('SELECT COUNT(*) lesson_count FROM lessons WHERE course_id=:courseId', { courseId });
      if (count.lesson_count < 1) return res.status(400).json({ error: 'Add at least one lesson before publishing' });
    }
    await db.execute(
      `UPDATE courses SET title=:title,description=:description,thumbnail_url=:thumbnailUrl,
       is_published=:isPublished WHERE id=:courseId`,
      { title, description, thumbnailUrl, isPublished, courseId }
    );
    res.json({ message: 'Course updated', course_id: Number(courseId), is_published: Boolean(isPublished) });
  } catch (error) { next(error); }
});

router.post('/:course_id/lessons', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const courseId = req.params.course_id;
    const userId = req.user.id || req.user.sub;
    if (req.user.role !== 'admin' && !await ownsCourse(userId, courseId)) {
      return res.status(403).json({ error: 'You do not own this course' });
    }
    const title = String(req.body.title || '').trim();
    if (title.length < 2 || title.length > 255) return res.status(400).json({ error: 'A valid lesson title is required' });
    const [[orderRow]] = await db.execute(
      'SELECT COALESCE(MAX(order_number),0)+1 order_number FROM lessons WHERE course_id=:courseId',
      { courseId }
    );
    const [result] = await db.execute(
      `INSERT INTO lessons (course_id,title,description,order_number)
       VALUES (:courseId,:title,:description,:orderNumber)`,
      { courseId, title, description: req.body.description || null,
        orderNumber: req.body.order_number || orderRow.order_number }
    );
    res.status(201).json({ lesson_id: result.insertId, course_id: Number(courseId), title });
  } catch (error) { next(error); }
});

router.post('/:course_id/enroll', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const courseId = req.params.course_id;
    const studentId = req.user.id || req.user.sub;
    const [[course]] = await db.execute(
      'SELECT id FROM courses WHERE id=:courseId AND is_published=true',
      { courseId }
    );
    if (!course) return res.status(404).json({ error: 'Course not found' });
    const [result] = await db.execute(
      `INSERT INTO enrollments (course_id,student_id,status)
       VALUES (:courseId,:studentId,'active')
       ON DUPLICATE KEY UPDATE status='active'`,
      { courseId, studentId }
    );
    res.status(result.affectedRows === 1 ? 201 : 200).json({ message: 'Enrolled successfully', course_id: Number(courseId) });
  } catch (error) { next(error); }
});

module.exports = router;
