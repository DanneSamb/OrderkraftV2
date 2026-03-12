import type { ReactNode } from "react";

export const Panel = ({ title, actions, children }: { title?: string; actions?: ReactNode; children: ReactNode }) => (
  <section className="panel">
    {(title || actions) && (
      <div className="panel-header">
        {title ? <h3>{title}</h3> : <span />}
        {actions}
      </div>
    )}
    {children}
  </section>
);
