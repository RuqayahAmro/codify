const express = require('express');
const db = require('../lib/db');
const { authenticate, requireRole } = require('../lib/auth');
const { generateUploadUrl, objectExists, cloudFrontSignedCookies } = require('../lib/aws');
const { recordEvent } = require('../lib/progress');
const { refreshProgressForLesson } = require('../lib/course-progress');
const { randomUUID } = require('crypto');

const router = express.Router();

async function ownsLesson(userId, lessonId) {
  const [rows] = await db.execute(
    `SELECT l.id FROM lessons l JOIN courses c ON c.id=l.course_id
     WHERE l.id=:lessonId AND c.instructor_id=:userId LIMIT 1`,
    { lessonId, userId }
  );
  return rows.length > 0;
}

async function isEnrolled(userId, lessonId) {
  const [rows] = await db.execute(
    `SELECT 1 FROM enrollments e
     JOIN lessons l ON l.course_id = e.course_id
     WHERE l.id = :lessonId AND e.student_id = :userId AND e.status='active' LIMIT 1`,
    { lessonId, userId }
  );
  return rows.length > 0;
}

router.post('/upload-url', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const { lesson_id, filename, content_type } = req.body;
    if (!lesson_id || !filename) return res.status(400).json({ error: 'lesson_id and filename are required' });
    if (!await ownsLesson(req.user.id || req.user.sub, lesson_id)) return res.status(403).json({ error: 'You do not own this lesson' });

    const extension = String(filename).split('.').pop().toLowerCase();
    if (extension !== 'mp4') return res.status(400).json({ error: 'Only MP4 videos are allowed' });
    const allowedType = content_type || 'video/mp4';
    if (allowedType !== 'video/mp4') return res.status(400).json({ error: 'Invalid content type' });

    const objectKey = `incoming/${lesson_id}/${randomUUID()}.mp4`;
    const uploadUrl = await generateUploadUrl(objectKey, allowedType);
    await db.execute(
      `INSERT INTO lesson_videos (lesson_id, original_key, processed_prefix, status)
       VALUES (:lessonId, :objectKey, :prefix, 'uploaded')
       ON DUPLICATE KEY UPDATE original_key=:objectKey, processed_prefix=:prefix, status='uploaded', updated_at=CURRENT_TIMESTAMP`,
      { lessonId: lesson_id, objectKey, prefix: `lessons/${lesson_id}` }
    );
    res.json({ upload_url: uploadUrl, object_key: objectKey, expires_in: 900 });
  } catch (error) { next(error); }
});

router.post('/upload-complete', authenticate, requireRole('instructor', 'admin'), async (req, res, next) => {
  try {
    const { lesson_id, object_key } = req.body;
    if (!lesson_id || !object_key) return res.status(400).json({ error: 'lesson_id and object_key are required' });
    if (!object_key.startsWith(`incoming/${lesson_id}/`) || !object_key.endsWith('.mp4')) {
      return res.status(400).json({ error: 'Invalid object key' });
    }
    if (!await ownsLesson(req.user.id || req.user.sub, lesson_id)) return res.status(403).json({ error: 'You do not own this lesson' });

    await objectExists(object_key);
    await db.execute(
      `INSERT INTO lesson_videos (lesson_id, original_key, processed_prefix, status)
       VALUES (:lessonId, :objectKey, :prefix, 'uploaded')
       ON DUPLICATE KEY UPDATE original_key=:objectKey, processed_prefix=:prefix, updated_at=CURRENT_TIMESTAMP`,
      { lessonId: lesson_id, objectKey: object_key, prefix: `lessons/${lesson_id}` }
    );
    res.status(201).json({ message: 'Upload completed', lesson_id, status: 'uploaded' });
  } catch (error) {
    if (error.name === 'NotFound') return res.status(404).json({ error: 'Uploaded object not found' });
    next(error);
  }
});

router.get('/:lesson_id/status', authenticate, async (req, res, next) => {
  try {
    const lessonId = req.params.lesson_id;
    const userId = req.user.id || req.user.sub;
    if (req.user.role === 'student') {
      if (!await isEnrolled(userId, lessonId)) return res.status(403).json({ error: 'Student is not enrolled' });
    } else if (!['instructor','admin'].includes(req.user.role) ||
               (req.user.role === 'instructor' && !await ownsLesson(userId, lessonId))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const [rows] = await db.execute('SELECT status, lesson_id FROM lesson_videos WHERE lesson_id = :lessonId', { lessonId });
    if (!rows.length) return res.status(404).json({ error: 'Video not found' });
    res.json({ lesson_id: Number(req.params.lesson_id), status: rows[0].status, progress: null });
  } catch (error) { next(error); }
});

router.get('/:lesson_id/progress', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const lessonId = req.params.lesson_id;
    const studentId = req.user.id || req.user.sub;
    if (!await isEnrolled(studentId, lessonId)) return res.status(403).json({ error: 'Student is not enrolled' });
    const [rows] = await db.execute(
      'SELECT last_position_seconds,duration_seconds,completed FROM lesson_video_progress WHERE lesson_id=:lessonId AND student_id=:studentId',
      { lessonId, studentId }
    );
    res.json(rows[0] ? {
      lesson_id: Number(lessonId),
      position_seconds: Number(rows[0].last_position_seconds),
      duration_seconds: rows[0].duration_seconds == null ? null : Number(rows[0].duration_seconds),
      completed: Boolean(rows[0].completed)
    } : { lesson_id: Number(lessonId), position_seconds: 0, duration_seconds: null, completed: false });
  } catch (error) { next(error); }
});

