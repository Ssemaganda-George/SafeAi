# PearlAI: AI Judgment Platform (Next.js + Supabase)

Rubric-first AI-judgment assessment. Individuals and organisations define a rubric, people take
scenario trials scored against it, and passing earns a publicly verifiable certificate.

## What is in the MVP
- Email sign-in (magic link or code) through Supabase Auth
- Individuals (personal org), businesses and government bodies; one person can belong to many orgs
- AI-drafted rubric (optional) with review, editable weights/policies, and an immutable published version
- Invites by link, locked until a rubric is published
- Trial loop: flag flawed claims, choose Trust/Verify/Override, explain why
- Scoring: answer-key detection + decision (deterministic), optional AI-graded reasoning with evidence checks,
  two passes, and automatic flagging for human review
- Certificates with public verification page; team dashboard with per-skill averages
- Postgres row-level security for tenant isolation

## Not in the MVP (on purpose)
- Consultant marketplace (see the earlier schema; add after the pilot)
- Payments (invoice pilot organisations manually first)
- Email delivery of invites (the admin copies the invite link), phone OTP, admin console
- Review-queue screen: scores flagged `needs_review` stay on the attempt until you resolve them in the Supabase dashboard
- A "problem framing" scenario type: that skill is not assessed yet. Passing requires at least 60% of the rubric weight to have been assessed.

## Setup
1. Create a Supabase project.
2. SQL Editor: run `supabase/migrations/0001_init.sql`, `0002_team_invites.sql`, `0003_survey_deadlines.sql`, `0004_proctoring.sql`, `0005_invite_email.sql` in order, then `supabase/seed.sql`
   (or use the Supabase CLI: `supabase db push`).
3. Authentication > URL Configuration: set Site URL and add `http://localhost:3000/auth/callback`
   (and your production URL) to the redirect URLs.
4. Authentication > Email Templates > Magic Link: include `{{ .Token }}` in the body so people can type a code
   when the link opens on a different device.
5. `cp .env.example .env.local` and fill in Supabase and AI settings. For the default Gemma setup, set `GEMINI_API_KEY`, `GEMINI_MODEL`, and optionally `AI_PROVIDER=gemini`. To switch to Anthropic, set `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, and `AI_PROVIDER=anthropic`. Restart the app after changing providers.
6. `npm install && npm run dev`, then open http://localhost:3000.

## First run
Sign in > onboarding > describe your work > review the rubric > publish > take a trial.
Then create a second account in another browser to test invites.

## How tenant isolation works
- Reads and rubric writes use the signed-in user's session, so Postgres RLS applies (policies key on `auth.uid()` and `memberships`).
- Scoring, attempts, responses and certificates are written server-side with the service-role key, after ownership checks in code.
  Learners cannot write or alter scores.
- `scenarios` has RLS enabled with no policies, so the answer key is never readable by clients. The server serves scenarios without it.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser.

## Before you trust it with real data
- Isolation tests: with two accounts in two organisations, confirm each can read none of the other's rubrics, attempts, responses or certificates.
- Calibrate the grader: have 2-3 people score ~50 sample responses and compare with the AI before relying on reasoning scores.
- Have a domain expert review every scenario in `seed.sql`; they are samples.
- Finalising an attempt runs the AI grader inside the request. On serverless hosts with short time limits, move it to a background job.
- Employee results are personal data: decide who may see individual scores, retention, and consent, and check Uganda's Data Protection and Privacy Act obligations with a lawyer.

## Proctoring (camera + screen recording, auto-lock)

Invites to team members have a "Require camera and screen recording" option (on by default). Those learners must:
accept a consent screen, turn on the camera, and share their ENTIRE screen before the survey appears.
The session is recorded in 20-second chunks to a private Supabase Storage bucket (`proctoring`).

A session locks automatically, with a recorded reason, when the learner: switches tab or window, turns off the camera or
screen share, presses a screenshot shortcut, prints, shows a phone or a second person on camera, or is absent from view
for several seconds. Managers see locked sessions at the top of the Team page, review the reason, a camera still, the
recordings and the timeline, then unlock (note required) or end the attempt with a score of 0.
Answers are accepted by the server only from an unlocked session with a heartbeat in the last 60 seconds.

### What this can and cannot do (be honest with customers)
- Browser proctoring is a deterrent and evidence trail, not security. A determined person can use a second device,
  a phone filming the screen from outside the webcam's view, a capture card, or a virtual machine.
- Screenshots cannot be detected reliably by any website. Only common keyboard shortcuts and the focus change that
  snipping tools cause are caught. Phone-screenshots or external cameras are not detected.
- Phone and extra-person detection looks only at what the webcam sees and will have false positives and misses.
  It runs on the learner's device with a small model (downloaded from Google's model storage). Calibrate on real
  sessions before relying on it, and always have a human review before penalising anyone.
- Needs a laptop or desktop with Chrome, Edge or Firefox over HTTPS (localhost works for testing).
  Phones and most mobile browsers cannot share a screen, so those learners cannot take a proctored survey.
- Tab-switch locking is strict by design. Notifications, alt-tab, or a system pop-up that steals focus will lock the session.

### Privacy and legal
Recording employees' cameras and screens is intrusive personal data. Before real use: get legal advice on
Uganda's Data Protection and Privacy Act (purpose, necessity, consent given freely where there is a power imbalance,
retention, access, registration), tell people in plain language what is recorded, offer an alternative for people
without a suitable device or with accessibility needs, and keep retention short.
`PROCTOR_RETENTION_DAYS` (default 30) controls deletion. `vercel.json` schedules a daily purge job
(`/api/cron/purge-proctoring`, protected by `CRON_SECRET`); if you host elsewhere, schedule a daily GET to it with
`Authorization: Bearer <CRON_SECRET>`. Set `PROCTORING_ENABLED=false` to switch the whole feature off.

### Not tested here
The camera, screen-share, recording and detection code runs in a real browser and could not be exercised in the build
environment. It type-checks and builds, and the server rules and shortcut detection were unit-tested, but run a full
session on a laptop (and trigger each lock) before piloting.

## Email (invites and sign-in codes)

Two different things send email, and both must work for a learner to get in:

1. **Survey invites** are sent by this app through the SMTP settings in `.env.local` (`SMTP_*`, `EMAIL_FROM`).
   Use "Send a test email to me" on the Team page to check them. Each invite shows when it was emailed or the last error,
   with a Resend button.
2. **Sign-in codes and links** are sent by Supabase Auth. Supabase's built-in email service is only meant for testing:
   it is heavily rate limited and, as far as I know, only delivers to members of your own Supabase project team.
   In the Supabase dashboard open Authentication, find the email or SMTP settings, and turn on custom SMTP
   with the same provider and credentials. The exact menu names may have changed, so check Supabase's current docs.

Invite links use `NEXT_PUBLIC_SITE_URL`. If that is `http://localhost:3000`, the link only works on your own computer.
Deploy the app (for example on Vercel) or use a tunnel, then set `NEXT_PUBLIC_SITE_URL` to that address.

Deliverability: emails from a free Gmail address or an unverified domain often land in spam. For real use, verify your own
domain with a transactional provider (SPF and DKIM) and send from an address on it.
