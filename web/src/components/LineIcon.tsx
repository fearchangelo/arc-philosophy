// Line icons for the meeting and group pages' info rows and action tiles
// (MeetingDetail.tsx, ChapterChat.tsx) - stroked in currentColor.
export function LineIcon({
  name,
}: {
  name:
    | "calendar"
    | "calendarAdd"
    | "pin"
    | "people"
    | "person"
    | "print"
    | "edit"
    | "share"
    | "cancel"
    | "heart"
    | "leave"
    | "checklist"
    | "trash"
    | "book"
    | "question"
    | "mail"
    | "chevronDown"
    | "eye"
    | "eyeOff";
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(name === "calendar" || name === "calendarAdd") && (
        <>
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
          <path d="M8 3v4M16 3v4M3.5 10h17" />
          {name === "calendarAdd" && <path d="M12 13v5M9.5 15.5h5" />}
        </>
      )}
      {name === "pin" && (
        <>
          <path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z" />
          <circle cx="12" cy="9.8" r="2.4" />
        </>
      )}
      {name === "person" && (
        <>
          <circle cx="12" cy="8" r="3.6" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </>
      )}
      {name === "people" && (
        <>
          <circle cx="9" cy="8" r="3.2" />
          <path d="M3 19.5a6 6 0 0 1 12 0" />
          <path d="M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14a5.5 5.5 0 0 1 3.5 5.5" />
        </>
      )}
      {name === "edit" && <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" />}
      {name === "print" && (
        <>
          <path d="M6 9V3h12v6" />
          <rect x="3" y="9" width="18" height="8" rx="2" />
          <path d="M6 14h12v7H6z" />
        </>
      )}
      {name === "share" && (
        <>
          <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
          <path d="M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7" />
        </>
      )}
      {name === "heart" && (
        <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" />
      )}
      {name === "leave" && (
        <>
          <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14" />
          <path d="M10 8l-4 4 4 4M6 12h10" />
        </>
      )}
      {name === "checklist" && (
        <>
          <rect x="5" y="4" width="14" height="17" rx="2" />
          <path d="M9 4.5V3h6v1.5M8.5 12l2.2 2.2 4.8-4.7M8.5 17.5h7" />
        </>
      )}
      {name === "book" && (
        <>
          <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15.5H5.5A1.5 1.5 0 0 1 4 18V5.5z" />
          <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v15.5h5.5A1.5 1.5 0 0 0 20 18V5.5z" />
        </>
      )}
      {name === "question" && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01" />
        </>
      )}
      {name === "chevronDown" && <path d="m6 9 6 6 6-6" />}
      {name === "mail" && (
        <>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m3.5 6.5 8.5 6 8.5-6" />
        </>
      )}
      {name === "trash" && (
        <>
          <path d="M4.5 7h15M10 4h4M6.5 7l1 13h9l1-13" />
          <path d="M10 11v5.5M14 11v5.5" />
        </>
      )}
      {(name === "eye" || name === "eyeOff") && (
        <>
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
          <circle cx="12" cy="12" r="3" />
          {name === "eyeOff" && <path d="M4 4l16 16" />}
        </>
      )}
      {name === "cancel" && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="m9 9 6 6M15 9l-6 6" />
        </>
      )}
    </svg>
  );
}
