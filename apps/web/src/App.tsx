import { useEffect, useState } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { getAuthStatus, getUser } from "./api";
import { applyAppTheme } from "./components/cardColors";
import { SplashScreen } from "./components/SplashScreen";
import Login from "./pages/Login";
import Onboarding from "./pages/Onboarding";
import Home from "./pages/Home";
import GoalNudge from "./pages/GoalNudge";
import WorkoutHub from "./pages/WorkoutHub";
import StartWorkout from "./pages/StartWorkout";
import RoutinesManage from "./pages/RoutinesManage";
import ActivitiesPicker from "./pages/ActivitiesPicker";
import ExerciseLibraryPage from "./pages/ExerciseLibraryPage";
import ExerciseDetail from "./pages/ExerciseDetail";
import ExercisePickerPage from "./pages/ExercisePickerPage";
import AddActivityPickerPage from "./pages/AddActivityPickerPage";
import ExploreProgramDetail from "./pages/ExploreProgramDetail";
import ExplorePage from "./pages/ExplorePage";
import ProgramGenerator from "./pages/ProgramGenerator";
import BlockBuilder from "./pages/BlockBuilder";
import PowerSplitHub from "./pages/PowerSplitHub";
import PowerSplitBlockPage from "./pages/PowerSplitBlock";
import WorkoutBuilderPage from "./pages/WorkoutBuilderPage";
import MuscleNewWorkoutPage from "./pages/MuscleNewWorkoutPage";
import MuscleAppendPage from "./pages/MuscleAppendPage";
import Profile from "./pages/Profile";
import Progress from "./pages/Progress";
import PublicProfile from "./pages/PublicProfile";
import PublicRoutineDetail from "./pages/PublicRoutineDetail";
import FindFriends from "./pages/FindFriends";
import Notifications from "./pages/Notifications";
import ActiveSession from "./pages/ActiveSession";
import ActiveActivity from "./pages/ActiveActivity";
import CreateRoutine from "./pages/CreateRoutine";
import Settings from "./pages/Settings";
import AccountSettings from "./pages/AccountSettings";
import AdminUserDetail from "./pages/AdminUserDetail";
import ThemeSettings from "./pages/ThemeSettings";
import DataSettings from "./pages/DataSettings";
import AboutSettings from "./pages/AboutSettings";
import ParametersSettings from "./pages/ParametersSettings";
import TrashSettings from "./pages/TrashSettings";
import ReadMeSettings from "./pages/ReadMeSettings";
import { FloatingWorkoutBar } from "./components/FloatingWorkoutBar";
import { OfflineSyncBadge } from "./components/OfflineSyncBadge";
import { ScrollToTop } from "./components/ScrollToTop";
import { clearWorkoutNotification, clearActivityNotification } from "./lib/workoutNotification";
import { I18nProvider } from "./i18n/I18nContext";

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [authState, setAuthState] = useState<"checking" | "authed" | "unauthed">("checking");
  // A signed-up account with no `handle` yet hasn't finished the minimal
  // profile step (username/name/age/birthday) — gate the whole app behind
  // that one-time screen instead of dumping them straight into a mostly-
  // blank Home feed.
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [language, setLanguage] = useState("en");

  useEffect(() => {
    getAuthStatus()
      .then((r) => {
        setAuthState(r.authenticated ? "authed" : "unauthed");
        setNeedsOnboarding(r.authenticated && !r.user?.handle);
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

  // Whole-app accent sync: whatever card color the user picked in Account
  // Settings recolors every var(--neon)/var(--color-accent*) use across the
  // app (buttons, icons, progress bars), not just the profile card.
  useEffect(() => {
    if (authState !== "authed") return;
    getUser()
      .then((u) => {
        applyAppTheme(u.cardColor);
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
      {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
      <OfflineSyncBadge />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/goal-nudge" element={<GoalNudge />} />
        <Route path="/workout" element={<WorkoutHub />} />
        <Route path="/workout/start" element={<StartWorkout />} />
        <Route path="/workout/explore" element={<ExplorePage />} />
        <Route path="/workout/explore/:id" element={<ExploreProgramDetail />} />
        <Route path="/workout/generate" element={<ProgramGenerator />} />
        <Route path="/workout/block" element={<BlockBuilder />} />
        <Route path="/workout/power-split" element={<PowerSplitHub />} />
        <Route path="/workout/power-split/:id" element={<PowerSplitBlockPage />} />
        <Route path="/workout/routines" element={<RoutinesManage />} />
        <Route path="/workout/activities" element={<ActivitiesPicker />} />
        <Route path="/workout/library" element={<ExerciseLibraryPage />} />
        <Route path="/workout/library/pick" element={<ExercisePickerPage />} />
        <Route path="/activities/pick" element={<AddActivityPickerPage />} />
        <Route path="/workout/builder" element={<WorkoutBuilderPage />} />
        <Route path="/workout/muscle/:tag/start" element={<MuscleNewWorkoutPage />} />
        <Route path="/workout/muscle/:tag/append" element={<MuscleAppendPage />} />
        <Route path="/exercise/:exerciseId" element={<ExerciseDetail />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/u/:handle" element={<PublicProfile />} />
        <Route path="/routine/:id/view" element={<PublicRoutineDetail />} />
        <Route path="/friends" element={<FindFriends />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/session/:id" element={<ActiveSession />} />
        <Route path="/activity/:id" element={<ActiveActivity />} />
        <Route path="/routines/new" element={<CreateRoutine />} />
        <Route path="/routines/:id/edit" element={<CreateRoutine />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/account" element={<AccountSettings />} />
        <Route path="/settings/admin/users/:id" element={<AdminUserDetail />} />
        <Route path="/settings/theme" element={<ThemeSettings />} />
        <Route path="/settings/data" element={<DataSettings />} />
        <Route path="/settings/about" element={<AboutSettings />} />
        <Route path="/settings/parameters" element={<ParametersSettings />} />
        <Route path="/settings/trash" element={<TrashSettings />} />
        <Route path="/settings/readme" element={<ReadMeSettings />} />
      </Routes>
      <FloatingWorkoutBar />
    </HashRouter>
    </I18nProvider>
  );
}
