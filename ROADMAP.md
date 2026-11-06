# Roadmap

The work still ahead. [`docs/SPEC.md`](docs/SPEC.md) describes what's built;
the items here link to the longer write-ups they come from.

Effort: **S** under a day, **M** a few days, **L** a week or more.

## Features

- [ ] **Topic Manager (L).** Grow today's flagged topic suggestions into a
      full review workflow: moderation, reject and change-request reasons,
      notifications, Facilitator reviewers, and AI suggestions for questions
      and topic logos. Requirements:
      [`docs/features/topic-manager.md`](docs/features/topic-manager.md).
- [ ] **Universal links and app links (M).** Shared group and meeting links
      should open the installed app instead of the browser. The in-app
      routing exists; the `.well-known` files and store associations don't.
- [ ] **Translated content (M).** The UI is in seven languages, but weekly
      topics and catalog entries are still written in one.
- [ ] **Phone sign-in: finish or remove (S to decide).** It's built but
      switched off. Either enable it for a country allow-list with an SMS
      spend limit, or delete the code paths and Cognito triggers.
- [ ] **More sign-in providers.** Decide whether Facebook or others are worth
      adding beyond Google and email.

## Mobile releases

- [ ] **Location store follow-up (S).** Bump the version numbers and update
      Play's Data safety form for approximate location.
- [ ] **`release:bump` script and checklist (S).** Set both version numbers in
      one step, and add a short pre-release checklist.

## Engineering

- [ ] **CI (S).** Run typecheck, lint and unit tests on every push to `main`.
      Keep the Playwright suite manual until an OIDC role exists for it.
- [ ] **Rate limiting (S).** Add API Gateway throttling as a ceiling above the
      per-IP DynamoDB limiter, which is itself the most expensive thing an
      anonymous caller can trigger.
- [ ] **Scalable data export and deletion (M).** Both scan the full table
      today. Track the table's size, then move to an async job or a per-user
      index before a request can outrun the Lambda timeout.
- [ ] **Shared domain types (M).** `api/` and `web/` keep separate copies of
      the domain types, which should move to one shared workspace.

## Open questions

- A data retention policy for photos, messages and audit logs across
  jurisdictions.
- A measured AWS monthly cost, to replace today's order-of-magnitude
  estimate.

Details: [`docs/DECISION-SPIKES.md`](docs/DECISION-SPIKES.md) (engineering
decisions), [`docs/BACKLOG.md`](docs/BACKLOG.md) (product ideas) and
[`docs/PLAN.md`](docs/PLAN.md) → Open Questions.
