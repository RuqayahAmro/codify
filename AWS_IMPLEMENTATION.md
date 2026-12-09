# AWS Implementation — Five-Member Work Plan

This is a new division of AWS work by infrastructure layers and dependencies, not by the earlier feature/person assignment. The project is one Node.js/Express application with shared MySQL data. Quizzes are part of that application; they do not need a separate AWS service or database.

The steps assume one AWS account, one application Region (`eu-north-1` in examples), and a custom DNS domain for production. Replace the example Region, names, and domain with your team's values. CloudFront ACM certificates must be requested in `us-east-1`; other resources should use the selected application Region.

## Team map and dependencies

| Member | AWS responsibility | Handoff |
|---|---|---|
| **Person 1 — Network and security foundation** | AWS access coordination, VPC/subnets, routing/endpoints, baseline security groups, and network handoffs. | VPC/subnet IDs, route/endpoint readiness, ALB/ECS/video-Lambda security-group IDs, and approved access model. |
| **Person 2 — Database and application secrets** | Private MySQL RDS, full-schema/migration decision, database/JWT secrets, and first-admin bootstrap. | RDS endpoint/database name, secret ARNs, schema-ready status, and admin bootstrap confirmation. |
| **Person 3 — Application runtime and public entry point** | App ECR image, ECS/Fargate, ALB, application IAM roles, CloudFront website/API/video integration, DNS/TLS, quiz acceptance, and application release. | Public URL, CloudFront distribution, ECS/ALB health, release image tag, and quiz acceptance results. |
| **Person 4 — Video storage and processing** | Private video S3 buckets, video Lambda image/role/network, S3 upload trigger, HLS processing, and video test. | Bucket names/ARNs, video Lambda name, and a passing MP4-to-HLS processing result. |
| **Person 5 — Certificate email and operations** | SES sender/domain, certificate Lambda image/role, certificate storage/email test, and shared AWS monitoring/alarms. | Verified SES sender, certificate Lambda name/ARN, passing PDF/email/QR test, and monitoring links. |

### Execution order

1. Person 1 selects/coordinates the account and Region, creates the shared VPC/network, and supplies security-group/subnet details.
2. Person 2 creates or confirms RDS, reconciles/applies the schema, and creates the database/JWT secrets.
3. Persons 4 and 5 can build their Lambda services in parallel after the Region, network, bucket plan, and shared database are agreed. Person 4 creates the shared video/processed buckets; Person 5 uses the processed bucket's certificate prefix.
4. Person 3 builds the API image and deploys the ECS/ALB/CloudFront stack after receiving resource handoffs. Person 3 creates the CloudFront video behavior using Person 4's bucket/path requirements.
5. Person 2 bootstraps the first admin, Person 3 verifies quiz/API behavior, and Person 5 verifies certificate/email and shared monitoring. Everyone completes the end-to-end test.

Use individual IAM Identity Center accounts and least-privilege permissions. Do not share the AWS root login, long-lived access keys, database passwords, JWT secrets, or private keys. Exchange resource names/ARNs and status, not secret values.

---

## Person 1 — Network and security foundation

### A. Select the account and Region

1. Confirm the AWS account and application Region with the group. Use the same application Region for RDS, ECR, ECS, Secrets Manager, SES, and both Lambda functions.
2. Use IAM Identity Center/individual accounts. Do not use the root account for routine work or share personal access keys.
3. Agree on project resource names and the production DNS domain with Person 3.

### B. Create or confirm the VPC

1. In VPC, create or select a VPC spanning at least two Availability Zones.
2. Create public subnets for the internet-facing ALB and private subnets for ECS, RDS, and the video Lambda.
3. Create and attach an Internet Gateway for public subnets. Give private subnets outbound access through a NAT Gateway or the required VPC endpoints.
4. If using endpoints instead of NAT, plan for S3 Gateway and interface endpoints for ECR API, ECR DKR, CloudWatch Logs, Secrets Manager, and Lambda as needed. Ensure endpoint security groups allow HTTPS from the private workload security groups.
5. Record the VPC ID, subnet IDs, route table IDs, and endpoint/NAT design.

### C. Create baseline security groups

