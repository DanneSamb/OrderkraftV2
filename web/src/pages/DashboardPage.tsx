import { useEffect, useState } from "react";
import { Panel } from "../components/Panel";
import { StatusBadge } from "../components/StatusBadge";
import { apiFetch } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { DashboardPayload } from "@shared/contracts";

export const DashboardPage = () => {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.permissions.includes("DASHBOARD_VIEW")) {
      setLoading(false);
      return;
    }

    apiFetch<DashboardPayload>("/api/dashboard")
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Kunde inte läsa dashboard."))
      .finally(() => setLoading(false));
  }, [user]);

  if (!user?.permissions.includes("DASHBOARD_VIEW")) {
    return <Panel title="Ingen åtkomst">Du har inte behörighet att se översikten.</Panel>;
  }

  if (loading) {
    return <Panel title="Översikt">Laddar dagens arbetsläge...</Panel>;
  }

  if (error || !data) {
    return <Panel title="Översikt">{error ?? "Kunde inte ladda dashboard."}</Panel>;
  }

  return (
    <div className="page-grid">
      <section className="stats-grid">
        <Panel>
          <div className="stat-card">
            <span className="muted-text">Dagens bokningar</span>
            <strong>{data.todayBookings.length}</strong>
          </div>
        </Panel>
        <Panel>
          <div className="stat-card">
            <span className="muted-text">För godkännande</span>
            <strong>{data.invoiceStats.submitted}</strong>
          </div>
        </Panel>
        <Panel>
          <div className="stat-card">
            <span className="muted-text">Förfallna fakturor</span>
            <strong>{data.invoiceStats.overdue}</strong>
          </div>
        </Panel>
        <Panel>
          <div className="stat-card">
            <span className="muted-text">Skickade fakturor</span>
            <strong>{data.invoiceStats.sent}</strong>
          </div>
        </Panel>
      </section>

      <div className="columns-2">
        <Panel title="Mina bokningar idag">
          {data.todayBookings.length === 0 ? (
            <div className="empty-state">Inga bokningar planerade idag.</div>
          ) : (
            <div className="stack-list">
              {data.todayBookings.map((booking) => (
                <article key={booking.id} className="list-card">
                  <div className="list-card-row">
                    <strong>{booking.customerName}</strong>
                    <StatusBadge status={booking.status} />
                  </div>
                  <div className="muted-text">{booking.startTime} · {booking.durationHours} h</div>
                  <p>{booking.description}</p>
                </article>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Fakturor som kräver uppföljning">
          {data.followUpInvoices.length === 0 ? (
            <div className="empty-state">Inga fakturor kräver åtgärd just nu.</div>
          ) : (
            <div className="stack-list">
              {data.followUpInvoices.map((invoice) => (
                <article key={invoice.id} className="list-card">
                  <div className="list-card-row">
                    <strong>{invoice.invoiceNumber}</strong>
                    <StatusBadge status={invoice.status} />
                  </div>
                  <div>{invoice.customerName}</div>
                  <div className="muted-text">Förfallo: {invoice.dueDate} · {invoice.totalAmount.toFixed(2)} kr</div>
                </article>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Senaste aktivitet">
        {data.recentActivity.length === 0 ? (
          <div className="empty-state">Ingen aktivitet loggad ännu.</div>
        ) : (
          <div className="timeline-list">
            {data.recentActivity.map((activity) => (
              <article key={activity.id} className="timeline-item">
                <div className="timeline-dot" />
                <div>
                  <strong>{activity.message}</strong>
                  <div className="muted-text">{activity.actorName ?? "System"} · {new Date(activity.createdAt).toLocaleString("sv-SE")}</div>
                </div>
              </article>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
};
