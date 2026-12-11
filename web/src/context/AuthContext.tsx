import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import type { StaffRole, StaffUser } from '../types/api';

interface AuthContextValue {
  user: StaffUser | null;
  loading: boolean;
  login: (badgeNumber: string, password: string) => Promise<StaffUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<StaffUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<StaffUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refresh = useCallback(async (): Promise<StaffUser | null> => {
    try {
      const res = await api.auth.me();
      setUser(res.user);
      return res.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (badgeNumber: string, password: string) => {
    const res = await api.auth.login(badgeNumber, password);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}

export const ProtectedRoute: React.FC<{
  allowedRoles: StaffRole[];
  children: React.ReactNode;
}> = ({ allowedRoles, children }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-300 border-t-slate-900" />
          <p className="text-sm font-semibold">جاري التحقق من جلسة العمل...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/staff/login" state={{ from: location.pathname }} replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    const fallbackPath = user.role === 'OFFICER' ? '/officer' : '/admin';
    return <Navigate to={fallbackPath} replace />;
  }

  return <>{children}</>;
};
