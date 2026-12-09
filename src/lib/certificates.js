const { randomUUID } = require('crypto');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');
const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
const db = require('./db');

const region = process.env.AWS_REGION || 'eu-north-1';
const s3 = new S3Client({ region });
const ses = new SESv2Client({ region });
const lambda = new LambdaClient({ region });

function makePdf({ studentName, courseTitle, issuedAt, verifyUrl, fontPath }) {
  return new Promise(async (resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 48 });
      const chunks = [];
      doc.on('data', chunk => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      if (fontPath) doc.font(fontPath);
      const qr = await QRCode.toDataURL(verifyUrl, { errorCorrectionLevel: 'M', margin: 1, width: 220 });
      doc.rect(24, 24, 794, 547).lineWidth(3).stroke('#1e3a8a');
      doc.fontSize(17).fillColor('#475569').text('CODIFY E-LEARNING', 60, 72, { align: 'center' });
      doc.moveDown(1.5);
      doc.fontSize(36).fillColor('#0f172a').text('Certificate of Completion', { align: 'center' });
      doc.moveDown(1.2);
      doc.fontSize(18).fillColor('#475569').text('This certifies that', { align: 'center' });
      doc.moveDown(0.7);
      doc.fontSize(30).fillColor('#1d4ed8').text(studentName, { align: 'center' });
      doc.moveDown(0.7);
      doc.fontSize(18).fillColor('#475569').text('has successfully completed', { align: 'center' });
      doc.moveDown(0.6);
      doc.fontSize(25).fillColor('#0f172a').text(courseTitle, { align: 'center' });
      doc.moveDown(1.2);
      doc.fontSize(13).fillColor('#475569').text(`Issued ${new Date(issuedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`, { align: 'center' });
      doc.image(Buffer.from(qr.split(',')[1], 'base64'), 690, 440, { width: 90, height: 90 });
      doc.fontSize(9).fillColor('#64748b').text('Scan to verify', 685, 532, { width: 100, align: 'center' });
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

function escapeMime(value) {
  return String(value).replace(/[\r\n]/g, ' ');
}

function encodeMimeHeader(value) {
  const clean = escapeMime(value);
  return /^[\x20-\x7e]*$/.test(clean)
    ? clean
    : `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

async function sendPdfEmail({ to, studentName, courseTitle, code, pdf }) {
  const from = process.env.SES_FROM_EMAIL;
  if (!from) throw new Error('SES_FROM_EMAIL must be configured to email certificates');
  const boundary = `codify-${randomUUID()}`;
  const filename = `certificate-${code}.pdf`;
  const siteUrl = (process.env.PUBLIC_SITE_URL || process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
  const raw = [
    `From: ${escapeMime(from)}`,
    `To: ${escapeMime(to)}`,
    `Subject: ${encodeMimeHeader(`Your Codify certificate for ${courseTitle}`)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(`Hello ${studentName},\n\nCongratulations on completing ${courseTitle}. Your certificate is attached. Verify it at ${siteUrl}/verify.html?code=${code}`).toString('base64').match(/.{1,76}/g).join('\r\n'),
    `--${boundary}`,
    `Content-Type: application/pdf; name="${filename}"`,
    `Content-Disposition: attachment; filename="${filename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    pdf.toString('base64').match(/.{1,76}/g).join('\r\n'),
    `--${boundary}--`,
    ''
  ].join('\r\n');

  await ses.send(new SendEmailCommand({
    FromEmailAddress: from,
    Destination: { ToAddresses: [to] },
    Content: { Raw: { Data: Buffer.from(raw) } }
  }));
}

async function issueCertificate(studentId, courseId) {
  const [[details]] = await db.execute(
    `SELECT u.id student_id,u.name student_name,u.email,c.id course_id,c.title course_title
     FROM users u JOIN enrollments e ON e.student_id=u.id
     JOIN courses c ON c.id=e.course_id
     WHERE u.id=:studentId AND c.id=:courseId AND e.status='active'`,
    { studentId, courseId }
  );
  if (!details) throw new Error('Certificate requires an active course enrollment');

  let [[certificate]] = await db.execute(
    'SELECT * FROM certificates WHERE student_id=:studentId AND course_id=:courseId',
    { studentId, courseId }
  );
  if (!certificate) {
    const code = randomUUID();
    const key = `certificates/${studentId}/${code}.pdf`;
    await db.execute(
      'INSERT INTO certificates (certificate_code,course_id,student_id,s3_key) VALUES (:code,:courseId,:studentId,:key)',
      { code, courseId, studentId, key }
    );
    [[certificate]] = await db.execute(
      'SELECT * FROM certificates WHERE certificate_code=:code',
      { code }
    );
  }

  const apiUrl = process.env.PUBLIC_SITE_URL || process.env.PUBLIC_API_URL;
  if (!apiUrl) throw new Error('PUBLIC_SITE_URL or PUBLIC_API_URL must be configured for certificate verification links');
  const verifyUrl = `${apiUrl.replace(/\/$/, '')}/verify.html?code=${certificate.certificate_code}`;
  if (!certificate.emailed_at) {
    if (process.env.CERTIFICATE_LAMBDA_NAME) {
      const response = await lambda.send(new InvokeCommand({
        FunctionName: process.env.CERTIFICATE_LAMBDA_NAME,
        InvocationType: 'RequestResponse',
        Payload: Buffer.from(JSON.stringify({
          certificate_code: certificate.certificate_code,
          s3_key: certificate.s3_key,
          student_name: details.student_name,
          student_email: details.email,
          course_title: details.course_title,
          issued_at: certificate.issued_at,
          verify_url: verifyUrl
        }))
      }));
      if (response.FunctionError || response.StatusCode !== 200 || !response.Payload) {
        throw new Error(`Certificate Lambda invocation failed${response.FunctionError ? `: ${response.FunctionError}` : ''}`);
      }
      const lambdaResult = JSON.parse(Buffer.from(response.Payload).toString('utf8'));
      if (lambdaResult.errorMessage) throw new Error(`Certificate Lambda failed: ${lambdaResult.errorMessage}`);
    } else {
      const pdf = await makePdf({
        studentName: details.student_name,
        courseTitle: details.course_title,
        issuedAt: certificate.issued_at,
        verifyUrl,
        fontPath: process.env.CERTIFICATE_FONT_PATH
      });
      await s3.send(new PutObjectCommand({
        Bucket: process.env.CERTIFICATES_BUCKET || process.env.PROCESSED_BUCKET,
        Key: certificate.s3_key,
        Body: pdf,
        ContentType: 'application/pdf',
        ServerSideEncryption: 'AES256'
      }));
      await sendPdfEmail({
        to: details.email,
        studentName: details.student_name,
        courseTitle: details.course_title,
        code: certificate.certificate_code,
        pdf
      });
    }
    await db.execute('UPDATE certificates SET emailed_at=CURRENT_TIMESTAMP WHERE id=:id', { id: certificate.id });
  }

  return {
    certificate_code: certificate.certificate_code,
    course_id: Number(courseId),
    issued_at: certificate.issued_at
  };
}

async function certificateForUser(certificateId) {
  const [rows] = await db.execute(
    `SELECT ce.id,ce.certificate_code,ce.s3_key,ce.student_id,ce.course_id,
            u.name student_name,c.title course_title,ce.issued_at
     FROM certificates ce JOIN users u ON u.id=ce.student_id
     JOIN courses c ON c.id=ce.course_id WHERE ce.id=:id`,
    { id: certificateId }
  );
  return rows[0] || null;
}

async function getCertificateFile(key) {
  return s3.send(new GetObjectCommand({
    Bucket: process.env.CERTIFICATES_BUCKET || process.env.PROCESSED_BUCKET,
    Key: key
  }));
}

module.exports = { issueCertificate, certificateForUser, getCertificateFile };
