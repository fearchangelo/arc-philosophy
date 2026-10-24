# Topic Manager (planned feature)

Status: requirements captured 2026-10-24, not yet designed or built.

**Builds on what exists.** Topic suggestions already ship behind the
`topicSuggestions` flag (`api/src/topic-suggestions/`,
`web/src/pages/AdminTopicSuggestions.tsx`): a Member submits a name +
jump-off questions, it's `pending`, and an Admin approves it into the
Topic Catalog (`approvedSlug`) or rejects it. This feature extends that
into a full review workflow: it adds a description, moderation, reasons,
change requests, notifications, Facilitator reviewers and AI help, and
renames the states below (existing `pending` items need mapping to
`PENDING_APPROVAL`).

## Workflow

- **Submit.** Any logged-in user can submit a Topic suggestion with:
  - topic name
  - description
  - jump-off questions — one large text field holding several questions,
    e.g. "1. …? 2. …? …"
- **Validate.** The system checks the submission for profanity or violent
  content.
- **Store as `PENDING_APPROVAL`.** Admins/Facilitators get a notification
  that a new Topic Suggestion was sent.
- **Review.** Any Facilitator/Admin can open the suggestion and edit its
  content with a Before/After view, then:
  - **Approve** — the topic is added to the Topic Catalog.
  - **Reject** with a reason, so the submitter knows what was wrong.
  - **Ask for changes** with a reason (only while `PENDING_APPROVAL`) —
    the suggestion goes back to the submitter, who gets a notification,
    and moves to `PENDING_REVIEW`. The submitter edits and resubmits,
    which moves it back to `PENDING_APPROVAL`.
- **Browse.** Everyone can view Topic Suggestions: Members normally see
  only the ones they sent; Admins/Facilitators see all of them, with the
  appropriate actions.
- **AI assistance during review** (while `PENDING_APPROVAL`):
  - AI-generated recommendations for the jump-off questions and the
    description.
  - AI generates 3 topic logos; the reviewer picks 1 as the official one.

## States

`PENDING_APPROVAL` → `APPROVED` | `REJECTED` | `PENDING_REVIEW`
`PENDING_REVIEW` → (submitter resubmits) → `PENDING_APPROVAL`

## Open questions

- Should an approved topic do anything beyond joining the catalog, e.g.
  be offered for the next Weekly Topic publish?
- Can a submitter withdraw a suggestion, or edit it while
  `PENDING_APPROVAL`?
- Moderation: a service (e.g. an LLM or AWS Comprehend) vs. a word list,
  and what happens on a hit — block outright or flag for reviewers?
- Which AI image model generates the logos, and its cost per suggestion.
- Should Facilitators' review rights be limited to their own groups, or
  global like Admins?
