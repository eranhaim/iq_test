import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "../api";

const AuthContext = createContext(null);

/**
 * Holds the signed-in user and their membership.
 * `loading` is true until the first /api/me answer arrives.
 */
export function AuthProvider({ children }) {
  const [state, setState] = useState({
    loading: true,
    user: null,
    subscription: null,
    isMember: false,
  });

  const refresh = useCallback(async () => {
    try {
      const me = await api("/me");
      setState({
        loading: false,
        user: me.user,
        subscription: me.subscription ?? null,
        isMember: !!me.isMember,
        latestResult: me.latestResult ?? null,
      });
    } catch {
      setState((s) => ({ ...s, loading: false }));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    setState({ loading: false, user: null, subscription: null, isMember: false });
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, refresh, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
