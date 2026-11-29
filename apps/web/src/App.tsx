import { lazy, Suspense, useEffect, useState } from "react";
import { HashRouter, Route, Routes, useParams } from "react-router-dom";
import { getAuthStatus, getUser, returnToAdmin, type ImpersonatedBy } from "./api";
import { applyAppTheme } from "./components/cardColors";
import { SplashScreen } from "./components/SplashScreen";
import Login from "./pages/Login";
import Onboarding from "./pages/Onboarding";
import { FloatingWorkoutBar } from "./components/FloatingWorkoutBar";
import { OfflineSyncBadge } from "./components/OfflineSyncBadge";
import { DevBadge } from "./components/DevBadge";
import { ScrollToTop } from "./components/ScrollToTop";
import { SwipeTabNavigator } from "./components/SwipeTabNavigator";
import { clearWorkoutNotification, clearActivityNotification } from "./lib/workoutNotification";
import { installGlobalTapHaptics } from "./lib/haptics";
import { I18nProvider } from "./i18n/I18nContext";
import { AdminGuard } from "./components/AdminGuard";

// Every route below is code-split (one JS chunk per page, fetched on first
// visit) instead of bundled into the single ~1.3MB chunk Vite was warning
// about on every build — most of that weight is pages a given session never
// opens (settings sub-pages, the block/power-split builders, admin). Login
// and Onboarding stay eager imports above since they're the very first thing
// an unauthenticated session needs, before the router (and Suspense fallback)
// even mounts — splitting those would just add a loading flash with no
// payload win.
const Home = lazy(() => import("./pages/Home"));
const GoalNudge = lazy(() => import("./pages/GoalNudge"));
const WorkoutHub = lazy(() => import("./pages/WorkoutHub"));
const StartWorkout = lazy(() => import("./pages/StartWorkout"));
const RoutinesManage = lazy(() => import("./pages/RoutinesManage"));
const ActivitiesPicker = lazy(() => import("./pages/ActivitiesPicker"));
const ExerciseLibraryPage = lazy(() => import("./pages/ExerciseLibraryPage"));
const StretchesPage = lazy(() => import("./pages/StretchesPage"));
const TipsLibrary = lazy(() => import("./pages/TipsLibrary"));
const TipCategoryPage = lazy(() => import("./pages/TipCategoryPage"));
const TipDetail = lazy(() => import("./pages/TipDetail"));
const ExerciseDetail = lazy(() => import("./pages/ExerciseDetail"));
const ExercisePickerPage = lazy(() => import("./pages/ExercisePickerPage"));
const AddActivityPickerPage = lazy(() => import("./pages/AddActivityPickerPage"));
const ExploreProgramDetail = lazy(() => import("./pages/ExploreProgramDetail"));
const ExplorePage = lazy(() => import("./pages/ExplorePage"));
const ProgramGenerator = lazy(() => import("./pages/ProgramGenerator"));
const BlockBuilder = lazy(() => import("./pages/BlockBuilder"));
const PlanBuilder = lazy(() => import("./pages/PlanBuilder"));
const PowerSplitHub = lazy(() => import("./pages/PowerSplitHub"));
const PowerSplitWeeksPage = lazy(() => import("./pages/PowerSplitWeeks"));
const PowerSplitBlockPage = lazy(() => import("./pages/PowerSplitBlock"));
const PowerSplitSheet = lazy(() => import("./pages/PowerSplitSheet"));
const PowerSplitHealthPage = lazy(() => import("./pages/PowerSplitHealth"));
const BodybuildingHub = lazy(() => import("./pages/BodybuildingHub"));
const BodybuildingWeeks = lazy(() => import("./pages/BodybuildingWeeks"));
const BodybuildingWeek = lazy(() => import("./pages/BodybuildingWeek"));
const BodybuildingSheet = lazy(() => import("./pages/BodybuildingSheet"));
const BodybuildingHealth = lazy(() => import("./pages/BodybuildingHealth"));
const WorkoutBuilderPage = lazy(() => import("./pages/WorkoutBuilderPage"));
const Profile = lazy(() => import("./pages/Profile"));
const Progress = lazy(() => import("./pages/Progress"));
const PublicProfile = lazy(() => import("./pages/PublicProfile"));
const PublicRoutineDetail = lazy(() => import("./pages/PublicRoutineDetail"));
const FindFriends = lazy(() => import("./pages/FindFriends"));
const Notifications = lazy(() => import("./pages/Notifications"));
const ActiveSession = lazy(() => import("./pages/ActiveSession"));
const ActiveActivity = lazy(() => import("./pages/ActiveActivity"));

