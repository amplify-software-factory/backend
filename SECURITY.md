# Security

## Reporting a vulnerability

Do not open a public issue. Report privately through GitHub's private vulnerability reporting on this repository
(the Security tab, "Report a vulnerability"). We acknowledge each report and tell you what happens next. We do not
publish details before a fix is deployed.

## What is in scope

- Cognito user pool and identity pool: sign-in, groups, the staff audiences.
- The GraphQL API: AppSync with the user pool as its default authorization. Every write goes through a Lambda that
  takes the caller from the token. Some models are reachable only by IAM or by a Lambda.
- Storage: the S3 bucket behind the CDN. Private documents are readable and writable by their owner and readable by staff;
  profile images are readable through the CDN (`amplify/storage`).
- The Stripe webhook, which is verified by signature.
- The Lambdas and their IAM grants (`amplify/config`).

## Controls and where they live

- Operation authorization: `amplify/data/operations/*.ts` and `amplify/functions/shared/serve-route.ts`.
- Staff audiences: `amplify/data/staff-audiences.ts`.
- Read rules: `amplify/data/__tests__/identity-org-read-rules.test.ts`, and `pnpm smoke access` against a deployed
  backend.
- Data protection on prod: `amplify/config/data-protection-config.ts`.
- Secrets: Amplify branch secrets and SSM, set by `scripts/secrets/`. Never in code or in `.env`.
- Secret scanning: betterleaks in lefthook on each commit, and over the full history in CI (`.betterleaks.toml`).
- Logs carry ids, never personal data (backend §7.4).

## For contributors

- Never commit `.env` or any credential. Use the secrets mechanism above.
- A suspected leak: revoke the credential first, then tell the maintainer.
- A change to a betterleaks allowlist needs a maintainer's approval.
