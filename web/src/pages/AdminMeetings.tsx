import { AdminMeetingsView } from "../components/AdminMeetingsView";

// "Upcoming Meetings" - see AdminMeetingsView.tsx for the shared table/
// filter/bulk-action core it shares with AdminPastMeetings.tsx.
export function AdminMeetings() {
  return <AdminMeetingsView mode="upcoming" />;
}
