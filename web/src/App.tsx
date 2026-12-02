import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { getIdToken } from "./lib/auth";
import { isLanguage, t } from "./i18n";
import { registerPush, startNativeListeners } from "./lib/native";
import { syncLanguageWithProfile } from "./lib/languagePreference";
import { TopNav } from "./components/TopNav";
import { RequireAuth } from "./components/RequireAuth";
import { RequireFacilitator } from "./components/RequireFacilitator";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { IntroOnboarding, useIntroOnboarding } from "./components/IntroOnboarding";
import { PageReadyGate, usePageLoading } from "./lib/pageReady";
import { Login } from "./pages/Login";
import { PhoneLogin } from "./pages/PhoneLogin";
import { EmailLogin } from "./pages/EmailLogin";
import { PHONE_SIGNIN_ENABLED } from "./lib/phone-auth";
import { Callback } from "./pages/Callback";
import { LegalPage } from "./pages/LegalPage";
import { Home } from "./pages/Home";
import { ChapterDirectory } from "./pages/ChapterDirectory";
import { ChapterChat } from "./pages/ChapterChat";
import { MeetingDetail } from "./pages/MeetingDetail";
import { Notifications } from "./pages/Notifications";
import { Inbox } from "./pages/Inbox";
import { InboxThread } from "./pages/InboxThread";
import { NewInboxMessage } from "./pages/NewInboxMessage";
import { OnboardingWelcome } from "./pages/OnboardingWelcome";
import { NearbyMeetings } from "./pages/NearbyMeetings";
import { MyMeetings } from "./pages/MyMeetings";
import { HistoryTracker } from "./components/BackLink";
import { ChapterMeetings } from "./pages/ChapterMeetings";
import { Profile } from "./pages/Profile";
import { Suspended } from "./pages/Suspended";
import { useSuspended } from "./lib/suspension";

// Admin, Facilitator and editing screens are their own chunks, fetched on
// first use: a member (or a signed-out visitor on a shared link) only
// downloads the screens they can actually open. The Markdown renderer is
// split the same way (components/Markdown.tsx).
const AdminAuditLog = lazy(() =>
  import("./pages/AdminAuditLog").then((m) => ({ default: m.AdminAuditLog })),
);
const NewChapter = lazy(() =>
  import("./pages/NewChapter").then((m) => ({ default: m.NewChapter })),
);
const EditChapter = lazy(() =>
  import("./pages/EditChapter").then((m) => ({ default: m.EditChapter })),
);
const AdminWeeklyTopic = lazy(() =>
  import("./pages/AdminWeeklyTopic").then((m) => ({ default: m.AdminWeeklyTopic })),
);
const AdminAnalytics = lazy(() =>
  import("./pages/AdminAnalytics").then((m) => ({ default: m.AdminAnalytics })),
);
const AdminCollation = lazy(() =>
  import("./pages/AdminCollation").then((m) => ({ default: m.AdminCollation })),
);
const AdminTopicCatalog = lazy(() =>
  import("./pages/AdminTopicCatalog").then((m) => ({ default: m.AdminTopicCatalog })),
);
const NewTopicCatalogEntry = lazy(() =>
  import("./pages/NewTopicCatalogEntry").then((m) => ({ default: m.NewTopicCatalogEntry })),
);
const EditTopicCatalogEntry = lazy(() =>
  import("./pages/EditTopicCatalogEntry").then((m) => ({ default: m.EditTopicCatalogEntry })),
);
const AdminMeetings = lazy(() =>
  import("./pages/AdminMeetings").then((m) => ({ default: m.AdminMeetings })),
);
const AdminPastMeetings = lazy(() =>
  import("./pages/AdminPastMeetings").then((m) => ({ default: m.AdminPastMeetings })),
);
const AdminUsers = lazy(() =>
  import("./pages/AdminUsers").then((m) => ({ default: m.AdminUsers })),
);
const AdminFeatureFlags = lazy(() =>
  import("./pages/AdminFeatureFlags").then((m) => ({ default: m.AdminFeatureFlags })),
);
const AdminTopicSuggestions = lazy(() =>
  import("./pages/AdminTopicSuggestions").then((m) => ({ default: m.AdminTopicSuggestions })),
);
const MeetupGuide = lazy(() =>
  import("./pages/MeetupGuide").then((m) => ({ default: m.MeetupGuide })),
);
const ContactMembers = lazy(() =>
  import("./pages/ContactMembers").then((m) => ({ default: m.ContactMembers })),
);
const NewMeeting = lazy(() =>
  import("./pages/NewMeeting").then((m) => ({ default: m.NewMeeting })),
);
const RsvpQueue = lazy(() => import("./pages/RsvpQueue").then((m) => ({ default: m.RsvpQueue })));
const CheckIn = lazy(() => import("./pages/CheckIn").then((m) => ({ default: m.CheckIn })));
const RsvpReport = lazy(() =>
  import("./pages/RsvpReport").then((m) => ({ default: m.RsvpReport })),
);
const EditMeeting = lazy(() =>
  import("./pages/EditMeeting").then((m) => ({ default: m.EditMeeting })),
);

