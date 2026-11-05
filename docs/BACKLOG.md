# Backlog

Ideas not yet scoped or scheduled - see [`SPEC.md`](SPEC.md) for what's
actually built and [`PLAN.md`](PLAN.md) for the technical plan behind it.

- **Topic Manager** - grow today's flagged topic suggestions (submit →
  Admin approves/rejects) into a full review workflow: moderation, change
  requests, notifications, Facilitator review, AI help. Requirements in
  [`features/topic-manager.md`](features/topic-manager.md).
- **Location in the mobile apps - store follow-up.** The apps now ask for
  location natively (2026-11-03: Android permissions, iOS purpose
  string, `@capacitor/geolocation`). Still to do when the next store
  builds ship: bump the version numbers and update Play's Data safety
  form (approximate location).

## Built behind a feature flag

Off until an Admin turns them on (Admin → Feature flags); see
[`SPEC.md`](SPEC.md) → Feature Flags.

- **Donations** (`donations`) - a group's donation link, offered after a
  member reviews a meeting.
- **Topic suggestions** (`topicSuggestions`) - Members suggest catalog
  topics; Admins approve or reject.
- **Meeting instructions** (`meetingInstructions`) - per-meeting guidance
  beyond the group-level address hint.
- **Banishing users** (`banishment`) - remove a member from a group and
  block rejoining.
- **Reporting users** (`reporting`) - members flag another member for the
  group's Facilitators/Admins.
