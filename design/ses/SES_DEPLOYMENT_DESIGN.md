# Trường Học Trực Tuyến — AWS SES integration design

**Version:** 1.0 · 2026-12-06  
**Status:** Infrastructure facts confirmed by project owner; application code and filesystem have NOT been inspected.  
**Purpose:** This is the non-secret deployment contract for Codex. Do not put AWS credentials in this document or Git.

## 1. Known configuration and readiness

| Item | Value / state |
|---|---|
| SES Region | `ap-southeast-1` (Singapore) |
| Verified SES domain identity | `lophoctructuyen.com.vn` |
| SES DKIM | `Successful`, signatures enabled |
| SES sandbox | Exited; AWS approval email says production access effective immediately in Singapore |
| Desired sender | `no-reply@lophoctructuyen.com.vn` (a mailbox is NOT required to send) |
| IAM user | `truonghoc-ses-mailer` |
| IAM policy | `TruongHoc-SES-SendOnly`, attached to user; **inspect JSON before asserting exact effective privileges** |
| IAM access key | An active key exists; owner states both ID and secret were recovered. Do NOT create/rotate automatically. |
| Ubuntu VM (planned LAN) | `172.20.0.2`, confirm on host |
| Public server IP (project plan) | `103.116.104.4`, not necessary for outbound SES HTTPS API |
| Backend (planned) | Node.js + PM2, port `8601` |
| Frontend (planned) | port `8602`; do NOT expose SES credentials to the browser |
| Existing server | Nginx, Node.js 20.20.0, npm 10.8.2, PM2 7.0.3; existing unrelated apps/services must remain untouched |
| Existing PostgreSQL | Port `8507`, database `scoreboard` (unrelated) |
| SES pricing | À la carte switch was discussed, **not confirmed**. Verify in SES console; don't silently change pricing or enable addons. |
| SES quota | Production enabled, actual quota/rate not confirmed. |

## 2. Security and ownership boundaries

1. Only server-side backend/worker calls SES using the AWS SDK (HTTPS outbound 443). No SMTP server and no new inbound/NAT port required.
2. Keep secrets out of `README`, source code, git history, logs, client bundles and screenshots. Never ask Codex to print secret values.
3. On Ubuntu, inject secrets from a protected runtime environment file or an existing secrets provider. File should be owned by the backend runtime account, mode `0600`; parent directory non-public. Avoid putting secrets under any Nginx document root.
4. Don't make changes to the existing HBSF apps, Nginx sites, PM2 process list, database `scoreboard`, OPNsense or Proxmox to integrate SES.
5. Use the existing IAM user and existing key **if safe and available**. No privileged root AWS credentials in app. Verify the policy allows only required send operations; once validated, scope to SES identity and FromAddress.
6. Sender display name: `Trường Học Trực Tuyến`; From email `no-reply@lophoctructuyen.com.vn`. `Reply-To` should point to an actual monitored inbox if replies/support are expected. No mailbox exists automatically for `no-reply@`.
7. No unrequested real email sends, migrations, production deployments, commits or pushes. Always require owner approval for a real-email test and identify its recipient.

## 3. Target application behavior

Recommended initial implementation: AWS SDK for JavaScript v3 (`@aws-sdk/client-ses` with `SESClient` and `SendEmailCommand`) behind a single `EmailService` interface. Use the SDK default credential provider chain; do not embed keys in the SES client constructor. The host environment must contain credentials.

Minimum API (adapt to actual repository conventions):

- `sendEmail({ to, subject, text, html, category, idempotencyKey? })` accepts recipients only after authorization/validation.
- Transactional categories: verification, password reset, important account/security notices; assignments and results only when appropriate preferences/consent are configured.
- Sanitize/escape template data, validate email addresses, set UTF-8; use approved templates, never put reset tokens or passwords in logs.
- Limit daily sending and per-user/per-recipient sending; handle transient errors with bounded exponential backoff; avoid unsafe duplicate retries.
- Log message ID, correlation ID, event category, status/error class, timestamp. Avoid logging credentials, full tokens, student data or complete bodies.
- The SES SDK response `MessageId` means SES accepted the request, **not** that the recipient received it.
- Test negative cases: missing config, invalid credentials, unverified sender, throttling and invalid recipients; unit tests should mock AWS SDK and never send real email.

## 4. Environment contract

Use the names below unless the application already has an established naming standard:

```dotenv
AWS_REGION=ap-southeast-1
AWS_ACCESS_KEY_ID=<set-in-runtime-only>
AWS_SECRET_ACCESS_KEY=<set-in-runtime-only>
SES_FROM_EMAIL=no-reply@lophoctructuyen.com.vn
SES_FROM_NAME=Trường Học Trực Tuyến
SES_REPLY_TO_EMAIL=<optional-monitored-inbox>
SES_EMAIL_ENABLED=false
SES_DRY_RUN=true
SES_DAILY_SEND_LIMIT=100
```

A separate committed `.env.example` is provided, with empty credential placeholders. A local `.env` or systemd/PM2 environment must **never** be committed. The values here are a contract, not a request to create new keys.

For initial rollout: keep `SES_EMAIL_ENABLED=false` and `SES_DRY_RUN=true` until the owner specifically approves sending tests. The exact semantics of these flags need to be implemented and tested in the app.

## 5. Backend integration workflow for Codex

1. **READ-ONLY audit:** inspect actual repo layout, backend framework, config loading, existing mail service, PM2 deployment, lint/test scripts, git status. Record findings; do not assume `backend/` exists.
2. **Design fit:** reuse existing dependency injection, logging, queues and templates when available. If no mail abstraction exists, introduce a small adapter and interface without rewriting authentication or gradebook flows.
3. **Implement feature gate and credentials:** SDK credentials via default provider chain and runtime env. Fail clearly on missing configuration when sending is enabled, but startup must not break existing unrelated features when disabled.
4. **Implement SES adapter, templates and errors** plus bounded backoff and request-level anti-abuse controls; don't expose provider exceptions or internal details to clients.
5. **Tests:** mock calls, assert From address and Region, confirm disabled/dry-run no-send, no secret in logs, avoid real external calls during test suite.
6. **Documentation:** update runbook with deployment path, exact env keys, PM2 reload guidance for actual process, and rollback behavior.
7. **Validate locally** using project-provided tests. Never perform real email send until owner approves a single controlled recipient.
8. **Report:** exact files changed, tests and results, pending AWS checks, security notes, migration impact (including `NONE`), and rollout checklist. Do not commit, push, merge, deploy or restart an unrelated process without explicit authorization.

## 6. AWS production readiness and operations

- Check SES Account dashboard for actual sending limits/rate and current pricing plan before live activation. IAM authorization alone doesn't enforce cost budget.
- Set up SES event feedback for **bounce** and **complaint** using a dedicated event destination (e.g. SNS via configuration set); establish a reachable/monitored operational destination. Because `no-reply@` has no inbox, don't rely on default feedback emails there. A new SNS/CloudWatch resource may incur costs and needs separate owner approval and separate IAM permissions for infrastructure provisioning.
- Configure domain DMARC and consider SPF/custom MAIL FROM as appropriate; DKIM is already verified. DNS changes must be reviewed separately, preserving existing website A/CNAME/MX records.
- Maintain suppression/opt-out logic for nonessential notifications, treat hard bounces as non-deliverable, monitor complaints and sending reputation.
- Set AWS Budgets/alerts for SES; budgets notify, not hard-stop spending.
- For end-to-end sending test: choose one recipient controlled by owner, check mail headers and authentication, record SES MessageId, check Spam and optionally delivery events.

## 7. Alternatives and decision

1. **AWS SDK v3 over HTTPS (recommended):** no SMTP credentials, uses existing IAM access keys, suitable for Node.js/PM2, explicit provider adapter.
2. **SES SMTP + Nodemailer:** valid if application already uses Nodemailer/SMTP, but requires SMTP credentials, not automatically the same as AWS secret access key; additional management.
3. **Transactional email provider abstraction:** useful for future portability, but do not over-engineer an entire multi-provider system in the first phase.

**Main risks:** lost/leaked long-lived keys; credentials shipped to frontend; send loops and cost; bounces/complaints not handled; SES throttling; unexpected changes to existing PM2 apps; mistaken assumption that SES accept equals delivered.

## 8. References

- AWS SDK v3 sending: https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/ses-examples-sending-email.html
- IAM security credentials: https://docs.aws.amazon.com/IAM/latest/UserGuide/security-creds-programmatic-access.html
- SES event publishing: https://docs.aws.amazon.com/ses/latest/dg/monitor-using-event-publishing.html
- SES bounce/complaint notifications: https://docs.aws.amazon.com/ses/latest/dg/monitor-sending-activity-using-notifications.html
