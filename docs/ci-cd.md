# GitHub Actions deployment setup

The workflow in `.github/workflows/ci-cd.yml` runs tests and builds the Docker image for pushes and pull requests to `main`. It deploys only on a push to `main` when `AWS_ROLE_TO_ASSUME` is configured.

## GitHub repository variables

Add these under **Settings → Secrets and variables → Actions → Variables**:

| Variable | Value |
| --- | --- |
| `AWS_ROLE_TO_ASSUME` | ARN of the GitHub Actions deployment role |
| `AWS_REGION` | AWS Region containing the ECS and ECR resources |
| `ECR_REPOSITORY` | ECR repository name for the API image |
| `ECS_CLUSTER` | ECS cluster name |
| `ECS_SERVICE` | ECS service name |
| `ECS_TASK_DEFINITION_FAMILY` | Existing task-definition family |
| `ECS_CONTAINER_NAME` | Application container name in that task definition |

The workflow fetches the currently active task definition, changes only the application image to the commit SHA tag, registers a revision, updates the service, and waits for ECS stability. It does not store or replace task environment variables and secrets.

## AWS OIDC role

Create or reuse an IAM OIDC provider for `token.actions.githubusercontent.com` with audience `sts.amazonaws.com`. Restrict the role trust policy to this repository's `main` branch:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:RuqayahAmro/codify:ref:refs/heads/main"
      }
    }
  }]
}
```

Attach a least-privilege policy that allows:

- ECR authorization and image upload actions only on the API repository (except `ecr:GetAuthorizationToken`, which requires `Resource: "*"`)
- `ecs:DescribeTaskDefinition` and `ecs:RegisterTaskDefinition` for the API task-definition family
- `ecs:DescribeServices` and `ecs:UpdateService` for the target ECS service
- `iam:PassRole` only for the ECS task and execution roles, conditioned on `iam:PassedToService = ecs-tasks.amazonaws.com`

Do not grant account-wide administrator access. The workflow's deployment job remains skipped until the role ARN and required variables are configured.
