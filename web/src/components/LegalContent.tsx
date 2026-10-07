// Real (if deliberately simple) Terms of Service, Privacy Policy and
// Community Guidelines text - replacing LegalPlaceholder's "coming soon".
// English only for now: machine-translating legal text into the other 6
// languages without review is worse than not translating it, so this
// waits for a real translation pass rather than guessing.
//
// Shared between LegalPage.tsx (the real, linkable /terms, /privacy,
// /community-guidelines pages - a privacy policy needs a public URL for
// app store listings, so these can't be popup-only) and LegalModal.tsx
// (the closable popup EmailLogin.tsx's sign-up notice opens instead of
// navigating away from the sign-up form) - one copy of the text so the
// two surfaces can't drift apart.
//
// Not legal advice, and this hasn't had a lawyer's review - good enough
// to tell a Member plainly what they're agreeing to, not a substitute for
// real counsel before this app handles real liability.
export const LEGAL_LAST_UPDATED = "October 7, 2026";

const CONTACT_EMAIL = "privacy@practicalphilosophy.club";

export function TermsContent() {
  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>
        Last updated {LEGAL_LAST_UPDATED}
      </p>
      <h3>What this is</h3>
      <p>
        Practical Philosophy Network connects members of Practical Philosophy meetup groups: finding
        a group, chatting with other members, and organizing and RSVPing to meetings.
      </p>
      <h3>Your account</h3>
      <p>
        You must be 18 or older to create an account. Keep your sign-in secure - you're responsible
        for activity under your account.
      </p>
      <h3>How to behave</h3>
      <p>
        Follow the Community Guidelines. A group's Leaders can mute you from that group's chat; an
        Admin can remove you from a group, or from the network entirely, for serious or repeated
        problems.
      </p>
      <h3>Your content</h3>
      <p>
        Messages and photos you post stay yours. Posting them gives other members of that group
        permission to see them - that's how the app works.
      </p>
      <h3>No guarantees</h3>
      <p>
        We do our best to keep the app available and correct, but we don't promise it'll always be
        up or error-free, and we're not liable for problems arising from your use of it.
      </p>
      <h3>Changes</h3>
      <p>
        We may update these terms as the app changes. Continuing to use the app after an update
        means you accept the current version.
      </p>
      <h3>Contact</h3>
      <p>
        Questions? Ask your chapter's Leader, or email{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </>
  );
}

export function PrivacyContent() {
  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>
        Last updated {LEGAL_LAST_UPDATED}
      </p>
      <h3>What we collect</h3>
      <p>
        Your name, email or phone number, and profile picture (from Google sign-in, or whatever you
        enter directly); the groups you join and meetings you RSVP to; and the chat messages you
        send. When you search for a group near you, your device's approximate location is sent to
        find the closest ones - used for that one search only, never stored.
      </p>
      <h3>How we use it</h3>
      <p>
        To run the app: show you to other members of your groups, remind you about meetings you've
        RSVP'd to, and let Leaders/Admins keep groups running smoothly. If you turn on push
        notifications, we store a device token so we can deliver them.
      </p>
      <h3>Who can see what</h3>
      <p>
        Other members of a group can see your name, picture, and messages in that group's chat. That
        group's Leaders can also see its RSVP list and attendance. Admins can see all of this,
        across every group, for moderation and support.
      </p>
      <h3>Who we share it with</h3>
      <p>
        Google (if you sign in with Google) and Amazon Web Services (who host the app and send
        verification texts) each see some of this data as part of making sign-in, storage, and SMS
        work. We don't sell your data to anyone.
      </p>
      <h3>How long we keep it</h3>
      <p>
        As long as your account is active. Ask your chapter's Leader or an Admin to remove your
        account, and we'll delete your personal data.
      </p>
      <h3>Contact</h3>
      <p>
        Questions, or a deletion request? Email{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </>
  );
}

export function GuidelinesContent() {
  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>
        Last updated {LEGAL_LAST_UPDATED}
      </p>
      <p>
        <strong>Be respectful.</strong> Disagree with ideas, not people - no harassment, hate
        speech, or personal attacks.
      </p>
      <p>
        <strong>Stay open.</strong> Practical Philosophy works because people with different views
        show up and listen, not just wait to talk.
      </p>
      <p>
        <strong>Keep it relevant.</strong> Chat is for your group's discussion and meetups - text
        and emoji only, no images.
      </p>
      <p>
        <strong>Use your own name.</strong> Sign in as yourself - impersonating someone else isn't
        allowed.
      </p>
      <p>
        <strong>If something's wrong,</strong> use Report on a chat message, or talk to your
        chapter's Leader directly. A Leader can mute someone from their group's chat; an Admin can
        remove them from a group, or the whole network.
      </p>
    </>
  );
}
