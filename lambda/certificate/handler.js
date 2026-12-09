const { randomUUID } = require('crypto');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');

const region = process.env.AWS_REGION || 'eu-north-1';
const s3 = new S3Client({ region });
const ses = new SESv2Client({ region });

function makePdf({ studentName, courseTitle, issuedAt, verifyUrl }) {
  return new Promise(async (resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 48 });
      const chunks = [];
      doc.on('data', chunk => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      if (process.env.CERTIFICATE_FONT_PATH) doc.font(process.env.CERTIFICATE_FONT_PATH);

      const qrData = await QRCode.toDataURL(verifyUrl, { errorCorrectionLevel: 'M', margin: 1, width: 220 });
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
      doc.fontSize(13).fillColor('#475569').text(
        `Issued ${new Date(issuedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`,
        { align: 'center' }
      );
      doc.image(Buffer.from(qrData.split(',')[1], 'base64'), 690, 440, { width: 90, height: 90 });
      doc.fontSize(9).fillColor('#64748b').text('Scan to verify', 685, 532, { width: 100, align: 'center' });
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

function safeHeader(value) {
  const clean = String(value).replace(/[\r\n]/g, ' ');
  return /^[\x20-\x7e]*$/.test(clean)
    ? clean
    : `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

async function sendEmail({ recipient, sender, studentName, courseTitle, code, verifyUrl, pdf }) {
  const boundary = `codify-${randomUUID()}`;
  const filename = `certificate-${code}.pdf`;
  const text = Buffer.from(
    `Hello ${studentName},\n\nCongratulations on completing ${courseTitle}. Your certificate is attached. Verify it at ${verifyUrl}`
  ).toString('base64').match(/.{1,76}/g).join('\r\n');
  const attachment = pdf.toString('base64').match(/.{1,76}/g).join('\r\n');
  const raw = [
    `From: ${sender}`,
    `To: ${recipient}`,
    `Subject: ${safeHeader(`Your Codify certificate for ${courseTitle}`)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    text,
    `--${boundary}`,
    `Content-Type: application/pdf; name="${filename}"`,
    `Content-Disposition: attachment; filename="${filename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    attachment,
    `--${boundary}--`,
    ''
  ].join('\r\n');
  await ses.send(new SendEmailCommand({
    FromEmailAddress: sender,
    Destination: { ToAddresses: [recipient] },
    Content: { Raw: { Data: Buffer.from(raw) } }
  }));
}

exports.handler = async event => {
  const required = ['certificate_code', 's3_key', 'student_name', 'student_email', 'course_title', 'issued_at', 'verify_url'];
  for (const field of required) {
    if (!event[field]) throw new Error(`Missing certificate input: ${field}`);
  }
  const bucket = process.env.CERTIFICATES_BUCKET;
  const sender = process.env.SES_FROM_EMAIL;
  if (!bucket || !sender) throw new Error('CERTIFICATES_BUCKET and SES_FROM_EMAIL are required');

  const pdf = await makePdf({
    studentName: event.student_name,
    courseTitle: event.course_title,
    issuedAt: event.issued_at,
    verifyUrl: event.verify_url
  });
  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: event.s3_key,
    Body: pdf,
    ContentType: 'application/pdf',
    ServerSideEncryption: 'AES256'
  }));
  await sendEmail({
    recipient: event.student_email,
    sender,
    studentName: event.student_name,
    courseTitle: event.course_title,
    code: event.certificate_code,
    verifyUrl: event.verify_url,
    pdf
  });
  return { certificate_code: event.certificate_code, s3_key: event.s3_key };
};
