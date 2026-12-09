# Codify API

The Express API serves both the web pages and `/api/*` endpoints. Authentication uses a short-lived JWT in an HttpOnly cookie. For local API clients, an `Authorization: Bearer <token>` header is also accepted.

Roles: `student`, `instructor`, and `admin`. Public registration only creates student accounts. An admin creates instructor accounts. The first admin is created with the bootstrap script.

## Authentication

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/auth/register` | Public | Create student account (`name`, `email`, `password`; password must be at least 10 characters) |
| `POST /api/auth/login` | Public, rate-limited | Authenticate and set HttpOnly cookie |
| `POST /api/auth/logout` | Authenticated | Clear login cookie |
| `GET /api/auth/me` | Authenticated | Return current user profile |
| `POST /api/auth/instructors` | Admin | Create instructor (`name`, `email`, `password`) |

## Courses and enrollment

| Method and path | Access | Purpose |
|---|---|---|
| `GET /api/courses?search=` | Public | Search published courses |
| `GET /api/courses/:courseId` | Public; owner for drafts | Read course and lessons |
| `POST /api/courses` | Instructor/admin | Create unpublished course (`title`, optional `description`, `thumbnail_url`) |
| `PATCH /api/courses/:courseId` | Course owner/admin | Edit or publish (`is_published` requires at least one lesson) |
| `POST /api/courses/:courseId/lessons` | Course owner/admin | Add lesson (`title`, optional `description`, `order_number`) |
| `POST /api/courses/:courseId/enroll` | Student | Free enrollment in a published course |
| `GET /api/courses/mine` | Student | List enrolled courses and course progress |
| `GET /api/courses/instructor/mine` | Instructor/admin | List owned courses |
| `GET /api/courses/:courseId/students` | Course owner/admin | Student roster with progress and completion |

## Videos

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/videos/upload-url` | Course instructor/admin | Create short-lived S3 PUT URL (`lesson_id`, MP4 `filename`, `content_type`) |
| `POST /api/videos/upload-complete` | Course instructor/admin | Verify uploaded object and set video status |
| `GET /api/videos/:lessonId/status` | Enrolled student or course instructor/admin | Read processing status |
| `GET /api/videos/:lessonId/playback` | Enrolled student or course instructor/admin | Set short-lived CloudFront signed cookies and return HLS URL |
| `GET /api/videos/:lessonId/progress` | Enrolled student | Read last playback position |
| `PUT /api/videos/:lessonId/progress` | Enrolled student | Save playback position (`position_seconds`, optional `duration_seconds`) |
| `POST /api/videos/:lessonId/complete` | Enrolled student | Mark completion after at least 90% watched |

Uploads are stored under `incoming/<lessonId>/`; the Lambda writes HLS output under `lessons/<lessonId>/`.

## Quizzes

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/quizzes` | Course instructor/admin | Create draft (`lesson_id`, `title`, `duration_minutes`, optional `description`, `max_attempts`, `passing_score`) |
| `POST /api/quizzes/:quizId/questions` | Quiz owner/admin | Add MCQ or true/false question and answer options |
| `PATCH /api/quizzes/:quizId/publish` | Quiz owner/admin | Validate and publish quiz |
| `GET /api/quizzes/lesson/:lessonId` | Enrolled student or course instructor/admin | List published quizzes for students; include drafts for instructor |
| `POST /api/quizzes/:quizId/start` | Enrolled student | Start timed attempt; correct answers are omitted |
| `POST /api/quiz-attempts/:attemptId/submit` | Attempt owner | Submit answers; server grades and finalizes attempt |
| `GET /api/quiz-attempts/:attemptId/result` | Attempt owner or course instructor/admin | Read result and answer review |
| `GET /api/quizzes/:quizId/results` | Quiz owner/admin | Class statistics and per-student attempt results |
| `GET /api/lessons/:lessonId/quizzes` | Enrolled student or course instructor/admin | Student-facing published quiz list and attempt availability |

## Progress and certificates

Progress is calculated as the number of completed lesson videos plus passed published quizzes divided by the total number of lessons plus published quizzes. A student receives a certificate at 100%.

| Method and path | Access | Purpose |
|---|---|---|
| `GET /api/progress/mine` | Student | Course progress dashboard |
| `GET /api/certificates/mine` | Student | List earned certificates |
| `GET /api/certificates/:certificateId/download` | Certificate owner, course instructor, admin | Stream private PDF from S3 |
| `GET /api/certificates/verify/:code` | Public | Verify QR/code and return certificate details |

Completion events are written to `progress_events`. If `PROGRESS_WEBHOOK_URL` is configured, the API also posts `video_completed`, `quiz_submitted`, and `quiz_passed` events to Person 4.

## Operations

| Method and path | Access | Purpose |
|---|---|---|
| `GET /api/health` | Public | ECS/ALB health check |
| `GET /api/ready` | Public | Readiness check; returns 503 when the database is unavailable |

Errors use JSON: `{ "error": "message" }`. Do not expose credentials or stack traces to API consumers.
