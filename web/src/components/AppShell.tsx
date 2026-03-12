import { NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { hasAnyPermission } from "../lib/permissions";
import type { Permission } from "@shared/contracts";

type NavItem = {
  to: string;
  label: string;
  permissions: Permission[];
};

const navItems: NavItem[] = [
  { to: "/", label: "Översikt", permissions: ["DASHBOARD_VIEW"] },
  { to: "/customers", label: "Kunder", permissions: ["CUSTOMERS_VIEW", "CUSTOMERS_MANAGE"] },
  { to: "/invoices", label: "Fakturor", permissions: ["INVOICES_VIEW", "INVOICES_MANAGE"] },
  { to: "/bookings", label: "Bokningskalender", permissions: ["BOOKINGS_VIEW", "BOOKINGS_MANAGE"] },
  { to: "/settings", label: "Inställningar", permissions: ["SETTINGS_VIEW", "SETTINGS_MANAGE", "EMPLOYEES_VIEW"] }
];

export const AppShell = () => {
  const { user, logout } = useAuth();
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const visibleItems = navItems.filter((item) => hasAnyPermission(user.permissions, item.permissions));
  const currentLabel = visibleItems.find((item) => item.to === location.pathname)?.label ?? "Orderkraft";

  return (
    <div className="app-shell">
      <header className="topbar-shell">
        <div className="topbar-brand">
          <span className="brand-eyebrow">Serviceapp</span>
          <h1>Faktura- och arbetsordersystem</h1>
        </div>
        <div className="topbar-actions">
          <div className="user-pill">Inloggad: {user.username} ({user.role.toLowerCase()})</div>
          <button className="logout-button" onClick={() => void logout()}>
            Logga ut
          </button>
        </div>
      </header>

      <nav className="menu-grid">
        {visibleItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            className={({ isActive }) => `menu-tile ${isActive ? "active" : ""} ${item.to === "/settings" ? "menu-wide" : ""}`}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      <main className="content-shell">
        <div className="content-title-bar">
          <h2>{currentLabel}</h2>
        </div>
        <Outlet />
      </main>
    </div>
  );
};
