# arc-philosophy — Practical Philosophy Network

A WhatsApp-and-Meetup hybrid for running Practical Philosophy meetup
chapters: chapter chat, membership, meetings/RSVP, and admin oversight
across ~100 chapters in 30 countries.

**Status:** Deployed and live in `ca-central-1`, with real Google OAuth
and real content — 84 chapters (with group photos), 1,613 historical
meetings with real attendance/topics, and a 38-entry topic catalog (see
`scripts/seed/`). All three phases (Foundation, Meetings, Insight) are
built and tested, plus phone number + SMS-OTP sign-in alongside Google
(126 tests). **Still open:** no Admin account bootstrapped yet (needs
someone to sign in once via Google first), and phone/OTP sign-in is
SNS-sandbox-limited to manually-verified numbers until AWS Support lifts
that.

See [`docs/SPEC.md`](docs/SPEC.md) for the product spec and
[`docs/PLAN.md`](docs/PLAN.md) for the technical plan and phased roadmap.
