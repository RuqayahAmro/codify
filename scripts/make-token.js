require('dotenv').config();
const jwt = require('jsonwebtoken');

const [role = 'student', id = '1'] = process.argv.slice(2);
if (!['student', 'instructor', 'admin'].includes(role)) {
  console.error('Usage: node scripts/make-token.js <student|instructor|admin> <id>');
  process.exit(1);
}

console.log(jwt.sign(
  { sub: String(id), id: Number(id), role },
  process.env.JWT_SECRET,
  { expiresIn: '8h', issuer: 'codify-api', audience: 'codify-app' }
));
