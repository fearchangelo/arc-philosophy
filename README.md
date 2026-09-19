# arc-philosophy — Practical Philosophy Network

A WhatsApp-and-Meetup hybrid for running Practical Philosophy meetup
chapters: chapter chat, membership, meetings/RSVP, and admin oversight
across ~100 chapters in 30 countries.

**Status:** All three phases (Foundation, Meetings, Insight) built and
tested, plus phone number + SMS-OTP sign-in alongside Google — chapters,
membership, chat, meetings/RSVP/attendance, the weekly topic, admin
analytics, the weekly photo collation, and the audit log are all
implemented (114 tests). Not yet deployed to AWS (see `docs/PLAN.md` →
Operational Concerns → Deploying for prerequisites, which now include
getting SNS SMS out of sandbox mode) — that's the one remaining step.

See [`docs/SPEC.md`](docs/SPEC.md) for the product spec and
[`docs/PLAN.md`](docs/PLAN.md) for the technical plan and phased roadmap.
