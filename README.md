# PearlAI

PearlAI is an AI judgment assessment platform built with Next.js and Supabase. Organisations create and publish rubrics, invite learners, run scenario-based assessments, and issue public certificates based on demonstrated judgment.

The platform combines deterministic answer-key scoring, optional AI-assisted rubric drafting and reasoning grading, team reporting, and optional camera and screen-share proctoring.

## Highlights

- Organisation onboarding for personal, business, and government accounts
- Multiple organisation memberships and role-based access
- AI-assisted or template-based rubric creation
- Editable, immutable, versioned rubric publications
- Invite-based learner surveys with deadlines and optional proctoring
- Scenario flagging and Trust / Verify / Override decisions
- Deterministic scoring with optional AI reasoning evaluation
- Pass criteria, rubric coverage, skill scores, tiers, and certificates
- Public certificate verification
- Team dashboards and locked-session review workflows
- Supabase Row Level Security and server-role scoring operations
- Configurable Gemini/Gemma or Anthropic AI providers

## Technology

- Next.js 15 App Router
- React 19
- TypeScript
- Tailwind CSS
- Supabase Auth, Postgres, Storage, and Row Level Security
- Google AI Studio / Gemini API
- Anthropic Messages API
- MediaPipe Tasks Vision
- Nodemailer
- Zod

## How It Works

1. A signed-in administrator creates an organisation and defines its AI-use context.
2. PearlAI generates a rubric draft or uses the built-in template.
3. The administrator reviews weights, policies, pass marks, and escalation rules.
4. A published rubric version becomes the frozen standard for learner assessments.
5. Team members receive an invite and complete scenarios against that rubric.
6. Responses are scored deterministically and may also receive AI-assisted reasoning grades.
7. Passing assessments can produce an expiring certificate with a public verification ID.

## Project Structure

```text
app/                 Next.js routes, server actions, and API endpoints
components/          Proctoring and recording browser components
lib/                 AI, scoring, session, email, survey, and Supabase helpers
public/              Browser-served runtime assets
scripts/             Build and asset preparation scripts
supabase/migrations  Database schema and Row Level Security migrations
supabase/seed.sql    Example scenarios and seed data
```

## Local Setup

### Prerequisites

- Node.js 20 or newer
- npm
- A Supabase project
- Optional Gemini/Gemma or Anthropic API credentials
- Optional SMTP credentials for invite emails

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy the example configuration:

```bash
cp .env.example .env.local
```

Set the Supabase project URL and keys:

```env
SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-publishable-key
SUPABASE_SECRET_KEY=your-server-secret-key
```

The application also supports the legacy environment names:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

Keep server and service-role secrets out of browser code and source control.

### 3. Apply the database migrations

Run the migrations in numeric order, followed by the seed file:

```text
supabase/migrations/0001_init.sql
supabase/migrations/0002_team_invites.sql
supabase/migrations/0003_survey_deadlines.sql
supabase/migrations/0004_proctoring.sql
supabase/migrations/0005_invite_email.sql
supabase/migrations/0006_profiles_backfill.sql
supabase/seed.sql
```

They can be run in the Supabase SQL Editor or by your normal Supabase migration workflow.

### 4. Configure authentication

In the Supabase Authentication settings:

- Set the Site URL to `http://localhost:3000` for local development.
- Add `http://localhost:3000/auth/callback` to allowed redirect URLs.
- Configure custom SMTP for dependable sign-in email delivery outside testing environments.
- Enable email/password authentication and require email confirmation in Supabase Authentication settings.

### 5. Start the application

```bash
npm run dev
```

Open `http://localhost:3000`.

## Environment Configuration

```env
NEXT_PUBLIC_SITE_URL=http://localhost:3000

GEMINI_API_KEY=
GEMINI_MODEL=gemma-3-27b-it
AI_PROVIDER=gemini
AI_MODEL=gemma-3-27b-it
GRADER_PASSES=2

ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-sonnet-4-5

SCENARIOS_PER_ATTEMPT=5
PROCTORING_ENABLED=true
PROCTOR_RETENTION_DAYS=30
CRON_SECRET=

SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
EMAIL_FROM="PearlAI <noreply@yourdomain.com>"
```

