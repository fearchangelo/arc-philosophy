import { Navigate, Route, Routes } from "react-router-dom";
import { Header } from "./components/Header";
import { RequireAuth } from "./components/RequireAuth";
import { Login } from "./pages/Login";
import { Callback } from "./pages/Callback";
import { ChapterDirectory } from "./pages/ChapterDirectory";
import { ChapterChat } from "./pages/ChapterChat";
import { AdminAuditLog } from "./pages/AdminAuditLog";

export function App() {
  return (
    <>
      <Header />
      <Routes>
        <Route path="/" element={<Navigate to="/chapters" replace />} />
        <Route path="/login" element={<Login />} />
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
          path="/chapters/:chapterId"
          element={
            <RequireAuth>
              <ChapterChat />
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
      </Routes>
    </>
  );
}
