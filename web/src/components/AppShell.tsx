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
  { to: "/bookings", label: "Bokningskalender", permissions: ["BOOKINGS_VIEW", "BOOKINGS_MANAGE"] },
  { to: "/invoices", label: "Fakturor", permissions: ["INVOICES_VIEW", "INVOICES_MANAGE"] },
  { to: "/settings", label: "Inställningar", permissions: ["SETTINGS_VIEW", "SETTINGS_MANAGE", "EMPLOYEES_VIEW"] }
];

export const AppShell = () => {
  const { user, logout } = useAuth();
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const visibleItems = navItems.filter((item) => hasAnyPermission(user.permissions, item.permissions));

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block">
          <span className="brand-eyebrow">Intern driftplattform</span>
          <h1>Orderkraft</h1>
          <p>Planering, kunder, fakturor och administration i ett sammanhållet flöde.</p>
        </div>
        <nav className="sidebar-nav">
          {visibleItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div>
            <strong>{user.fullName}</strong>
            <div className="muted-text">{user.role === "ADMIN" ? "Admin" : "Medarbetare"}</div>
          </div>
          <button className="secondary-button" onClick={() => void logout()}>
            Logga ut
          </button>
        </div>
      </aside>
      <main className="content-shell">
        <header className="content-header">
          <div>
            <div className="muted-text">Inloggad som {user.username}</div>
            <h2>{visibleItems.find((item) => item.to === location.pathname)?.label ?? "Orderkraft"}</h2>
          </div>
        </header>
        <Outlet />
      </main>
    </div>
  );
};
