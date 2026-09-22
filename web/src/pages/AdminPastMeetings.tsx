import { AdminMeetingsView } from "../components/AdminMeetingsView";

// "Past Meetings" - see AdminMeetingsView.tsx for the shared table/filter/
// bulk-action core it shares with AdminMeetings.tsx ("Upcoming Meetings").
export function AdminPastMeetings() {
  return <AdminMeetingsView mode="past" />;
}
