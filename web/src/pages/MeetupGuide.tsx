// Content from the org's own "Practical Philosophy Meetup Guide" graphics
// (a 6-slide set shared for meetup hosts/attendees) - reproduced here as
// real text rather than embedded images, so it's legible on a phone,
// printable, and accessible, instead of a stack of dark decorative JPEGs.
// Network-wide, not per-chapter - the same guide applies at every group's
// meetup, so this isn't chapter-scoped content or an admin-editable entry.
export function MeetupGuide() {
  return (
    <div className="page">
      <h2>Meetup Guide</h2>
      <p className="hint" style={{ marginTop: -8 }}>
        What to expect at a Practical Philosophy meetup, and how it runs.
      </p>

      <div className="admin-panel">
        <h3>How Today Works</h3>
        <p>
          Practical Philosophy is a space for open, thoughtful, and respectful conversation about
          real life.
        </p>
        <ul style={{ margin: "0 0 12px", paddingLeft: 20 }}>
          <li>You don&rsquo;t need to be a philosopher.</li>
          <li>You don&rsquo;t need to prepare anything.</li>
          <li>You don&rsquo;t need to agree with everyone.</li>
        </ul>
        <p>
          If this is your first time here &mdash; welcome. If there&rsquo;s no host today &mdash;
          that&rsquo;s okay.
        </p>
        <p style={{ fontStyle: "italic" }}>
          &ldquo;You can&rsquo;t go wrong with philosophy, because the goal is simply to
          philosophize.&rdquo; That&rsquo;s our goal here.
        </p>
      </div>

      <div className="admin-panel">
        <h3>Introduction</h3>
        <p>Practical Philosophy is a container to encourage a deep discussion.</p>
        <p>No philosophical expertise is required.</p>
        <p>
          This is a space to explore thoughts and ideas. We encourage nuanced, non-dogmatic
          discussion.
        </p>
        <p style={{ marginBottom: 0 }}>
          Anyone willing to question their own assumptions and listen to new perspectives is
          welcome.
        </p>
      </div>

      <div className="admin-panel">
        <h3>Meetup Agenda</h3>
        <p className="hint" style={{ marginTop: 0 }}>
          Each meetup follows this general timeline:
        </p>
        <p>
          <strong>First 15 minutes</strong> &mdash; We meet and get to know each other.
        </p>
        <p>
          <strong>Introduction</strong> &mdash; Someone shares an introduction, the guidelines, the
          topic, and the agenda. We split into groups for open discussion if we&rsquo;re more than
          8&ndash;10 people.
        </p>
        <p>
          <strong>Open discussion</strong> &mdash; We discuss the topic. Jump-off points are shared
          in the group&rsquo;s chat if needed.
        </p>
        <p style={{ marginBottom: 0 }}>
          <strong>Conclusion</strong> &mdash; We bring the groups back together and share an
          interesting point.
        </p>
      </div>

      <div className="admin-panel">
        <h3>Discussion Guidelines</h3>
        <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 14 }}>
          <li>
            <strong>No side talk.</strong> Only 1 person speaking at a time.
          </li>
          <li>
            Share your stories and perspectives &mdash; be as vulnerable as you&rsquo;re
            comfortable with, but remember it&rsquo;s a <strong>group</strong> discussion.
          </li>
          <li>
            <strong>Make room for others to share</strong> who may not be as outgoing.
          </li>
          <li>
            <strong>Go through the jump-off points, or don&rsquo;t.</strong> If you get off track,
            that&rsquo;s fine &mdash; just try to stay Practical. Our goal is simply a deep
            conversation.
          </li>
          <li>
            Ask questions, offer opinions and critiques, but{" "}
            <strong>don&rsquo;t be purposely inflammatory or attack others</strong>.
          </li>
        </ol>
      </div>

      <div className="admin-panel">
        <h3>About Practical Philosophy</h3>
        <p>Our mission is to make philosophy accessible to all.</p>
        <p>
          To learn more, visit{" "}
          <a href="https://www.practicalphilosophy.club" target="_blank" rel="noreferrer">
            practicalphilosophy.club
          </a>
          .
        </p>
        <p style={{ marginBottom: 0 }}>
          Practical Philosophy is a Canadian charity. If you&rsquo;d like to help bring the gift of
          deep conversation to more people around the world, visit{" "}
          <a
            href="https://www.practicalphilosophy.club/contribute"
            target="_blank"
            rel="noreferrer"
          >
            practicalphilosophy.club/contribute
          </a>
          .
        </p>
      </div>
    </div>
  );
}
