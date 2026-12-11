# arc-philosophy — Practical Philosophy Network

A community app for running Practical Philosophy meetup groups: a mix of
WhatsApp-style group chat and Meetup-style events, on web, Android and iOS.

**Who it's for:** people who attend the meetups (Members), the people who run
each group (Facilitators), and the team who oversee the whole network
(Admins).

**Status:** live at
[app.practicalphilosophy.club](https://app.practicalphilosophy.club) and on
[Google Play](https://play.google.com/store/apps/details?id=club.practicalphilosophy.app),
seeded with 84 groups in 35 countries. The iOS app has been submitted to the
App Store and isn't publicly listed yet. See [`ROADMAP.md`](ROADMAP.md) for
the work ahead.

## What it does

- **Groups:** a directory with nearest-group lookup, membership, and a page
  per group.
- **Chat:** per-group chat with mute and announcement-only modes.
- **Meetings:** one-off and recurring meetings, RSVPs with capacity, waitlist
  and cutoffs, check-in, reported attendance, photos and reviews.
- **Weekly Topics:** Admins publish a topic to all or selected groups, from a
  shared Topic Catalog.
- **Notifications:** an in-app inbox, push notifications and meeting reminders.
- **Admin tools:** analytics, an audit log, user management, a weekly photo
  collation and feature flags.
- **Sign-in:** Google, or email and password.
- **Phone sign-in is disabled.** Signing in with a phone number and an SMS
  code is built (`api/src/auth/`, `web/src/pages/PhoneLogin.tsx`) but switched
  off, because SMS cost and deliverability across countries are unresolved
  (see [`docs/PLAN.md`](docs/PLAN.md) → Risks). The app hides the option and
  the API refuses it. Turning it back on takes two flags, both named
  `PHONE_SIGNIN_ENABLED`: one in `web/src/lib/phone-auth.ts` and one in
  `infra/lib/constructs/api.ts`. Whether to finish or remove it is tracked in
  [`ROADMAP.md`](ROADMAP.md).
- **Privacy:** members can download their data or delete their account.
- **Languages:** the UI is available in seven languages, and times follow each
  group's timezone.

## Built with

TypeScript end to end, as an npm workspaces monorepo.

| Folder     | What it is                                                                              |
| ---------- | --------------------------------------------------------------------------------------- |
| `api/`     | Lambda handlers behind an API Gateway HTTP API, with a Cognito JWT authorizer           |
| `web/`     | React + Vite single-page app, served from S3 + CloudFront                               |
| `mobile/`  | Android and iOS apps: the web app in a Capacitor shell ([`README`](mobile/README.md))   |
| `infra/`   | AWS CDK: DynamoDB (single table), Cognito, EventBridge Scheduler, Budgets and the rest  |
| `e2e/`     | Playwright tests against a deployed site ([`README`](e2e/README.md))                    |
| `scripts/` | [Seed](scripts/seed/README.md) and [maintenance](scripts/maintenance/README.md) scripts |

![AWS architecture: clients reach Route 53 and CloudFront for the web app and media, Cognito for sign-in, and an API Gateway HTTP API backed by Lambda; Lambdas use DynamoDB, S3 and Secrets Manager, with EventBridge Scheduler running reminder and collation jobs](docs/architecture.png)

The diagram is drawn in [`docs/architecture/diagram.html`](docs/architecture/diagram.html):
update it when `infra/` changes, then re-render it with
`node docs/architecture/render.mjs`.

Everything is serverless, with no always-on compute. Chat uses short polling
rather than WebSockets on purpose, to keep cost and operations low.

The UI says "Group" and "Facilitator" where the code says `Chapter` and
`leader`. That split is deliberate.

## Running it

You need Node 24 (see `.nvmrc`).

```sh
npm ci
npm run typecheck
npx eslint .
npm test          # unit tests for api/ and web/ - no AWS account needed
```

There's no local backend, so the web app runs against a deployed stack:

```sh
cp web/.env.example web/.env.local   # fill in from the `cdk deploy` outputs
npm run dev --workspace web
```

### Deploying your own copy

You need an AWS account with CDK bootstrapped and a Google OAuth client. The
domain and Cognito prefix are set in `infra/lib/cert-stack.ts` and
`infra/lib/philosophy-stack.ts`, so change those first.

Deployment-specific values live in `infra/cdk.context.json`, which is
gitignored:

```json
{
  "notificationEmail": "you@example.com",
  "appZoneId": "<Route 53 hosted zone ID for your app domain>",
  "googleClientId": "<id>.apps.googleusercontent.com",
  "webCallbackUrl": "https://<your CloudFront domain>/callback"
}
```

`notificationEmail` receives the alarm and budget emails. `googleClientId`
and `webCallbackUrl` are optional on the first deploy. Then:

```sh
npm run build --workspace web
cd infra && npx cdk deploy --all
```

The full first-time steps are in [`docs/PLAN.md`](docs/PLAN.md) →
Operational Concerns.

## Documentation

- [`docs/SPEC.md`](docs/SPEC.md): product spec, covering roles, permissions and
  the domain model
- [`docs/PLAN.md`](docs/PLAN.md): architecture, stack rationale and risks
- [`ROADMAP.md`](ROADMAP.md): planned work
- [`docs/DECISION-SPIKES.md`](docs/DECISION-SPIKES.md): open engineering
  decisions

## License

The source code is under the [MIT License](LICENSE). That doesn't cover the
Practical Philosophy name, logo and app icons, or the topic content in
`scripts/seed/`.
