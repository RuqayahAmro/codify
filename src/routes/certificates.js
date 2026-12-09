const express = require('express');
const db = require('../lib/db');
const { authenticate, requireRole } = require('../lib/auth');
const { certificateForUser, getCertificateFile } = require('../lib/certificates');

const router = express.Router();

router.get('/verify/:code', async (req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT ce.certificate_code,ce.issued_at,u.name student_name,c.title course_title
       FROM certificates ce JOIN users u ON u.id=ce.student_id
       JOIN courses c ON c.id=ce.course_id WHERE ce.certificate_code=:code`,
      { code: req.params.code }
    );
    if (!rows.length) return res.status(404).json({ valid: false, error: 'Certificate not found' });
    res.json({ valid: true, certificate: rows[0] });
  } catch (error) { next(error); }
});

router.get('/mine', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const [certificates] = await db.execute(
      `SELECT ce.id,ce.certificate_code,ce.course_id,c.title course_title,ce.issued_at
       FROM certificates ce JOIN courses c ON c.id=ce.course_id
       WHERE ce.student_id=:studentId ORDER BY ce.issued_at DESC`,
      { studentId: req.user.id || req.user.sub }
    );
    res.json({ certificates });
  } catch (error) { next(error); }
});

router.get('/:certificate_id/download', authenticate, async (req, res, next) => {
  try {
    const certificate = await certificateForUser(req.params.certificate_id);
    if (!certificate) return res.status(404).json({ error: 'Certificate not found' });
    const userId = req.user.id || req.user.sub;
    let authorized = Number(certificate.student_id) === Number(userId) || req.user.role === 'admin';
    if (!authorized && req.user.role === 'instructor') {
      const [rows] = await db.execute(
        'SELECT 1 FROM courses WHERE id=:courseId AND instructor_id=:userId',
        { courseId: certificate.course_id, userId }
      );
      authorized = rows.length > 0;
    }
    if (!authorized) return res.status(403).json({ error: 'Forbidden' });

    const object = await getCertificateFile(certificate.s3_key);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="certificate-${certificate.certificate_code}.pdf"`);
    object.Body.pipe(res);
  } catch (error) {
    if (error.name === 'NoSuchKey') return res.status(404).json({ error: 'Certificate file not found' });
    next(error);
  }
});

module.exports = router;