1. Create an ALB security group allowing inbound HTTPS (`443`) from the intended viewer path. If CloudFront is the only public entry, restrict the ALB to the AWS-managed CloudFront origin-facing prefix list where practical.
2. Create an ECS task security group allowing TCP `3001` only from the ALB security group. Do not assign public IPs to ECS tasks.
3. Create a dedicated security group for the video Lambda. It needs outbound database access; Person 2 will request the corresponding RDS inbound rule.
4. Coordinate the resource IDs with Person 2 (RDS) and Person 3 (ALB/ECS). Do not open MySQL or application ports to `0.0.0.0/0`.

### D. Hand off and validate

1. Give Person 2 the VPC ID, private DB subnet IDs, and ECS/video-Lambda security-group IDs.
2. Give Person 3 the public/private subnet IDs, ALB/ECS security-group IDs, and routing/endpoint details.
3. Give Person 4 the VPC/private subnet and video Lambda security-group details.
4. Confirm the network supports the required paths: ALB → ECS, ECS → RDS/AWS APIs, and video Lambda → RDS/S3/Secrets Manager.

**Person 1 handoff:** Region/account, VPC/subnet IDs, security-group IDs, routing/endpoints, and confirmation of private connectivity.

---

## Person 2 — RDS, schema, secrets, and first admin

### A. Create or confirm MySQL RDS

1. Get the VPC/private DB subnets and ECS/video-Lambda security-group IDs from Person 1.
2. In RDS, create a MySQL instance in private subnets with public access disabled.
3. Enable encryption at rest and automated backups. Enable deletion protection for production.
4. Create an RDS security group allowing MySQL TCP `3306` only from the ECS task security group and video Lambda security group. Do not allow `0.0.0.0/0`.
5. Create a database and an application runtime DB user with only the permissions the app requires. Keep administrative/migration access separate where practical.
6. Record the RDS endpoint, port (`3306`), database name, DB subnet group, and RDS security-group ID. Do not send passwords in team chat.

### B. Reconcile and apply the schema

1. Decide whether this is a new Codify database or an existing shared database.
2. Back up any existing database before changing it.
3. Review `sql/schema.sql`. It defines users, courses, lessons, enrollments, quizzes, attempts, progress, and certificates. Video records are stored in `lesson_videos`; the `videos` compatibility view exposes those records under the expected table-list name.
4. If tables already exist, compare columns, data types, indexes, and foreign keys with the code expectations. Prepare and review migrations; do **not** blindly run the full schema or create duplicate shared tables.
5. Connect from an authorized workstation using VPN/SSM/approved private access. Run the schema only against a new empty database, or apply the approved migration against the existing database.
6. Confirm all expected tables and foreign keys exist. Person 3 can specifically verify `quizzes`, `questions`, `question_options`, `quiz_attempts`, and `student_answers`.

### C. Create Secrets Manager secrets

In the application Region, create:

1. `codify/database` as JSON with `username` and `password` keys:

   ```json
   {
     "username": "codify_app",
     "password": "use-a-unique-random-value"
   }
   ```

2. `codify/jwt-secret` as a random secret of at least 32 characters. Keep it stable across all ECS tasks.
3. Save the secret ARNs. Give the database-secret ARN to Persons 3 and 4 and the DB/JWT secret ARNs to Person 3. Never share secret values.

### D. Bootstrap the first admin account

1. Wait until the schema is applied and the ECS application can reach RDS.
2. Ask Person 3 to run an ECS one-off task using the application image with command `node scripts/create-admin.js`.
3. Supply `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, and a strong `BOOTSTRAP_ADMIN_PASSWORD` temporarily through protected task configuration/secrets. Do not commit or publish them.
4. Confirm the script succeeds and sign in once as the admin.
5. Remove the temporary bootstrap secret values immediately. The script refuses to create another admin once an admin exists.
6. Tell the group bootstrap is complete; do not send the password.

**Person 2 handoff:** RDS endpoint/database name, RDS security-group rules, DB/JWT secret ARNs, schema-ready status, and admin bootstrap status.

---

## Person 3 — Application ECR, ECS, ALB, CloudFront, and quiz acceptance

### A. Build and push the application image

Install Docker Desktop and AWS CLI and authenticate with the project account's approved identity. Run in PowerShell from the project root:

```powershell
$region = "eu-north-1"
$accountId = (aws sts get-caller-identity --query Account --output text)
$registry = "$accountId.dkr.ecr.$region.amazonaws.com"