// Both pages key a pile of session-scoped state off `id` (rest timers, pause
// state, timing state, removed-slots, etc.) via one-time lazy useState
// initializers read from sessionStorage/localStorage — correct only if the
// component actually remounts when `id` changes. React Router reuses the
// same component instance across navigations within the same <Route> (same
// path pattern, different param), so going from one workout/activity
// straight to another in-app (e.g. live workout -> Profile -> a different
// past workout) left all of that state holding the FIRST id's values while
// the page displayed the second id's data — including the live workout's
// own elapsed/pause state, which is why its timer could look permanently
// stuck/gone even back on its own page. Keying by `id` forces a full
// unmount/remount on every id change, same as a hard navigation would.
function ActiveSessionRoute() {
  const { id } = useParams<{ id: string }>();
  return <ActiveSession key={id} />;
}
function ActiveActivityRoute() {
  const { id } = useParams<{ id: string }>();
  return <ActiveActivity key={id} />;
}
const CreateRoutine = lazy(() => import("./pages/CreateRoutine"));
const Settings = lazy(() => import("./pages/Settings"));
const AccountSettings = lazy(() => import("./pages/AccountSettings"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminTips = lazy(() => import("./pages/AdminTips"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const AdminInvites = lazy(() => import("./pages/AdminInvites"));
const AdminAuditLog = lazy(() => import("./pages/AdminAuditLog"));
const AdminUserDetail = lazy(() => import("./pages/AdminUserDetail"));
const AdminUserPremium = lazy(() => import("./pages/AdminUserPremium"));
const AdminExerciseDuplicates = lazy(() => import("./pages/AdminExerciseDuplicates"));
const ThemeSettings = lazy(() => import("./pages/ThemeSettings"));
const DataSettings = lazy(() => import("./pages/DataSettings"));
const AboutSettings = lazy(() => import("./pages/AboutSettings"));
const ParametersSettings = lazy(() => import("./pages/ParametersSettings"));
const TrashSettings = lazy(() => import("./pages/TrashSettings"));
const ReadMeSettings = lazy(() => import("./pages/ReadMeSettings"));

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [authState, setAuthState] = useState<"checking" | "authed" | "unauthed">("checking");
  // A signed-up account with no `handle` yet hasn't finished the minimal
  // profile step (username/name/age/birthday) — gate the whole app behind
  // that one-time screen instead of dumping them straight into a mostly-
  // blank Home feed.
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [language, setLanguage] = useState("en");
  // Non-null only while an admin is actively "viewing as" this account — the
  // admin's own identity (who "Return to admin" goes back to), used only to
  // decide whether to show the banner. The name displayed in the banner
  // itself is the CURRENT user (the account being viewed as), not this one.
  const [impersonatedBy, setImpersonatedBy] = useState<ImpersonatedBy | null>(null);
  const [viewingAsName, setViewingAsName] = useState<string | null>(null);

  useEffect(() => {
    getAuthStatus()
      .then((r) => {
        setAuthState(r.authenticated ? "authed" : "unauthed");
        setNeedsOnboarding(r.authenticated && !r.user?.handle);
        setImpersonatedBy(r.impersonatedBy ?? null);
        setViewingAsName(r.impersonatedBy ? r.user?.name || r.user?.handle || r.user?.email || null : null);
      })
      .catch(() => setAuthState("unauthed"));
  }, []);

  // Workout/activity notifications are disabled (see lib/workoutNotification),
  // but a tag'd notification shown before that change was made would otherwise
  // just sit in the shade forever since nothing ever updates/closes it again —
  // dismiss any leftover one on app open.
  useEffect(() => {
    clearWorkoutNotification().catch(() => {});
    clearActivityNotification().catch(() => {});
  }, []);

  useEffect(() => {
    installGlobalTapHaptics();
  }, []);

  // Whole-app accent sync: whatever card color the user picked in Account
  // Settings recolors every var(--neon)/var(--color-accent*) use across the
  // app (buttons, icons, progress bars), not just the profile card.
  useEffect(() => {
    if (authState !== "authed") return;
    getUser()
      .then((u) => {
        applyAppTheme(u.cardColor, true);
        setLanguage(u.language);
      })
      .catch(() => {});
  }, [authState]);

  if (authState === "checking") {
    return <div className="min-h-screen" style={{ background: "var(--color-bg)" }} />;
  }

  if (authState === "unauthed") {
    return (
      <Login
        onSuccess={(user) => {
          setAuthState("authed");
          setNeedsOnboarding(!user.handle);
        }}
      />
    );
  }

  if (needsOnboarding) {
    return <Onboarding onDone={() => setNeedsOnboarding(false)} />;
  }

  return (
    <I18nProvider language={language}>
    <HashRouter>
      <ScrollToTop />
      <SwipeTabNavigator />
      {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
      <DevBadge />
      <OfflineSyncBadge />
      <div style={impersonatedBy ? { paddingTop: "calc(40px + env(safe-area-inset-top))" } : undefined}>
      <Suspense fallback={<div className="min-h-screen" style={{ background: "var(--color-bg)" }} />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/goal-nudge" element={<GoalNudge />} />
        <Route path="/workout" element={<WorkoutHub />} />
        <Route path="/workout/start" element={<StartWorkout />} />
        <Route path="/workout/explore" element={<ExplorePage />} />
        <Route path="/workout/explore/:id" element={<ExploreProgramDetail />} />
        <Route path="/workout/generate" element={<ProgramGenerator />} />
        <Route path="/workout/block" element={<BlockBuilder />} />
        <Route path="/workout/plans" element={<PlanBuilder />} />
        <Route path="/workout/power-split" element={<PowerSplitHub />} />
        <Route path="/workout/power-split/:id" element={<PowerSplitWeeksPage />} />
        <Route path="/workout/power-split/:id/week/:weekNumber" element={<PowerSplitBlockPage />} />
        <Route path="/workout/power-split/:id/week/:weekNumber/sheet" element={<PowerSplitSheet />} />
        <Route path="/workout/power-split/:id/health" element={<PowerSplitHealthPage />} />
        <Route path="/workout/bodybuilding" element={<BodybuildingHub />} />
        <Route path="/workout/bodybuilding/weeks" element={<BodybuildingWeeks />} />
        <Route path="/workout/bodybuilding/week/:weekNumber" element={<BodybuildingWeek />} />
        <Route path="/workout/bodybuilding/week/:weekNumber/sheet" element={<BodybuildingSheet />} />
        <Route path="/workout/bodybuilding/health" element={<BodybuildingHealth />} />
        <Route path="/workout/routines" element={<RoutinesManage />} />
        <Route path="/workout/activities" element={<ActivitiesPicker />} />
        <Route path="/workout/library" element={<ExerciseLibraryPage />} />
        <Route path="/workout/stretches" element={<StretchesPage />} />
        <Route path="/tips" element={<TipsLibrary />} />
        <Route path="/tips/category/:id" element={<TipCategoryPage />} />
        <Route path="/tips/:id" element={<TipDetail />} />
        <Route path="/workout/library/pick" element={<ExercisePickerPage />} />
        <Route path="/activities/pick" element={<AddActivityPickerPage />} />
        <Route path="/workout/builder" element={<WorkoutBuilderPage />} />
        <Route path="/exercise/:exerciseId" element={<ExerciseDetail />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/u/:handle" element={<PublicProfile />} />
        <Route path="/routine/:id/view" element={<PublicRoutineDetail />} />
        <Route path="/friends" element={<FindFriends />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/session/:id" element={<ActiveSessionRoute />} />
        <Route path="/activity/:id" element={<ActiveActivityRoute />} />
        <Route path="/routines/new" element={<CreateRoutine />} />
        <Route path="/routines/:id/edit" element={<CreateRoutine />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/account" element={<AccountSettings />} />
        <Route
          path="/settings/admin"
          element={
            <AdminGuard>
              <AdminDashboard />
            </AdminGuard>
          }
        />
        <Route
          path="/settings/admin/users"
          element={
            <AdminGuard>
              <AdminUsers />
            </AdminGuard>
          }
        />
        <Route
          path="/settings/admin/users/:id"
          element={
            <AdminGuard>
              <AdminUserDetail />
            </AdminGuard>
          }
        />
        <Route
          path="/settings/admin/users/:id/premium"
          element={
            <AdminGuard>
              <AdminUserPremium />
            </AdminGuard>
          }
        />
        <Route
          path="/settings/admin/invites"
          element={
            <AdminGuard>
              <AdminInvites />
            </AdminGuard>
          }
        />
        <Route
          path="/settings/admin/exercise-cleanup"
          element={
            <AdminGuard>
              <AdminExerciseDuplicates />
            </AdminGuard>
          }
        />
        <Route
          path="/settings/admin/audit"
          element={
            <AdminGuard>
              <AdminAuditLog />
            </AdminGuard>
          }
        />
        <Route
          path="/settings/admin/tips"
          element={
            <AdminGuard>
              <AdminTips />
            </AdminGuard>
          }
        />
        <Route path="/settings/theme" element={<ThemeSettings />} />
        <Route path="/settings/data" element={<DataSettings />} />
        <Route path="/settings/about" element={<AboutSettings />} />
        <Route path="/settings/parameters" element={<ParametersSettings />} />
        <Route path="/settings/trash" element={<TrashSettings />} />
        <Route path="/settings/readme" element={<ReadMeSettings />} />
      </Routes>
      </Suspense>
      </div>
      {impersonatedBy && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            zIndex: 200,
            padding: "10px 16px",
            paddingTop: "max(10px, env(safe-area-inset-top))",
            background: "var(--neon)",
            color: "#000",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span>Viewing as {viewingAsName}</span>
          <button
            onClick={async () => {
              await returnToAdmin().catch(() => {});
              window.location.hash = "#/settings/admin/users";
              window.location.reload();
            }}
            style={{ background: "#000", color: "#fff", border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 13, fontWeight: 600 }}
          >
            Return to admin
          </button>
        </div>
      )}
      <FloatingWorkoutBar />
    </HashRouter>
    </I18nProvider>
  );
}
