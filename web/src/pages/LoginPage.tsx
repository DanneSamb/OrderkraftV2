import { FormEvent, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";

export const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin1234");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(username, password);
      const redirectTo = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? "/";
      navigate(redirectTo, { replace: true });
    } catch (error) {
      setError(error instanceof ApiError ? error.message : "Inloggning misslyckades.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-panel">
        <div>
          <span className="brand-eyebrow">Ny internplattform</span>
          <h1>Orderkraft Drift</h1>
          <p>Byggd för lokal körning, tydliga behörigheter och daglig operativ styrning.</p>
        </div>
        <form className="form-grid" onSubmit={onSubmit}>
          <label>
            <span>Användarnamn</span>
            <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" />
          </label>
          <label>
            <span>Lösenord</span>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
          </label>
          {error ? <div className="error-banner">{error}</div> : null}
          <button className="primary-button" type="submit" disabled={submitting}>
            {submitting ? "Loggar in..." : "Logga in"}
          </button>
        </form>
        <div className="hint-card">
          <strong>Standardkonto</strong>
          <div>`admin` / `admin1234`</div>
          <div className="muted-text">Demo-medarbetare: `emma` / `employee1234`</div>
        </div>
      </div>
    </div>
  );
};
