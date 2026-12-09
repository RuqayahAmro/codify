i-07a8a4a14bff13e31 

# Codify E-learning Platform

Codify is a Node.js/Express e-learning application covering student and instructor accounts, courses, lessons, private video streaming, quizzes, course progress, and completion certificates. Express serves the frontend and API from the same origin. AWS resources are provisioned manually; follow [AWS_IMPLEMENTATION.md](./AWS_IMPLEMENTATION.md) before deploying.

## Requirements

- Node.js 18 or newer
- MySQL 8 compatible database
- For AWS features: AWS CLI, Docker, and configured AWS credentials

## Local development

1. Copy `.env.example` to `.env`. Set `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and a unique `JWT_SECRET` of at least 32 characters.
   Set `DB_SSL=true` for a TLS-enabled database; configure `DB_SSL_CA` with the trusted CA bundle path when needed.
2. Against a new development database, run `sql/schema.sql`. If using Person 1's existing database, back it up and reconcile the schema instead of running the file blindly.
3. Install dependencies with `npm ci`.
4. Start the server with `npm start`; the website and API are served at `http://localhost:3001`.
5. Open `http://localhost:3001` and register a student. To use instructor/admin features, create the initial admin using the one-time setup below.

AWS-only features (S3 upload/playback, SES email, CloudFront signed cookies, and certificate Lambda generation) require the AWS environment variables and IAM permissions described in the AWS guide. Do not expect those features to work against AWS until those resources are configured.

## Initial administrator

Set `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, and a strong `BOOTSTRAP_ADMIN_PASSWORD` (at least 14 characters) in a protected environment, then run:

```powershell
npm run create-admin
```

The script refuses to create an admin if one already exists. Remove the bootstrap values after it succeeds. Admins can create instructor accounts; public registration creates students only.

## Included features

- Student registration/login, profile editing, role-based access, and admin-created instructor accounts
- Public course discovery, instructor course/lesson management, and free enrollment
- Presigned instructor video uploads to private S3 and FFmpeg HLS processing
- CloudFront signed-cookie playback, quality selection, speed control, and saved playback position
- Timed multiple-choice and true/false quizzes, attempt limits, server-side grading, and instructor results
- Course progress based on completed lessons and passed published quizzes
- Automatically issued PDF certificates with QR verification and SES email
- English/Arabic site language toggle and responsive layout

See [API.md](./API.md) for the HTTP contract and [AWS_IMPLEMENTATION.md](./AWS_IMPLEMENTATION.md) for AWS configuration and deployment steps.

## Tests and checks

```powershell
npm test
```

The test suite uses Node's built-in test runner. AWS integrations require a deployed AWS environment and are not exercised by the local unit tests.

GitHub Actions runs tests on pushes and pull requests. Its optional AWS deployment job requires the OIDC role and repository variables described in [docs/ci-cd.md](./docs/ci-cd.md).

## Important security notes

- Never commit `.env`, database credentials, JWT secrets, or CloudFront private keys.
- Keep S3 buckets private and RDS non-public; grant access through scoped IAM roles and security groups.
- `sql/schema.sql` targets a new full-project schema. Reconcile it with any existing shared database before applying it.
- Video completion is application progress tracking, not tamper-proof proof that a person watched every frame.
