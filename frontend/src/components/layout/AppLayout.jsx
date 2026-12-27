import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { WifiOff } from "lucide-react";
import Navbar from "./Navbar.jsx";
import MobileBottomNav from "./MobileBottomNav.jsx";
import Footer from "./Footer.jsx";

export default function AppLayout() {
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-bg text-ink">
      <Navbar />
      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-danger/35 bg-danger/10 px-4 py-2 text-center text-xs font-medium text-danger"
        >
          <span className="inline-flex items-center gap-2">
            <WifiOff className="h-3.5 w-3.5" />
            You are offline. Live updates will resume automatically when
            reconnected.
          </span>
        </div>
      )}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
        <Outlet />
      </main>
      <Footer />
      <MobileBottomNav />
    </div>
  );
}
