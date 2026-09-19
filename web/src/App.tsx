import { Navigate, Route, Routes } from "react-router-dom";
import { Header } from "./components/Header";
import { RequireAuth } from "./components/RequireAuth";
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

export function App() {
  return (
    <>
      <Header />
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
          path="/admin/weekly-topic"
          element={
            <RequireAuth>
              <AdminWeeklyTopic />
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
    </>
  );
}
