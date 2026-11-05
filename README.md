# arc-philosophy — Practical Philosophy Network

A WhatsApp-and-Meetup hybrid for running Practical Philosophy meetup
chapters: chapter chat, membership, meetings/RSVP, and admin oversight
across ~100 chapters in 30 countries.

**Status:** Deployed and live at
[app.practicalphilosophy.club](https://app.practicalphilosophy.club)
(`ca-central-1`), with Google and email sign-in, real groups and a seeded
topic catalog (see `scripts/seed/`), iOS and Android apps built from the
same web bundle (`mobile/`), and ~600 unit tests plus a Playwright suite
against the live site (`e2e/`). Phone + SMS-OTP sign-in is built but
switched off (`PHONE_SIGNIN_ENABLED` in `infra/lib/constructs/api.ts`
and `web/src/lib/phone-auth.ts`) - see PLAN.md's Open Questions.
Activity data was reset to a clean slate on 2026-10-02
(`scripts/maintenance/`).

See [`docs/SPEC.md`](docs/SPEC.md) for the product spec and
[`docs/PLAN.md`](docs/PLAN.md) for the technical plan and phased roadmap.
