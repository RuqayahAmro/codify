require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../src/lib/db');

async function main() {
  const name = String(process.env.BOOTSTRAP_ADMIN_NAME || '').trim();
  const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || '');
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 14) {
    throw new Error('Set BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_EMAIL, and a password of at least 14 characters');
  }

  const [[existing]] = await db.execute("SELECT COUNT(*) admin_count FROM users WHERE role='admin'");
  if (Number(existing.admin_count) > 0) throw new Error('An admin already exists; refusing to bootstrap another');

  const passwordHash = await bcrypt.hash(password, 12);
  const [result] = await db.execute(
    "INSERT INTO users (name,email,password_hash,role) VALUES (:name,:email,:passwordHash,'admin')",
    { name, email, passwordHash }
  );
  console.log(`Created initial admin user ${result.insertId} (${email}). Remove bootstrap variables now.`);
}

main()
  .catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
