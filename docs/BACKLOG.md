# Backlog

Ideas not yet scoped or scheduled - see [`SPEC.md`](SPEC.md) for what's
actually built and [`PLAN.md`](PLAN.md) for the technical plan behind it.

- **Donations** - a way for groups/the network to accept donations.
- **Topic suggestion + approval workflow** - let Members suggest a
  discussion topic (rather than only Admins/Leaders publishing one), with
  some approval step before it goes live. Requirements captured in
  [`features/topic-manager.md`](features/topic-manager.md).
- **Meeting instructions** - richer per-meeting guidance beyond the
  group-level address hint (`Chapter.meetingInstructions`) that already
  exists today.
- **Banishing users** - a way for a Leader/Admin to remove a disruptive
  member and keep them from rejoining a group (or the network), distinct
  from today's mute (which only silences chat, not membership itself).
- **Reporting users** - let a member flag another member/message/review
  for Leader/Admin attention, rather than the only recourse today being a
  Leader/Admin noticing it themselves.
- **Location in the mobile apps** (after the first store release is live) -
  the Android and iOS apps never get the device's location, so the group
  list and Nearby Meetings silently fall back to alphabetical order.
  Android's manifest doesn't declare `ACCESS_COARSE_LOCATION`, so
  Capacitor's WebView can't ask for it, and iOS's `Info.plist` has no
  `NSLocationWhenInUseUsageDescription`. Fix: add both, bump the version
  numbers, ship new store builds, and update Play's Data safety form
  (approximate location).
