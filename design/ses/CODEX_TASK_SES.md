# Codex task — SES integration for Trường Học Trực Tuyến

**Prompt length:** Long · **Execution:** phased/read-only audit first; no time estimate or asynchronous promise.

Read `SES_DEPLOYMENT_DESIGN.md` and `.env.ses.example` as the implementation contract. The actual repository and running server are not represented by those files, so **verify all paths and scripts first**.

## Phase 1: Read-only survey and plan
1. Inspect repository structure, package manifests, config loading, existing email support, test tools, PM2 configuration, documentation and `git status`. Do not print secrets or load/dump secret values.
2. Identify the real backend path, runtime process name, current configuration convention and how auth flows can call mail service.
3. Report implementation plan, alternative choices and why one is safest, exact files to modify, backward compatibility, test coverage, migration impact including `NONE`, operational risk and rollback plan.
4. If an incompatibility or risky change to code already approved is discovered, stop and request owner approval. Do not alter unrelated systems.

## Phase 2: Implement only after owner approves Phase 1 plan
1. Introduce a minimal SES adapter using AWS SDK v3 and existing architecture, reading runtime credentials via the default AWS credential provider chain.
2. Use configurable From name/email, flag `SES_EMAIL_ENABLED=false` and `SES_DRY_RUN=true` by default; no real send unless explicitly enabled and owner approves a named test recipient.
3. Make reusable transactional templates for email verification and password reset only when their flows exist; don't invent endpoints or email data models.
4. Add unit tests mocking SES, including authorization, validation, failure/retry, no-send by default, no secret logging.
5. Run applicable tests. Do not commit, push, deploy, change DNS/IAM, edit production DB, run migrations, restart PM2 or send live mail without explicit permission.
6. Hand over changed file list, build/test results, security checks, any migration file names and migration impact (`NONE` if none), manual deployment steps and rollback.

Existing services must be protected: old Node services ports 8505/8506, PostgreSQL port 8507 with database `scoreboard`, Nginx, and other PM2 processes. New application planned backend on 8601, frontend on 8602. No inbound NAT rule is needed for AWS SES HTTPS API calls.
