# Codify project report

**Status checked:** 9 December 2026
**Project URL:** https://d10ji2ui0zh3x8.cloudfront.net

## Executive summary

Codify is an e-learning web application deployed behind CloudFront with a Node.js/Express API, MySQL, private video storage, and AWS Lambda integrations. The public health and readiness endpoints currently respond successfully. A bounded endpoint test also passed, but there is not yet evidence that ECS scales under load or that production alarms are configured and working.

This report distinguishes direct checks from the deployment description and local configuration. Live AWS resource settings could not be inspected because AWS CLI is unavailable in the current environment.

## Architecture

```mermaid
flowchart LR
  Student[Students and instructors] -->|HTTPS| CF[CloudFront]
  CF -->|Web and API| ALB[Application Load Balancer]
  ALB --> ECS[ECS Fargate: Express API]
  CF -->|Signed-cookie HLS access| HLS[S3 processed media]
  ECS -->|TLS| DB[(RDS MySQL)]
  Student -->|Presigned upload| UP[S3 upload bucket]
  UP -->|Object-created event| Video[Video processing Lambda]
  Video --> HLS
  ECS -->|Invoke| Cert[Certificate Lambda]
  Cert --> HLS
  Cert --> SES[SES email]
  ECS --> Secrets[Secrets Manager]
  ECS --> Logs[CloudWatch logs and metrics]
  Video --> Logs
  Cert --> Logs
  GH[GitHub Actions] -->|OIDC, once configured| ECR[ECR image]
  ECR --> ECS
```

The intended traffic path uses public HTTPS at CloudFront, a load balancer for API traffic, private ECS tasks and RDS, private S3 objects, and Lambda for video and certificate processing. The current report/configuration indicates a CloudFront-to-ALB HTTP origin hop; this needs to be changed to HTTPS and verified in AWS before claiming end-to-end TLS.

## Service and deployment model

- **Cloud model:** AWS public cloud.
- **Service model:** managed platform services (ECS Fargate, RDS, S3, CloudFront, ALB, Secrets Manager, CloudWatch, and SES) plus serverless Lambda functions.
- **Deployment:** container image in ECR, deployed as an ECS Fargate service; Lambda functions handle video processing and certificate generation.
- **Automation:** A GitHub Actions workflow has been added to test the project and build the API image. Its first run is pending. An optional deployment job uses GitHub OIDC and is intentionally skipped until an appropriately scoped AWS role and repository variables are configured.

## Requirement verification

| # | Requirement | Current result | Evidence / remaining work |
|---|---|---|---|
| 1 | Live deployment and public URL | **Verified now** | `GET /api/health` returned `200 {"ok":true}` and `GET /api/ready` returned `200 {"ok":true,"database":"ready"}` during this check. |
| 2 | At least three cloud services | **Likely, not independently verified** | The deployment description and local configuration identify ECS/Fargate, RDS, S3, CloudFront, ALB, Lambda, Secrets Manager, SES, and CloudWatch. AWS inventory was not available to confirm each resource is active. |
| 3 | Security | **Partial** | Source uses bcrypt password hashing, JWTs in HttpOnly cookies, and Secure cookies in production. Database TLS previously disabled certificate verification; the source has now been changed to verify the server certificate. The running service must be redeployed for that change to take effect. At-rest encryption, IAM scope, and CloudFront-to-ALB HTTPS remain unverified; the origin hop is reported as HTTP. |
| 4 | Scalability with load-test evidence | **Partial** | A 60-second test with 10 concurrent virtual users sent 3,346 requests to `/api/health`: 3,346 succeeded, 0 failed; p50 153 ms, p95 309 ms, max 1,198 ms. This endpoint test does **not** prove ECS scale-out. ECS auto scaling and CloudWatch task/CPU evidence are still needed. |
| 5 | Monitoring dashboard and working alert | **Not verified** | No AWS console/CLI evidence was available for a dashboard, alarm, notification subscription, or a delivered alert. |
| 6 | Automation (CI/CD or IaC) | **CI configured; CD pending** | GitHub Actions is configured to run tests and a Docker build; its first run is pending. The deployment job requires a branch-restricted OIDC role and repository variables; the AWS role has not been created or tested. |
| 7 | Project report | **Draft complete** | This report includes the architecture, service/deployment model, requirement evidence, and a planning cost estimate below. Update it with AWS console evidence before final submission. |

## Security notes

- Production browser sessions use HttpOnly, SameSite cookies and set `Secure` when `NODE_ENV=production`.
- Passwords are hashed with bcrypt; public registration creates student accounts.
- `DB_SSL=true` now verifies the RDS server certificate. Set `DB_SSL_CA` to a trusted CA bundle when the runtime trust store does not contain the database CA. Redeploy and verify the live connection after this source change.
- Configure the CloudFront origin protocol policy and ALB listener for HTTPS; the reported HTTP origin connection does not provide TLS on that hop.
- Confirm RDS storage encryption, S3 default encryption and Block Public Access, and scoped IAM roles in the AWS account. These settings cannot be inferred from application code.
- The deployment-specific AWS files containing account and resource identifiers are excluded from this public repository.

## Planning cost estimate

The following is a **rough low-traffic planning range**, not an AWS bill or a quote. It assumes eu-north-1, one continuously running 0.5-vCPU/1-GiB ECS task, one small single-AZ MySQL instance with about 20 GiB storage, one NAT Gateway, one ALB at low LCU usage, 50 GiB of S3 Standard storage, and modest CloudFront/log/Lambda usage:

| Service | Indicative monthly range (USD) |
|---|---:|
| ECS Fargate (one task, 730 hours) | $18–$30 |
| NAT Gateway, before data processing | $33–$40 |
| Application Load Balancer, low usage | $20–$35 |
| RDS MySQL, small single-AZ instance and storage | $20–$50 |
| CloudFront, S3, logs, Lambda, and low request volume | $5–$30 |
| **Illustrative total** | **$96–$185/month** |

Keeping four 0.5-vCPU/1-GiB tasks running all month instead of one would add roughly three task-months to the Fargate line. Actual cost can be materially higher with multi-AZ RDS, NAT data processing, video transcoding, CloudFront egress, storage growth, backups, or higher request volume. Replace this range with an AWS Pricing Calculator estimate using the actual DB class, traffic, storage, and Lambda duration before treating it as a budget.

Pricing references: [AWS Fargate](https://aws.amazon.com/fargate/pricing/), [RDS for MySQL](https://aws.amazon.com/rds/mysql/pricing/), [VPC/NAT Gateway](https://aws.amazon.com/vpc/pricing/), [Elastic Load Balancing](https://aws.amazon.com/elasticloadbalancing/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/), and [S3](https://aws.amazon.com/s3/pricing/).

## Evidence still needed for final sign-off

1. AWS resource inventory confirming ECS, RDS, S3, CloudFront, ALB, Lambdas, and Secrets Manager are active.
2. Screenshots or configuration output proving RDS and S3 encryption at rest, restricted public access, scoped IAM, and HTTPS from CloudFront to ALB.
3. ECS service auto-scaling configuration and CloudWatch CPU/task-count evidence during a representative load test.
4. CloudWatch dashboard and alarm configuration plus a confirmed notification (without stopping a production task).
5. A successful GitHub Actions deployment after the OIDC role and variables are configured.
6. AWS Pricing Calculator export using actual deployed resource sizes and expected monthly traffic.
