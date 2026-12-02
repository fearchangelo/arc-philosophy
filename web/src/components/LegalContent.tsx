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
export const LEGAL_LAST_UPDATED = "December 2, 2026";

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
        Follow the Community Guidelines. A group's Facilitators can mute you from that group's chat.
        For serious or repeated problems, a Facilitator or an Admin can remove you from the group
        and suspend your account. A suspended account can still sign in to edit its profile and to
        download or delete its data, but can no longer see groups or meetings. Only an Admin can
        lift a suspension.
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

// Written to cover the EU GDPR and UK GDPR (members in London and the EU)
// as well as the other countries' similar laws: who's responsible, what's
// collected and why (lawful basis), who sees it, where it's stored, how
// long, and each right with how to use it in the app. Keep it in step with
// what the app actually does - api/src/privacy/personal-data.ts is what
// "Download my data" and "Delete my account" really cover.
export function PrivacyContent() {
  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>
        Last updated {LEGAL_LAST_UPDATED}
      </p>
      <h3>Who we are</h3>
      <p>
        Practical Philosophy Network runs this app and is responsible (the "controller") for the
        personal data in it. Questions or requests go to{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
      <h3>What we collect</h3>
      <ul>
        <li>
          <strong>Your account:</strong> name, email or phone number, and profile picture (from
          Google sign-in, or what you enter yourself), and your language choice.
        </li>
        <li>
          <strong>Groups:</strong> which groups you join and your role in them.
        </li>
        <li>
          <strong>Meetings:</strong> your RSVPs and waitlist places, and a history of every change
          to them with the time it happened - including cancellations and how close to the start
          they were. If a meeting uses check-in, whether you were checked in, or marked as a no-show
          or excused.
        </li>
        <li>
          <strong>What you write:</strong> chat messages, meeting reviews, topic suggestions, and
          reports you make.
        </li>
        <li>
          <strong>Notes about you:</strong> a group's Facilitators can keep a short private note
          about a member (for example, about RSVP habits), and reports other members make about you.
          If your account is suspended, we keep when, from which group, and the reason given.
        </li>
        <li>
          <strong>Notifications:</strong> the notifications we send you and, if you allow push
          notifications, a device token to deliver them.
        </li>
        <li>
          <strong>Activity:</strong> a log of what you do in the app and when - signing up, joining
          or leaving a group, RSVPs and cancellations, editing your profile, reviews, reports and
          suggestions you make. It records the action, not what you wrote.
        </li>
        <li>
          <strong>Location:</strong> when you search for a group near you, your device's approximate
          location is used for that one search and never stored.
        </li>
      </ul>
      <h3>Why we use it</h3>
      <p>
        To run the service you signed up for: show you to other members of your groups, organize
        meetings and remind you about them. We keep the RSVP history, check-ins and Facilitator
        notes because groups have a legitimate interest in sharing limited venue spots fairly, so
        Facilitators can see who regularly cancels late or doesn't come. You can object to that (see
        Your rights). We keep a log of Admin and Facilitator actions for moderation and safety, and
        the activity log so Admins can help you with support questions and spot misuse.
      </p>
      <h3>Who can see what</h3>
      <p>
        Other members of a group see your name, picture, messages and meeting reviews in that group,
        and how many people RSVP'd. That group's Facilitators also see who RSVP'd, your RSVP history
        and check-ins in that group, and their own notes about you. Admins can see all of this,
        across every group, for moderation and support. Other members never see your RSVP history or
        notes about you.
      </p>
      <h3>Where it's stored and who we share it with</h3>
      <p>
        The app runs on Amazon Web Services, with data stored in Canada (which the EU and the UK
        recognize as giving adequate protection); pictures are delivered through Amazon's worldwide
        network. Google sees your sign-in if you use Google. We don't sell your data or share it
        with anyone else.
      </p>
      <h3>How long we keep it</h3>
      <p>
        For as long as your account exists. When you delete your account, we delete your personal
        data, with these exceptions: the log of Admin and Facilitator actions, and reports you made
        about others, are kept with your name and id removed. Group photos from meetings are the
        group's and stay up - email us if you'd like to be removed from one. Activity log entries
        are deleted after one year.
      </p>
      <h3>Your rights</h3>
      <ul>
        <li>
          <strong>See your data:</strong> Profile → <em>Download my data</em> gives you everything
          we hold about you, as a file you can keep or take elsewhere.
        </li>
        <li>
          <strong>Correct it:</strong> edit your name and picture on your Profile, or ask us.
        </li>
        <li>
          <strong>Delete it:</strong> Profile → <em>Delete my account</em>, or email us.
        </li>
        <li>
          <strong>Object or restrict:</strong> email us if you don't want your RSVP history or
          check-ins kept, or want us to stop using some of your data.
        </li>
        <li>
          <strong>Complain:</strong> to us first, if you like - or to your data protection authority
          (in the UK, the ICO; in the EU, your country's authority).
        </li>
      </ul>
      <p>We answer requests sent by email within one month.</p>
      <h3>Contact</h3>
      <p>
        Questions or requests? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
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
        <strong>If something's wrong,</strong> use Report on a chat message, or talk to your group's
        Facilitator directly. A Facilitator can mute someone from their group's chat, and a
        Facilitator or an Admin can remove them from the group and suspend their account.
      </p>
      <h3>Child safety</h3>
      <p>
        Practical Philosophy is for adults - you must be 18 or older to have an account. We have
        zero tolerance for child sexual abuse and exploitation (CSAE): any content or behaviour that
        sexualizes, grooms, exploits or endangers a child, including child sexual abuse material, is
        forbidden in chat, profiles, photos and at meetups.
      </p>
      <p>
        We remove such content as soon as we know about it, permanently remove the account
        responsible, and report it to the National Center for Missing &amp; Exploited Children
        (NCMEC) and the relevant law enforcement authorities. To report it, use Report on the
        message or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>; if a child is in
        immediate danger, contact your local emergency services first.
      </p>
    </>
  );
}
