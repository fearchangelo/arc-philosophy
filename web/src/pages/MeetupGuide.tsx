import { t, Trans } from "../i18n";
import { BackLink } from "../components/BackLink";

// Content from the org's own "Practical Philosophy Meetup Guide" graphics
// (a 6-slide set shared for meetup hosts/attendees) - reproduced here as
// real text rather than embedded images, so it's legible on a phone,
// printable, and accessible, instead of a stack of dark decorative JPEGs.
// Network-wide, not per-chapter - the same guide applies at every group's
// meetup, so this isn't chapter-scoped content or an admin-editable entry.
export function MeetupGuide() {
  return (
    <div className="page">
      <BackLink to="/" />
      <h2>{t("guide.title")}</h2>
      <p className="hint" style={{ marginTop: -8 }}>
        {t("guide.subtitle")}
      </p>

      <div className="admin-panel">
        <h3>{t("guide.howTodayWorks")}</h3>
        <p>{t("guide.howToday1")}</p>
        <ul style={{ margin: "0 0 12px", paddingLeft: 20 }}>
          <li>{t("guide.noPhilosopher")}</li>
          <li>{t("guide.noPrepare")}</li>
          <li>{t("guide.noAgree")}</li>
        </ul>
        <p>{t("guide.firstTime")}</p>
        <p style={{ fontStyle: "italic" }}>{t("guide.quote")}</p>
      </div>

      <div className="admin-panel">
        <h3>{t("guide.introduction")}</h3>
        <p>{t("guide.intro1")}</p>
        <p>{t("guide.intro2")}</p>
        <p>{t("guide.intro3")}</p>
        <p style={{ marginBottom: 0 }}>{t("guide.intro4")}</p>
      </div>

      <div className="admin-panel">
        <h3>{t("guide.agenda")}</h3>
        <p className="hint" style={{ marginTop: 0 }}>
          {t("guide.agendaIntro")}
        </p>
        <p>
          <strong>{t("guide.agendaFirst15")}</strong> &mdash; {t("guide.agendaFirst15Text")}
        </p>
        <p>
          <strong>{t("guide.introduction")}</strong> &mdash; {t("guide.agendaIntroText")}
        </p>
        <p>
          <strong>{t("guide.agendaOpen")}</strong> &mdash; {t("guide.agendaOpenText")}
        </p>
        <p style={{ marginBottom: 0 }}>
          <strong>{t("guide.agendaConclusion")}</strong> &mdash; {t("guide.agendaConclusionText")}
        </p>
      </div>

      <div className="admin-panel">
        <h3>{t("guide.guidelines")}</h3>
        <ol
          style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 14 }}
        >
          <li>
            <strong>{t("guide.rule1Bold")}</strong> {t("guide.rule1")}
          </li>
          <li>
            <Trans k="guide.rule2" values={{ group: <strong>{t("guide.rule2Bold")}</strong> }} />
          </li>
          <li>
            <strong>{t("guide.rule3Bold")}</strong> {t("guide.rule3")}
          </li>
          <li>
            <strong>{t("guide.rule4Bold")}</strong> {t("guide.rule4")}
          </li>
          <li>
            <Trans k="guide.rule5" values={{ dont: <strong>{t("guide.rule5Bold")}</strong> }} />
          </li>
        </ol>
      </div>

      <div className="admin-panel">
        <h3>{t("guide.about")}</h3>
        <p>{t("guide.mission")}</p>
        <p>
          <Trans
            k="guide.learnMore"
            values={{
              site: (
                <a href="https://www.practicalphilosophy.club" target="_blank" rel="noreferrer">
                  practicalphilosophy.club
                </a>
              ),
            }}
          />
        </p>
        <p>{t("guide.charity")}</p>
        <a
          className="btn outline"
          href="https://www.practicalphilosophy.club/contribute"
          target="_blank"
          rel="noreferrer"
        >
          {t("group.donate")}
        </a>
      </div>
    </div>
  );
}
