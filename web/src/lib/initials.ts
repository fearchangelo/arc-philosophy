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
