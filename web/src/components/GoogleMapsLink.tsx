import { t } from "../i18n";
// "View on Google Maps" - the one interaction point for an address
// anywhere addresses are shown as plain text or as a non-interactive map
// preview (.location-map has pointer-events: none - see index.css).
// Centralized so this doesn't drift into slightly different copy/markup
// per page.
export function GoogleMapsLink({ address }: { address: string }) {
  return (
    <a
      className="hint"
      style={{ display: "inline-block", marginTop: 4 }}
      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
      target="_blank"
      rel="noreferrer"
    >
      {t("meeting.viewOnMaps")}
    </a>
  );
}
