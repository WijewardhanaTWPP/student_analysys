import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getToken, setToken, onUnauthorized, installFetchInterceptor } from "../authClient";

// Install the Bearer/401 fetch interceptor once, before any component renders.
installFetchInterceptor();

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // "loading" while we restore a saved session, then authenticated/unauthenticated.
  const [status, setStatus] = useState("loading");

  const applyLogout = useCallback(() => {
    setToken(null);
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  // Any API 401 (expired/invalid token) resets the app to a signed-out state.
  useEffect(() => {
    onUnauthorized(() => applyLogout());
    return () => onUnauthorized(null);
  }, [applyLogout]);

  // Restore the session on first load using the saved token.
  useEffect(() => {
    let active = true;

    async function restore() {
      if (!getToken()) {
        if (active) setStatus("unauthenticated");
        return;
      }
      try {
        const res = await fetch("/api/auth/me");
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          setStatus("authenticated");
        } else {
          applyLogout();
        }
      } catch {
        if (active) applyLogout();
      }
    }

    restore();
    return () => {
      active = false;
    };
  }, [applyLogout]);

  const login = useCallback(async (email, password) => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const error = new Error(data.message || "Unable to sign in. Please try again.");
      error.status = res.status;
      throw error;
    }

    setToken(data.token);
    setUser(data.user);
    setStatus("authenticated");
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* Stateless tokens: ignore network errors and sign out locally anyway. */
    }
    applyLogout();
  }, [applyLogout]);

  const value = useMemo(
    () => ({
      user,
      status,
      isAuthenticated: status === "authenticated",
      isLoading: status === "loading",
      login,
      logout
    }),
    [user, status, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
