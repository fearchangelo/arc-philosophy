import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Sidebar } from "./components/Sidebar";
import { RequireAuth } from "./components/RequireAuth";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Login } from "./pages/Login";
import { PhoneLogin } from "./pages/PhoneLogin";
import { Callback } from "./pages/Callback";
import { ChapterDirectory } from "./pages/ChapterDirectory";
import { ChapterChat } from "./pages/ChapterChat";
import { AdminAuditLog } from "./pages/AdminAuditLog";
import { NewChapter } from "./pages/NewChapter";
import { EditChapter } from "./pages/EditChapter";
import { AdminWeeklyTopic } from "./pages/AdminWeeklyTopic";
import { AdminAnalytics } from "./pages/AdminAnalytics";
import { AdminCollation } from "./pages/AdminCollation";
import { AdminTopicCatalog } from "./pages/AdminTopicCatalog";
import { AdminMeetingHistory } from "./pages/AdminMeetingHistory";
import { ChapterMembers } from "./pages/ChapterMembers";
import { Profile } from "./pages/Profile";

export function App() {
  const location = useLocation();
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        {/* Keyed on pathname so navigating away from a crashed page (via
            the sidebar, which lives outside this boundary) remounts a
            fresh boundary instead of staying stuck on the error screen. */}
        <ErrorBoundary key={location.pathname}>
          <Routes>
            <Route path="/" element={<Navigate to="/chapters" replace />} />
            <Route path="/login" element={<Login />} />
            <Route path="/login/phone" element={<PhoneLogin />} />
            <Route path="/callback" element={<Callback />} />
            <Route
              path="/chapters"
              element={
                <RequireAuth>
                  <ChapterDirectory />
                </RequireAuth>
              }
            />
            <Route
              path="/chapters/new"
              element={
                <RequireAuth>
                  <NewChapter />
                </RequireAuth>
              }
            />
            <Route
              path="/chapters/:chapterId"
              element={
                <RequireAuth>
                  <ChapterChat />
                </RequireAuth>
              }
            />
            <Route
              path="/chapters/:chapterId/edit"
              element={
                <RequireAuth>
                  <EditChapter />
                </RequireAuth>
              }
            />
            <Route
              path="/chapters/:chapterId/members"
              element={
                <RequireAuth>
                  <ChapterMembers />
                </RequireAuth>
              }
            />
            <Route
              path="/profile"
              element={
                <RequireAuth>
                  <Profile />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/weekly-topic"
              element={
                <RequireAuth>
                  <AdminWeeklyTopic />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/meeting-history"
              element={
                <RequireAuth>
                  <AdminMeetingHistory />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/audit-log"
              element={
                <RequireAuth>
                  <AdminAuditLog />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/analytics"
              element={
                <RequireAuth>
                  <AdminAnalytics />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/collation"
              element={
                <RequireAuth>
                  <AdminCollation />
                </RequireAuth>
              }
            />
            <Route
              path="/topic-catalog"
              element={
                <RequireAuth>
                  <AdminTopicCatalog />
                </RequireAuth>
              }
            />
          </Routes>
        </ErrorBoundary>
      </main>
    </div>
  );
}
