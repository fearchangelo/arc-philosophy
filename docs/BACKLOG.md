# Backlog

Ideas not yet scoped or scheduled - see [`SPEC.md`](SPEC.md) for what's
actually built and [`PLAN.md`](PLAN.md) for the technical plan behind it.

- **Topic Manager** - grow today's flagged topic suggestions (submit →
  Admin approves/rejects) into a full review workflow: moderation, change
  requests, notifications, Facilitator review, AI help. Requirements in
  [`features/topic-manager.md`](features/topic-manager.md).
- **Location in the mobile apps** (after the first store release is live) -
  the Android and iOS apps never get the device's location, so the group
  list and Nearby Meetings silently fall back to alphabetical order.
  Android's manifest doesn't declare `ACCESS_COARSE_LOCATION`, so
  Capacitor's WebView can't ask for it, and iOS's `Info.plist` has no
  `NSLocationWhenInUseUsageDescription`. Fix: add both, bump the version
  numbers, ship new store builds, and update Play's Data safety form
  (approximate location).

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