router.put('/:lesson_id/progress', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const lessonId = req.params.lesson_id;
    const studentId = req.user.id || req.user.sub;
    if (!await isEnrolled(studentId, lessonId)) return res.status(403).json({ error: 'Student is not enrolled' });
    const position = Number(req.body.position_seconds);
    const duration = req.body.duration_seconds == null ? null : Number(req.body.duration_seconds);
    if (!Number.isFinite(position) || position < 0) return res.status(400).json({ error: 'position_seconds must be non-negative' });
    if (duration != null && (!Number.isFinite(duration) || duration <= 0)) return res.status(400).json({ error: 'duration_seconds must be positive' });

    await db.execute(
      `INSERT INTO lesson_video_progress
       (lesson_id,student_id,last_position_seconds,duration_seconds,completed)
       VALUES (:lessonId,:studentId,:position,:duration,false)
       ON DUPLICATE KEY UPDATE
         last_position_seconds=VALUES(last_position_seconds),
         duration_seconds=COALESCE(VALUES(duration_seconds),duration_seconds),
         updated_at=CURRENT_TIMESTAMP`,
      { lessonId, studentId, position: Math.floor(position), duration: duration == null ? null : Math.floor(duration) }
    );
    res.json({ message: 'Progress saved', lesson_id: Number(lessonId), position_seconds: Math.floor(position) });
  } catch (error) { next(error); }
});

router.post('/:lesson_id/complete', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const lessonId = req.params.lesson_id;
    const studentId = req.user.id || req.user.sub;
    if (!await isEnrolled(studentId, lessonId)) return res.status(403).json({ error: 'Student is not enrolled' });
    const position = req.body.position_seconds == null ? 0 : Number(req.body.position_seconds);
    const duration = Number(req.body.duration_seconds);
    if (!Number.isFinite(position) || position < 0) return res.status(400).json({ error: 'position_seconds must be non-negative' });
    if (!Number.isFinite(duration) || duration <= 0 || position < duration * 0.9) {
      return res.status(400).json({ error: 'Complete at least 90% of the video before marking it complete' });
    }

    await db.execute(
      `INSERT INTO lesson_video_progress
       (lesson_id,student_id,last_position_seconds,duration_seconds,completed)
       VALUES (:lessonId,:studentId,:position,:duration,true)
       ON DUPLICATE KEY UPDATE
         last_position_seconds=GREATEST(last_position_seconds,VALUES(last_position_seconds)),
         duration_seconds=COALESCE(VALUES(duration_seconds),duration_seconds),
         completed=true,updated_at=CURRENT_TIMESTAMP`,
      { lessonId, studentId, position: Math.floor(position), duration: Math.floor(duration) }
    );
    const [existingEvents] = await db.execute(
      "SELECT id FROM progress_events WHERE event_type='video_completed' AND lesson_id=:lessonId AND student_id=:studentId LIMIT 1",
      { lessonId, studentId }
    );
    if (!existingEvents.length) await recordEvent({ event: 'video_completed', studentId, lessonId });
    const progress = await refreshProgressForLesson(studentId, lessonId);
    res.json({ message: 'Video marked complete', lesson_id: Number(lessonId), completed: true, progress });
  } catch (error) { next(error); }
});

router.get('/:lesson_id/playback', authenticate, async (req, res, next) => {
  try {
    const userId = req.user.id || req.user.sub;
    const lessonId = req.params.lesson_id;
    if (req.user.role !== 'instructor' && req.user.role !== 'admin') {
      if (!await isEnrolled(userId, lessonId)) return res.status(403).json({ error: 'Student is not enrolled' });
    }

    const [rows] = await db.execute('SELECT status, processed_prefix FROM lesson_videos WHERE lesson_id = :lessonId', { lessonId });
    if (!rows.length) return res.status(404).json({ error: 'Video not found' });
    if (rows[0].status !== 'ready') return res.status(409).json({ error: 'Video is not ready', status: rows[0].status });

    const resourcePath = `/lessons/${lessonId}/`;
    const signed = await cloudFrontSignedCookies(resourcePath, 3600);
    const options = { httpOnly: true, secure: true, sameSite: 'none', path: resourcePath, expires: new Date(signed.expires * 1000) };
    for (const [name, value] of Object.entries(signed.cookies)) res.cookie(name, value, options);

    res.json({ playback_url: `https://${process.env.CF_DOMAIN}${resourcePath}master.m3u8`, expires_in: 3600 });
  } catch (error) { next(error); }
});

module.exports = router;
