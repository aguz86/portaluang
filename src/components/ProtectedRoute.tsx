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
    // Pertahankan tujuan deep-link dashboard (mis. /app/transaksi?x=1#top)
    // agar sesudah login user kembali ke halaman yang dibuka, bukan
    // selalu ke beranda. Login memvalidasi next hanya /app|/checkout
    // dan menolak next >512 karakter, jadi query/hash raksasa dipotong
    // ke pathname saja daripada tujuan hilang seluruhnya.
    const full = `${location.pathname}${location.search}${location.hash}`;
    const next = full.length <= 512 ? full : location.pathname;
    const safeNext = /^\/(checkout|app)(\/|\?|#|$)/.test(next) ? `?next=${encodeURIComponent(next)}` : "";
    return <Navigate to={`/login${safeNext}`} replace />;
  }

  return <Outlet />;
};
