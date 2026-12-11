import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  BookOpen,
  CreditCard,
  FileWarning,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export const Navbar: React.FC = () => {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    toast.info('تم تسجيل الخروج بنجاح');
    setMobileOpen(false);
    navigate('/');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-bold transition ${
      isActive
        ? 'bg-emerald-600 text-white shadow-sm'
        : 'text-slate-200 hover:bg-slate-800 hover:text-white'
    }`;

  const roleBadgeLabel =
    user?.role === 'OFFICER'
      ? 'ضابط ميداني'
      : user?.role === 'ADMIN'
        ? 'إدارة النظام'
        : user?.role === 'AUDITOR'
          ? 'مراقب (قراءة فقط)'
          : '';

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#0F172A] text-white shadow-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link
          to="/"
          className="flex items-center gap-3 text-white hover:opacity-95"
          onClick={() => setMobileOpen(false)}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <div className="text-lg font-extrabold leading-tight tracking-tight">
              حقك تعرف
            </div>
            <div className="text-[11px] font-semibold text-slate-300">
              الشفافية الفورية للرسوم والمخالفات
            </div>
          </div>
        </Link>

        {/* Desktop Links */}
        <nav className="hidden items-center gap-1.5 lg:flex" aria-label="التنقل الرئيسي">
          <NavLink to="/" end className={navLinkClass}>
            <span>الاستعلام</span>
          </NavLink>
          <NavLink to="/tariffs" className={navLinkClass}>
            <BookOpen className="h-4 w-4" />
            <span>دليل الرسوم</span>
          </NavLink>
          <NavLink to="/pay" className={navLinkClass}>
            <CreditCard className="h-4 w-4" />
            <span>السداد والإيصال</span>
          </NavLink>
          <NavLink to="/verify" className={navLinkClass}>
            <BadgeCheck className="h-4 w-4" />
            <span>فحص QR</span>
          </NavLink>
          <NavLink to="/disputes" className={navLinkClass}>
            <FileWarning className="h-4 w-4" />
            <span>الاعتراضات</span>
          </NavLink>

          {user?.role === 'OFFICER' && (
            <NavLink to="/officer" className={navLinkClass}>
              <Smartphone className="h-4 w-4" />
              <span>بوابة الضابط</span>
            </NavLink>
          )}

          {(user?.role === 'ADMIN' || user?.role === 'AUDITOR') && (
            <NavLink to="/admin" className={navLinkClass}>
              <LayoutDashboard className="h-4 w-4" />
              <span>لوحة الإدارة والرقابة</span>
            </NavLink>
          )}
        </nav>

        {/* Auth Actions */}
        <div className="hidden items-center gap-3 lg:flex">
          {user ? (
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-right">
                <div className="text-xs font-bold text-white">{user.fullName}</div>
                <div className="text-[11px] text-emerald-300">
                  {user.badgeNumber} • {roleBadgeLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-red-700 hover:border-red-600 hover:text-white transition"
              >
                <LogOut className="h-4 w-4" />
                <span>خروج</span>
              </button>
            </div>
          ) : (
            <Link
              to="/staff/login"
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-bold text-white hover:bg-slate-700 transition"
            >
              <LogIn className="h-4 w-4" />
              <span>بوابة الموظفين</span>
            </Link>
          )}
        </div>

        {/* Mobile Menu Button */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-white lg:hidden"
          aria-label="القائمة"
        >
          {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-800 bg-slate-900 px-4 py-4 lg:hidden">
          <div className="flex flex-col gap-2">
            <NavLink
              to="/"
              end
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              <span>الاستعلام</span>
            </NavLink>
            <NavLink
              to="/tariffs"
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              <BookOpen className="h-4 w-4" />
              <span>دليل الرسوم</span>
            </NavLink>
            <NavLink
              to="/pay"
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              <CreditCard className="h-4 w-4" />
              <span>السداد والإيصال</span>
            </NavLink>
            <NavLink
              to="/verify"
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              <BadgeCheck className="h-4 w-4" />
              <span>فحص إيصال QR</span>
            </NavLink>
            <NavLink
              to="/disputes"
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              <FileWarning className="h-4 w-4" />
              <span>الاعتراضات والمتابعة</span>
            </NavLink>

            {user?.role === 'OFFICER' && (
              <NavLink
                to="/officer"
                className={navLinkClass}
                onClick={() => setMobileOpen(false)}
              >
                <Smartphone className="h-4 w-4" />
                <span>بوابة الضابط الميداني</span>
              </NavLink>
            )}

            {(user?.role === 'ADMIN' || user?.role === 'AUDITOR') && (
              <NavLink
                to="/admin"
                className={navLinkClass}
                onClick={() => setMobileOpen(false)}
              >
                <LayoutDashboard className="h-4 w-4" />
                <span>لوحة الإدارة والرقابة</span>
              </NavLink>
            )}

            <div className="mt-2 border-t border-slate-800 pt-3">
              {user ? (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">{user.fullName}</div>
                    <div className="text-xs text-emerald-300">
                      {user.badgeNumber} • {roleBadgeLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-red-700 px-4 py-2 text-sm font-bold text-white"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>تسجيل الخروج</span>
                  </button>
                </div>
              ) : (
                <Link
                  to="/staff/login"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-800 border border-slate-700 px-4 py-2.5 text-sm font-bold text-white"
                >
                  <LogIn className="h-4 w-4" />
                  <span>دخول الموظفين</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
