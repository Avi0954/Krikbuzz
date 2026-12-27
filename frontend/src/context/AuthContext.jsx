import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import apiClient, { TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from "../api/client.js";

const AuthContext = createContext(null);

function readStoredUser() {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY));
  const [user, setUser] = useState(() => readStoredUser());

  const persistSession = useCallback((nextToken, nextUser) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(nextUser));
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    const onExpired = () => clearSession();
    window.addEventListener("krikbuzz:auth-expired", onExpired);
    return () => window.removeEventListener("krikbuzz:auth-expired", onExpired);
  }, [clearSession]);

  const login = useCallback(
    async ({ email, password }) => {
      const { data } = await apiClient.post("/auth/login", { email, password });
      persistSession(data.token, data.user);
      return data.user;
    },
    [persistSession]
  );

  const signup = useCallback(
    async ({ name, email, password }) => {
      const { data } = await apiClient.post("/auth/signup", {
        name,
        email,
        password,
      });
      persistSession(data.token, data.user);
      return data.user;
    },
    [persistSession]
  );

  const value = useMemo(
    () => ({
      token,
      user,
      isAuthenticated: Boolean(token && user),
      isAdmin: user?.role === "admin",
      login,
      signup,
      logout: clearSession,
    }),
    [token, user, login, signup, clearSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