aws ecr create-repository --repository-name codify-api --region $region
aws ecr get-login-password --region $region | docker login --username AWS --password-stdin $registry
docker build -t codify-api .
docker tag codify-api:latest "$registry/codify-api:release-1"
docker push "$registry/codify-api:release-1"
```

Skip repository creation if it already exists. Use unique release tags rather than relying on `latest` in production.

### B. Create ECS IAM roles

1. Create an ECS task execution role and attach `AmazonECSTaskExecutionRolePolicy` for ECR image pulls and CloudWatch log delivery.
2. Add `secretsmanager:GetSecretValue` to the execution role only for the DB/JWT secrets injected into the task definition.
3. Create a separate application task role with only:
   - `s3:PutObject` on `codify-uploads/incoming/*` for presigned uploads.
   - `s3:GetObject` on `codify-uploads/incoming/*` for upload verification (`HeadObject`).
   - `s3:GetObject` on `codify-processed/certificates/*` for authorized certificate downloads.
   - `secretsmanager:GetSecretValue` on `cloudfront-private-key`.
   - `lambda:InvokeFunction` on the certificate-generator function supplied by Person 5.
4. Keep video Lambda and certificate Lambda permissions on their own roles.
5. Use the ECS `awslogs` driver with the execution role for container logs; do not grant broad CloudWatch permissions to the app role.

### C. Create ALB and ECS/Fargate service

1. Get public/private subnet IDs and security-group IDs from Person 1. Get the RDS endpoint, database name, and secret ARNs from Person 2.
2. Request an ACM certificate in the application Region for an origin hostname under the team's domain (for example `origin.example.com`) and validate it in DNS.
3. Create an internet-facing ALB in the public subnets. Configure HTTPS listener `443` with the certificate; configure HTTP `80` to redirect to HTTPS.
4. Create a DNS record for the origin hostname pointing to the ALB (Route 53 alias or the equivalent record at the team's DNS provider).
5. Create an IP target group for HTTP port `3001`. Set health-check path to `/api/ready` and success code `200`.
6. Create an ECS cluster and Fargate task definition using the `codify-api` image. Set container port `3001`, CPU/memory, CloudWatch log group, execution role, and application task role.
7. Add non-secret task environment values:
   - `NODE_ENV=production`
   - `PORT=3001`
   - `DB_HOST=<Person 2 RDS endpoint>`
   - `DB_PORT=3306`
   - `DB_NAME=<Person 2 database name>`
   - `AWS_REGION=<application Region>`
   - `UPLOADS_BUCKET=codify-uploads`
   - `PROCESSED_BUCKET=codify-processed`
   - `CERTIFICATES_BUCKET=codify-processed`
   - `CF_DOMAIN=<public CloudFront hostname used by the site>`
   - `CF_KEY_PAIR_ID=<CloudFront public key ID>`
   - `CF_SECRET_NAME=cloudfront-private-key`
   - `CERTIFICATE_LAMBDA_NAME=<Person 5 certificate Lambda name>`
   - `SES_FROM_EMAIL=<Person 5 verified sender>`
   - `PUBLIC_SITE_URL=https://<public-site-hostname>`
   - `PUBLIC_API_URL=https://<public-site-hostname>`
   - `FRONTEND_ORIGIN=https://<public-site-hostname>`
   - Optional `PROGRESS_WEBHOOK_URL` and `PROGRESS_WEBHOOK_TOKEN` only if a real receiving endpoint is configured
8. Map `DB_USER` and `DB_PASSWORD` from Person 2's `codify/database` JSON secret keys `username` and `password`. Map `JWT_SECRET` from the complete `codify/jwt-secret` value. Never put secrets in plaintext task environment settings.
9. Create the ECS service in private subnets with public IP assignment disabled and attach it to the ALB target group. Start with one task for development; use at least two across AZs for production.
10. Confirm ALB targets are healthy, `/api/health` returns `200`, and `/api/ready` returns `200` after RDS is reachable.

### D. Create CloudFront for the site, API, and private video

Use a single public hostname for the website, API, and HLS playback so the login and CloudFront cookies work on the same host.

1. Create a CloudFront distribution with an ALB origin using the origin hostname and HTTPS.
2. Add an S3 **REST** origin for Person 4's `codify-processed` bucket. Do not use an S3 website endpoint.
3. Create an Origin Access Control and grant the distribution `s3:GetObject` only on `codify-processed/lessons/*`. Keep S3 Block Public Access enabled. Certificates are downloaded through the authenticated API and need not be public through CloudFront.
4. Set the default behavior to the ALB origin and redirect viewers to HTTPS.
5. Allow API methods GET, HEAD, OPTIONS, PUT, POST, PATCH, and DELETE.
6. Disable caching for application/API responses. Forward the `codify_token` cookie, query strings, and required viewer headers including `Authorization`, `Content-Type`, and `Origin` to the ALB.
7. Add a `/lessons/*` behavior for the S3 origin. Allow GET/HEAD, use a cache policy suitable for HLS, and require a trusted CloudFront key group for signed access.
8. Do not forward the `codify_token` login cookie to the S3 origin; CloudFront evaluates its signed cookies itself.
9. Generate an RSA 2048-bit key pair on a trusted machine, add the public key in CloudFront, and create a key group containing it. Keep the private key out of Git and delete local copies after securely storing it.
10. Make the key group trusted on `/lessons/*`.
11. Store the matching private key in Secrets Manager as `cloudfront-private-key`. Give the secret ARN to the ECS configuration; the application task role needs `secretsmanager:GetSecretValue` on this secret.
12. Set `CF_KEY_PAIR_ID` to the CloudFront public key ID. Set `CF_DOMAIN` to the exact public hostname used in the playback URL and cookie exchange (CloudFront default hostname or the site's custom alias), without `https://`.
13. Ask Person 4 to test the signed-cookie video flow after the distribution is deployed.

### E. Configure public site hostname and TLS

1. Request/validate an ACM certificate in `us-east-1` for the public site hostname.
2. Add that hostname as a CloudFront alternate domain name and attach the certificate to the distribution.
3. Add a DNS alias (Route 53 or the team's DNS provider) from the public hostname to the CloudFront distribution.
4. Keep the site/API/playback hostname consistent with `CF_DOMAIN`; a mismatch can prevent signed cookies from being sent to the HLS host.
5. Update `PUBLIC_SITE_URL`, `PUBLIC_API_URL`, and `FRONTEND_ORIGIN` to the final `https://` site origin. Redeploy ECS with the final values.
6. Wait until CloudFront reports **Deployed** before testing.

### F. Verify quiz and application behavior

1. Get schema-ready confirmation from Person 2. Confirm quiz tables exist: `quizzes`, `questions`, `question_options`, `quiz_attempts`, and `student_answers`.
2. Ask Person 2 to run the admin bootstrap. Create a test instructor/student through the UI.
3. Create and publish a course, lesson, and timed quiz with multiple-choice and true/false questions.
4. Start an attempt as the test student. Confirm correct-answer markers are not exposed before submission.
5. Submit answers and confirm server-side scoring, pass/fail, attempt limits, answer review, and course progress.
6. Confirm a student cannot access another student's results and an unrelated instructor cannot see the class results.
7. Report schema or API defects to the code owner; do not make unreviewed changes to a shared production DB.

**Person 3 handoff:** ECR image tag, ECS/ALB health, CloudFront distribution ID/hostname, public URL, and quiz acceptance results.

---

## Person 4 — Video S3 buckets, processing Lambda, and upload trigger

### A. Create private video buckets

1. Create or reuse `codify-uploads` for original MP4 files and `codify-processed` for HLS output and certificates.
2. Enable all S3 Block Public Access settings and default encryption. Do not enable public-read ACLs or website hosting.
3. Keep uploads under `incoming/` and HLS output under `lessons/<lessonId>/`.
4. Add CORS to `codify-uploads` allowing the exact public website origin Person 3 will provide. Allow `PUT` and the `Content-Type` request header; expose `ETag` if needed.
5. Do not add event notifications to `codify-processed`.
6. Give bucket names and ARNs to Persons 3 and 5. Coordinate use of the `certificates/` prefix with Person 5.

### B. Build and push the video Lambda image

Use Docker Desktop and AWS CLI credentials authorized for ECR. If Person 3 manages ECR access, request creation of the repository and push permissions.

```powershell
$region = "eu-north-1"
$accountId = (aws sts get-caller-identity --query Account --output text)
$registry = "$accountId.dkr.ecr.$region.amazonaws.com"

aws ecr create-repository --repository-name codify-video-processor --region $region
aws ecr get-login-password --region $region | docker login --username AWS --password-stdin $registry
Push-Location lambda
docker build -t codify-video-processor .
Pop-Location
docker tag codify-video-processor:latest "$registry/codify-video-processor:release-1"
docker push "$registry/codify-video-processor:release-1"
```

Skip `create-repository` if the repository already exists. Use unique release tags for production.

### C. Create the Lambda role and function

1. Create an execution role trusted by `lambda.amazonaws.com`. Attach CloudWatch Logs and Lambda VPC access permissions.
2. Add only:
   - `s3:GetObject` on `codify-uploads/incoming/*`
   - `s3:PutObject` on `codify-processed/lessons/*`
   - `secretsmanager:GetSecretValue` on Person 2's database-secret ARN
3. Create Lambda `codify-video-processor` from the pushed image with `x86_64` architecture.
4. Start with memory `4096 MB`, timeout `15 minutes`, and ephemeral storage `10 GB`; adjust after measuring representative uploads.
5. Set:
   - `UPLOADS_BUCKET=codify-uploads`
   - `PROCESSED_BUCKET=codify-processed`
   - `DB_HOST=<Person 2 RDS endpoint>`
   - `DB_PORT=3306`
   - `DB_NAME=<Person 2 database name>`
   - `DB_SECRET_ARN=<Person 2 database secret ARN>`
6. Attach the Lambda to the project's private subnets and the video Lambda security group from Person 1. Ask Person 2 to allow that group to connect to RDS TCP `3306`.
7. Ensure the Lambda can reach S3 (S3 Gateway endpoint) and Secrets Manager (interface endpoint or NAT). Check endpoint policies and route tables.

### D. Add S3 trigger and test transcoding

1. In `codify-uploads` → **Properties** → **Event notifications**, add an `ObjectCreated` event.
2. Set prefix `incoming/` and suffix `.mp4`; choose `codify-video-processor` as destination.
3. Confirm S3 has permission to invoke the Lambda.
4. Use the application's upload flow to submit a test MP4. The API creates the video database row when it returns the upload URL.
5. Check the Lambda CloudWatch logs. Confirm `master.m3u8` and quality renditions appear under `codify-processed/lessons/<lessonId>/`.
6. Confirm the database status reaches `ready`. In a test environment, verify a processing error is logged and sets status to `failed`.

### E. Coordinate CloudFront video delivery

1. Send Person 3 the S3 REST origin bucket name, `lessons/*` path, and the requirement for signed CloudFront cookies.
2. After Person 3 deploys CloudFront, test playback as an enrolled student and verify an unenrolled user cannot fetch the HLS files.
3. Confirm quality selection, speed control, and playback resume in the deployed client.

**Person 4 handoff:** S3 bucket names/ARNs, Lambda name, event-notification status, and passing MP4-to-HLS test details.

---

## Person 5 — SES, certificates, and shared AWS operations

### A. Verify SES sender identity

1. In the application Region, open Amazon SES and verify the sender email address or domain.
2. For a domain, publish the SES verification and DKIM DNS records. Coordinate DNS changes with Person 3/domain owner.
3. Check SES account status. In the sandbox, recipients must be verified; request production access before emailing general students.
4. Send a test message from the verified sender to a verified test recipient.
5. Save the sender identity for `SES_FROM_EMAIL`; tell Person 3 the value and whether SES is sandbox or production.

### B. Build and push the certificate Lambda image

Use Docker Desktop and AWS CLI credentials authorized for ECR. Coordinate repository creation with Person 3 if ECR permissions are centralized.

```powershell
$region = "eu-north-1"
$accountId = (aws sts get-caller-identity --query Account --output text)
$registry = "$accountId.dkr.ecr.$region.amazonaws.com"

aws ecr create-repository --repository-name codify-certificate-generator --region $region
aws ecr get-login-password --region $region | docker login --username AWS --password-stdin $registry
Push-Location lambda/certificate
docker build -t codify-certificate-generator .
Pop-Location
docker tag codify-certificate-generator:latest "$registry/codify-certificate-generator:release-1"
docker push "$registry/codify-certificate-generator:release-1"
```

Skip repository creation if it exists. Use unique release tags for production.

### C. Create certificate Lambda role and function

1. Create a role trusted by `lambda.amazonaws.com` with CloudWatch Logs permissions.
2. Grant only `s3:PutObject` on `codify-processed/certificates/*` and `ses:SendEmail` scoped to the verified SES identity.
3. Create Lambda `codify-certificate-generator` from the pushed image, in the application Region, with `x86_64` architecture.
4. Set timeout to 1 minute and memory to at least `512 MB`.
5. Set `CERTIFICATES_BUCKET=codify-processed`, `SES_FROM_EMAIL=<verified identity>`, and `AWS_REGION=<application Region>`.
6. Do not attach this Lambda to the VPC; it does not need RDS access.
7. Test with sample student/course details and a test verification URL. Confirm a PDF is stored at `certificates/<studentId>/<certificateCode>.pdf`, the QR links to the verification page, and SES delivers the email.

### D. Connect the certificate service to the application

1. Give Person 3 the Lambda name/ARN, SES sender, bucket/prefix, and successful test result.
2. Person 3 adds `CERTIFICATE_LAMBDA_NAME` and `SES_FROM_EMAIL` to ECS configuration and grants the ECS task role `lambda:InvokeFunction` on this Lambda.
3. Person 3 also grants the ECS task role `s3:GetObject` only on `codify-processed/certificates/*` for authenticated downloads.
4. After the application is live, complete a test course. Confirm certificate creation, private storage, email, authenticated download, and QR verification.

### E. Set up AWS monitoring and operations

1. Coordinate with Person 3 to identify the ECS log group and ALB/ECS metrics.
2. Create CloudWatch alarms for unhealthy ALB targets, elevated ALB 5xx errors, ECS task failures, video Lambda errors/throttles, and certificate Lambda errors/throttles.
3. Create a dashboard showing app/ALB health and both Lambda error counts. Give the team read-only access.
4. Confirm SES delivery/bounce metrics are visible and monitor them after certificate testing.
5. Document alarm names, dashboard name, and on-call contact/escalation plan for the team.

**Person 5 handoff:** SES sender/status, certificate Lambda name/ARN, passing PDF/email/QR test, and CloudWatch dashboard/alarm names.

---

## Whole-team final AWS acceptance test

Use test accounts and non-sensitive course content:

1. Open the public HTTPS site. Confirm `/api/health` returns `200` and `/api/ready` returns `200`.
2. Register a student and sign in. Confirm session cookies are HttpOnly and Secure in production.
3. Sign in as the bootstrapped admin and create an instructor. Confirm public registration cannot create an instructor/admin.
4. As the instructor, create and publish a course with lessons.
5. Upload a test MP4. Confirm S3 upload, Lambda invocation, HLS rendition creation, and video status `ready`.
6. Enroll a student. Confirm the enrolled student can play the video, change quality/speed, and resume; confirm an unenrolled user cannot retrieve private HLS files.
7. Create and publish a timed quiz. Confirm answer keys are hidden before submission, attempt limits and timing are enforced, grading is correct, and instructor results are restricted to the course owner/admin.
8. Complete the lesson and pass the published quiz. Confirm course progress reaches 100%.
9. Confirm a certificate PDF is stored in the private S3 certificates prefix, SES sends the email, authenticated download works, and QR verification succeeds.
10. Review CloudWatch logs and alarms. Record failures without including passwords, tokens, private keys, or student personal data.

## Operational reminders

- Never run `sql/schema.sql` against a pre-existing shared database without a backup and approved schema reconciliation.
- Never make RDS or either S3 bucket public.
- Use IAM roles and Secrets Manager instead of access keys or plaintext credentials.
- Keep S3 upload CORS restricted to the actual website origin.
- Monitor costs for RDS, NAT/VPC endpoints, CloudFront transfer, Lambda duration, and S3 storage.
- Rotate DB/JWT/CloudFront secrets deliberately and redeploy affected services. Do not rotate a shared JWT secret without planning for existing sessions to expire.
