import React, { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { checkIsAuthenticated, onAuthSessionChange } from "../utils/auth";

export const ProtectedRoute: React.FC = () => {
  const location = useLocation();
  const [isAuth, setIsAuth] = useState<boolean>(() => checkIsAuthenticated());

  // Logout/sesi kedaluwarsa di tab lain langsung mengeluarkan tab ini juga,
  // tidak menunggu navigasi berikutnya.
  useEffect(() => onAuthSessionChange(() => setIsAuth(checkIsAuthenticated())), []);
  useEffect(() => { setIsAuth(checkIsAuthenticated()); }, [location.pathname]);

  if (!isAuth) {
    const next = `${location.pathname}${location.search}`;
    const safeNext = /^\/(checkout|app)(\/|\?|$)/.test(next) ? `?next=${encodeURIComponent(next)}` : "";
    return <Navigate to={`/login${safeNext}`} replace />;
  }

  return <Outlet />;
};
