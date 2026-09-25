// Shared by every avatar-placeholder circle (TopNav, Profile, chat
// messages, member cards/modals) - first + last initials ("AE" for
// "Alex Example"), not just the first letter, so two people who
// happen to share a first name don't render identical avatars.
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const result =
    parts.length === 1
      ? parts[0].charAt(0)
      : parts[0].charAt(0) + parts[parts.length - 1].charAt(0);
  // A phone number (a phone/OTP account with no display name set yet -
  // PhoneLogin.tsx nudges toward setting one, but doesn't force it) has no
  // letters to take an initial from - "+" alone looks broken, so this
  // falls back to a generic placeholder instead of a stray punctuation mark.
  return /[a-z]/i.test(result) ? result.toUpperCase() : "?";
}

// App Notes' chat privacy rule: "show name, last initial and image, but
// not last name - preventing stalkers". "Alex Example" -> "Alex E."
// A single-word name (a phone/OTP account that's only set a first name,
// or the "Member"/role fallback chat already uses for pre-migration
// messages) has no last name to redact, so it's returned as-is.
export function firstNameLastInitial(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name.trim();
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}
