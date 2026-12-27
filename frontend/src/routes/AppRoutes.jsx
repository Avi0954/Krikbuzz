import { Route, Routes } from "react-router-dom";
import AppLayout from "../components/layout/AppLayout.jsx";
import { MatchStreamOutlet } from "../context/MatchStreamContext.jsx";
import AdminPage from "../pages/AdminPage.jsx";
import AdminSimulatorPage from "../pages/AdminSimulatorPage.jsx";
import AskMatchPage from "../pages/AskMatchPage.jsx";
import FanZonePage from "../pages/FanZonePage.jsx";
import HomePage from "../pages/HomePage.jsx";
import LeaderboardPage from "../pages/LeaderboardPage.jsx";
import LiveMatchPage from "../pages/LiveMatchPage.jsx";
import LoginPage from "../pages/LoginPage.jsx";
import NotFoundPage from "../pages/NotFoundPage.jsx";
import PredictPage from "../pages/PredictPage.jsx";
import ProfilePage from "../pages/ProfilePage.jsx";
import ScorecardPage from "../pages/ScorecardPage.jsx";
import SignupPage from "../pages/SignupPage.jsx";
import { RequireAdmin, RequireAuth } from "./RouteGuards.jsx";

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />

        {/* Single shared WebSocket + state session per active match */}
        <Route path="/match/:id" element={<MatchStreamOutlet />}>
          <Route index element={<LiveMatchPage />} />
          <Route path="scorecard" element={<ScorecardPage />} />
          <Route path="leaderboard" element={<LeaderboardPage />} />
          <Route path="fans" element={<FanZonePage />} />
          <Route path="ask" element={<AskMatchPage />} />
          <Route element={<RequireAuth />}>
            <Route path="predict" element={<PredictPage />} />
          </Route>
        </Route>

        {/* Authenticated user profile */}
        <Route element={<RequireAuth />}>
          <Route path="/profile" element={<ProfilePage />} />
        </Route>

        {/* Admin-only operations */}
        <Route element={<RequireAdmin />}>
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/admin/simulator" element={<AdminSimulatorPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
