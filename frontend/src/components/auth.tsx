import * as React from "react";
import { api, post } from "@/lib/api";
import type { SetupStatus, User } from "@/lib/types";

interface AuthContextValue {
  user: User | null;
  setup: SetupStatus | null;
  loading: boolean;
  refresh: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [setup, setSetup] = React.useState<SetupStatus | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refresh = React.useCallback(async () => {
    try {
      const status = await api<SetupStatus>("/setup/status");
      setSetup(status);
      if (status.initialized) {
        try {
          setUser(await api<User>("/auth/me"));
        } catch {
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  React.useEffect(() => {
    const handler = () => setUser(null);
    window.addEventListener("appm:unauthorized", handler);
    return () => window.removeEventListener("appm:unauthorized", handler);
  }, []);

  const login = React.useCallback(async (username: string, password: string) => {
    const result = await post<{ user: User }>("/auth/login", { username, password });
    setUser(result.user);
  }, []);

  const logout = React.useCallback(async () => {
    try {
      await post("/auth/logout");
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, setup, loading, refresh, login, logout, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = React.useContext(AuthContext);
  if (!context) throw new Error("useAuth 必须在 AuthProvider 内使用");
  return context;
}