// While a chunk loads, the page gate (lib/pageReady.tsx) keeps holding the
// page, exactly as it does for the page's own first fetches.
function LazyFallback() {
  usePageLoading(true);
  return null;
}

// A shared link in the sharer's language - /pt/chapters/<id>[/meetings/<date>]
// (lib/share.ts). i18n already picked that language up at startup (unless
// this visitor chose their own); this just moves on to the plain path.
function LocalizedLink() {
  const { lang, "*": rest } = useParams();
  const { search } = useLocation();
  if (!isLanguage(lang)) return <Navigate to="/" replace />;
  return <Navigate to={`/chapters/${rest ?? ""}${search}`} replace />;
}

// What a suspended account can still open (lib/suspension.ts): its own
// profile, the legal pages its suspension notice links to, and signing
// in or out. Everything else shows Suspended.tsx instead.
const SUSPENDED_PATHS = /^\/(profile|terms|privacy|community-guidelines|login|callback)(\/|$)/;

export function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const signedIn = Boolean(getIdToken());
  const suspended = useSuspended() && signedIn;

  // The iOS/Android app (mobile/): sign-in return trips, push taps and
  // shared links route through here; push registration once signed in.
  // No-ops in a browser.
  useEffect(() => {
    startNativeListeners(navigate);
  }, [navigate]);
  useEffect(() => {
    if (signedIn && !suspended) void registerPush();
  }, [signedIn, suspended]);
  // Just signed in (or opened signed in): the profile's language, or the
  // one picked on the sign-in screen, which is then saved to the profile.
  useEffect(() => {
    if (signedIn) void syncLanguageWithProfile();
  }, [signedIn]);
  const [showIntro, introDone] = useIntroOnboarding(signedIn);
  return (
    <div className="app-shell">
      {/* Not mid sign-in: the return trip would land under it. */}
      {showIntro && location.pathname !== "/callback" && <IntroOnboarding onDone={introDone} />}
      <TopNav />
      <main className="app-main">
        {/* Keyed on pathname so navigating away from a crashed page (via
            the nav bar, which lives outside this boundary) remounts a
            fresh boundary instead of staying stuck on the error screen. */}
        <ErrorBoundary key={location.pathname}>
          <PageReadyGate key={location.pathname}>
            <HistoryTracker />
            <Suspense fallback={<LazyFallback />}>
              {suspended && !SUSPENDED_PATHS.test(location.pathname) ? (
                <Suspended />
              ) : (
                <Routes>
                  <Route
                    path="/"
                    element={
                      <RequireAuth>
                        <Home />
                      </RequireAuth>
                    }
                  />
                  <Route path="/login" element={<Login />} />
                  {/* Phone sign-in is DISABLED for now - see lib/phone-auth.ts. */}
                  <Route
                    path="/login/phone"
                    element={
                      PHONE_SIGNIN_ENABLED ? <PhoneLogin /> : <Navigate to="/login" replace />
                    }
                  />
                  <Route path="/login/email" element={<EmailLogin />} />
                  <Route path="/callback" element={<Callback />} />
                  <Route path="/:lang/chapters/*" element={<LocalizedLink />} />
                  <Route
                    path="/terms"
                    element={<LegalPage doc="terms" title={t("legal.terms")} />}
                  />
                  <Route
                    path="/privacy"
                    element={<LegalPage doc="privacy" title={t("legal.privacy")} />}
                  />
                  <Route
                    path="/community-guidelines"
                    element={<LegalPage doc="guidelines" title={t("legal.guidelines")} />}
                  />
                  <Route
                    path="/chapters"
                    // Public - browsing groups works signed-out too (backend:
                    // infra/lib/constructs/api.ts's publicRoutes). No
                    // RequireAuth: ChapterDirectory.tsx itself renders whatever
                    // a signed-out caller can actually see.
                    element={<ChapterDirectory />}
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
                    // Public - see the /chapters route's comment above. A
                    // shared group link needs to work for a signed-out visitor.
                    element={<ChapterChat />}
                  />
                  <Route
                    path="/chapters/:chapterId/edit"
                    element={
                      <RequireAuth>
                        <EditChapter />
                      </RequireAuth>
                    }
                  />
                  <Route path="/chapters/:chapterId/meetings" element={<ChapterMeetings />} />
                  <Route
                    path="/chapters/:chapterId/meetings/:date"
                    // Public - see the /chapters route's comment above. A
                    // shared meeting link needs to work for a signed-out
                    // recipient (MeetingDetail.tsx's Share button).
                    element={<MeetingDetail />}
                  />
                  <Route
                    path="/chapters/:chapterId/meetings/:date/edit"
                    element={
                      <RequireAuth>
                        <EditMeeting />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/chapters/:chapterId/meetings/:date/rsvps"
                    element={
                      <RequireAuth>
                        <RsvpQueue />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/chapters/:chapterId/meetings/:date/check-in"
                    element={
                      <RequireAuth>
                        <CheckIn />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/chapters/:chapterId/rsvp-report"
                    element={
                      <RequireAuth>
                        <RsvpReport />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/chapters/:chapterId/welcome"
                    element={
                      <RequireAuth>
                        <OnboardingWelcome />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/meetings/nearby"
                    element={
                      <RequireAuth>
                        <NearbyMeetings />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/meetings/new"
                    element={
                      <RequireAuth>
                        <RequireFacilitator>
                          <NewMeeting />
                        </RequireFacilitator>
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/meetings/mine"
                    element={
                      <RequireAuth>
                        <MyMeetings />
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
                    path="/notifications"
                    element={
                      <RequireAuth>
                        <Notifications />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/inbox"
                    element={
                      <RequireAuth>
                        <Inbox />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/inbox/new"
                    element={
                      <RequireAuth>
                        <NewInboxMessage />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/inbox/contact"
                    element={
                      <RequireAuth>
                        <ContactMembers />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/inbox/:threadId"
                    element={
                      <RequireAuth>
                        <InboxThread />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/chapters/:chapterId/contact"
                    element={
                      <RequireAuth>
                        <ContactMembers />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/guide"
                    element={
                      <RequireAuth>
                        <MeetupGuide />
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
                    path="/admin/meetings"
                    element={
                      <RequireAuth>
                        <AdminMeetings />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/admin/meetings/past"
                    element={
                      <RequireAuth>
                        <AdminPastMeetings />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/admin/users"
                    element={
                      <RequireAuth>
                        <AdminUsers />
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
                        <RequireFacilitator>
                          <AdminTopicCatalog />
                        </RequireFacilitator>
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/topic-catalog/new"
                    element={
                      <RequireAuth>
                        <RequireFacilitator>
                          <NewTopicCatalogEntry />
                        </RequireFacilitator>
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/topic-catalog/:slug/edit"
                    element={
                      <RequireAuth>
                        <RequireFacilitator>
                          <EditTopicCatalogEntry />
                        </RequireFacilitator>
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/admin/feature-flags"
                    element={
                      <RequireAuth>
                        <AdminFeatureFlags />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/admin/topic-suggestions"
                    element={
                      <RequireAuth>
                        <AdminTopicSuggestions />
                      </RequireAuth>
                    }
                  />
                </Routes>
              )}
            </Suspense>
          </PageReadyGate>
        </ErrorBoundary>
      </main>
    </div>
  );
}