`AI_PROVIDER` accepts `gemini`, `gemma`, or `anthropic`. Gemini/Gemma is the default provider. Leaving provider credentials absent activates the template-based fallback and leaves written reasoning ungraded.

## Available Commands

```bash
npm run dev        # Start the development server
npm run typecheck  # Run TypeScript validation
npm run build      # Create a production build
npm run check      # Run typecheck and production build
npm run start      # Start a built application
```

## Database and Security Model

Postgres Row Level Security protects organisation resources based on authenticated memberships and roles. The application uses the signed-in Supabase client for tenant-scoped reads and rubric operations.

Server-side service credentials are used only for controlled operations such as:

- Starting and finalising attempts
- Reading protected scenario answer keys
- Writing response scores
- Issuing certificates
- Managing proctoring uploads and events
- Running retention cleanup

Server-side caller ownership and organisation membership checks remain required for operations using the service-role client.

Before production use:

- Test isolation between independent organisations and roles
- Add operational monitoring and alerting
- Establish backup and disaster recovery procedures
- Review Supabase policies and service-key usage
- Apply appropriate data retention and deletion controls

## AI Providers

The AI integration is isolated behind a shared provider interface. Provider selection is environment-based, so switching from Gemini/Gemma to Anthropic should require configuration changes rather than application changes.

The current provider can be checked from the Rubric page. When AI is unavailable or cannot produce a valid structured response, rubric creation falls back to the built-in template.

AI grading should be calibrated and treated as decision support. It is not a substitute for human review in high-impact or high-risk decisions.

## Proctoring

PearlAI includes an optional browser proctoring experience with:

- Camera and full-screen sharing consent
- Recorded 20-second screen and camera chunks
- Heartbeat and session-lock validation
- Tab visibility, camera, sharing, shortcut, and detector incident handling
- Manager review of reasons, recordings, events, and camera evidence
- Unlock notes or attempt termination by authorised staff

Browser proctoring is a deterrent and evidence-gathering feature, not an absolute identity or anti-cheating guarantee. Phone recording, virtual machines, external capture devices, and false positives or missed detections remain possible.

For real employee use, provide:

- Informed and freely given consent where applicable
- A suitable alternative for unsupported devices or accessibility needs
- Clear retention and deletion policies
- Human review before adverse decisions
- Appropriate legal and privacy advice

The daily retention job is available at `/api/cron/purge-proctoring` and is protected by `CRON_SECRET`. Vercel cron scheduling is defined in `vercel.json`.

## Deployment

PearlAI can be deployed to Vercel or another Node.js hosting platform that supports Next.js.

For Vercel:

1. Import this repository.
2. Select the Node.js runtime and framework preset for Next.js.
3. Configure all required environment variables in the Vercel project settings.
4. Set `NEXT_PUBLIC_SITE_URL` to the deployed URL.
5. Add the deployed authentication callback URL to Supabase.
6. Configure `CRON_SECRET` and the cron schedule.
7. Run migrations before accepting production traffic.

AI-assisted attempt finalisation currently occurs during the submission request. For high scenario volumes or slow providers, move grading to a queue or background job on serverless infrastructure.

## Email

Two independent email systems are used:

- **Survey invitations:** sent by the application using SMTP settings
- **Account confirmation:** sent by Supabase Auth after email/password signup
- **Password recovery:** sent by Supabase Auth from the Forgot password link

Both require correct configuration for learners to receive an end-to-end invite. Supabase and SMTP providers may enforce rate limits or require domain verification for reliable delivery.

## Production Notes

Before pilot or production use:

- Domain-expert review all assessment scenarios
- Calibrate AI grading against multiple human reviewers
- Test organisation, membership, attempt, response, and certificate isolation
- Test camera, screen sharing, uploads, locking, unlocking, and retention in supported browsers
- Define employee privacy, consent, access, and recording-retention procedures
- Configure monitoring for AI provider failures, SMTP failures, and cron jobs
- Securely rotate any credential that has previously been exposed

## License

License terms should be added before public distribution or commercial use.
