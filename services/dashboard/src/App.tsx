import { demoMode } from "./api/demo";
import "@fontsource-variable/inter";
import {
  Layers,
  LayoutDashboard,
  ShoppingBag,
  ScanSearch,
  BookOpen,
  Undo2,
  Landmark,
  History,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  RefreshCw,
  ArrowRight,
  ShieldCheck,
  Eye,
  EyeOff,
} from "lucide-react";
import { Audit } from "./pages/Audit";
import { Refunds } from "./pages/Refunds";
import { useCallback, useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiPost, setToken, ApiError } from "./api/client";
type Session = { username: string; role: "viewer" | "operator" | "admin"; expiresIn: number };
import { useLocation, NavLink, Route, Routes } from "react-router-dom";
import { Overview } from "./pages/Overview";
import { Orders } from "./pages/Orders";
import { Mismatches } from "./pages/Mismatches";
import { Ledger } from "./pages/Ledger";
import { Settlements } from "./pages/Settlements";

const NAV_ITEMS = [
  { to: "/", label: "Overview", end: true },
  { to: "/orders", label: "Orders" },
  { to: "/mismatches", label: "Mismatches" },
  { to: "/ledger", label: "Ledger" },
  { to: "/refunds", label: "Refunds" },
  { to: "/settlements", label: "Settlements" },
];

export default function App() {
  const [dark, toggle] = useState(() => localStorage.getItem("rf-theme") === "dark");
  const [open, show] = useState(false);
  const [visible, reveal] = useState(false);
  const [refreshing, spin] = useState(false);
  const { pathname } = useLocation();
  const icons = [LayoutDashboard, ShoppingBag, ScanSearch, BookOpen, Undo2, Landmark, History];
  const brand = (
    <h1>
      <span className="logo">
        <Layers size={23} />
      </span>
      ReconFlow
    </h1>
  );
  const theme = (
    <button
      className="icon"
      aria-label={dark ? "Light mode" : "Dark mode"}
      onClick={() => {
        toggle(!dark);
        localStorage.setItem("rf-theme", dark ? "light" : "dark");
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  const cache = useQueryClient();
  const [session, setSession] = useState<Session | null>(
    demoMode ? { username: "Demo guest", role: "viewer", expiresIn: 0 } : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clearSession = useCallback(
    (message: string) => {
      show(false);
      reveal(false);
      setToken();
      cache.clear();
      setSession(null);
      setError(message);
    },
    [cache],
  );
  useEffect(() => {
    if (!session || demoMode) return;
    const expire = () => clearSession("Session expired. Sign in again.");
    const timer = window.setTimeout(expire, session.expiresIn * 1000);
    window.addEventListener("session-ended", expire);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("session-ended", expire);
    };
  }, [session, clearSession]);
  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { token, ...user } = await apiPost<Session & { token: string }>("/auth/login", {
        username: data.get("username"),
        password: data.get("password"),
      });
      setToken(token);
      setSession(user);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401
          ? "Incorrect username or password."
          : e instanceof ApiError && e.status === 429
            ? "Too many attempts. Wait one minute."
            : "Unable to sign in. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    if (demoMode) {
      window.location.assign("/");
      return;
    }
    reveal(false);
    setBusy(true);
    const request = apiPost("/auth/logout", {});
    clearSession("");
    try {
      await request;
    } catch {
      setError("Signed out locally. Server revocation could not be confirmed.");
    } finally {
      setBusy(false);
    }
  }
  if (!session)
    return (
      <main className="login">
        <aside>
          {brand}
          <div className="pitch">
            <small>PAYMENT RECONCILIATION</small>
            <h2>
              Follow every payment
              <br />
              from order to settlement.
            </h2>
            <p>
              Compare gateway payments with orders and bank statements. Investigate discrepancies and trace
              refunds through the ledger.
            </p>
          </div>
          <svg className="waves" viewBox="0 0 640 390" aria-hidden="true">
            {Array.from({ length: 36 }, (_, i) => (
              <path
                key={i}
                d={`M-20 ${120 + i * 8} C200 ${-130 + i * 16} 320 ${530 - i * 12} 680 ${20 + i * 7}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
              />
            ))}
          </svg>
        </aside>
        <div className="loginPane">
          {theme}
          <div className="loginBox">
            {brand}
            <h2>Explore ReconFlow</h2>
            <p>Follow 90 sample orders through the dashboard. No account needed.</p>
            <a className="demo-link" href="/?demo=1">
              Explore live demo <ArrowRight size={18} />
            </a>
            <div className="project-links">
              <a href="https://github.com/Aaravlnm/ReconFlow">Source code</a>
              <a href="https://github.com/Aaravlnm/ReconFlow/blob/main/docs/architecture.md">Architecture</a>
            </div>
            <div className="divider">Workspace sign-in</div>
            <form onSubmit={login}>
              <label>
                Username
                <input name="username" autoComplete="username" required />
              </label>
              <label>
                Password
                <input
                  type={visible ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <button
                type="button"
                className="eye icon"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => reveal(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
              {error && (
                <p role="alert" className="status-critical">
                  {error}
                </p>
              )}
              <button disabled={busy}>
                {busy ? "Signing in…" : "Sign in"} <ArrowRight />
              </button>
            </form>
            <p className="secure">
              <ShieldCheck /> Simulated payment environment
            </p>
          </div>
        </div>
      </main>
    );
  const items =
    session.role === "admin" ? [...NAV_ITEMS, { to: "/audit", label: "Audit log", end: false }] : NAV_ITEMS;
  return (
    <>
      {open && <button aria-label="Dismiss navigation" className="scrim" onClick={() => show(false)} />}
      <nav className={"app-nav" + (open ? " open" : "")}>
        {brand}
        <small>WORKSPACE</small>
        {items.map((item, i) => {
          const Icon = icons[i]!;
          return (
            <NavLink key={item.to} to={item.to} end={item.end} onClick={() => show(false)}>
              <Icon />
              {item.label}
            </NavLink>
          );
        })}
        <div className="profile">
          <span>{session.username.slice(0, 2).toUpperCase()}</span>
          <div>
            <b>{session.username}</b>
            <br />
            {session.role}
          </div>
        </div>
        <button onClick={logout}>
          <LogOut />
          {demoMode ? "Exit demo" : "Sign out"}
        </button>
      </nav>
      <main className="app-main">
        <header>
          <button className="icon mobile" aria-label="Toggle navigation" onClick={() => show(!open)}>
            {open ? <X /> : <Menu />}
          </button>
          <span>Workspace &nbsp; / &nbsp; </span>
          {items.find((i) => i.to === pathname)?.label}
          <div className="tools">
            {demoMode && <strong className="sample-tag">Read-only demo</strong>}
            <button
              title="Refresh data"
              aria-label="Refresh data"
              disabled={refreshing}
              className="icon"
              onClick={async () => {
                spin(true);
                try {
                  await cache.invalidateQueries();
                } finally {
                  spin(false);
                }
              }}
            >
              <RefreshCw className={refreshing ? "spin" : ""} />
            </button>
            {theme}
          </div>
        </header>
        <div className="content">
          <Routes>
            {session.role === "admin" && <Route path="/audit" element={<Audit />} />}
            <Route path="/" element={<Overview />} />
            <Route path="/orders" element={<Orders canCreate={session.role !== "viewer"} />} />
            <Route path="/mismatches" element={<Mismatches role={session.role} />} />
            <Route path="/ledger" element={<Ledger />} />
            <Route path="/refunds" element={<Refunds canRefund={session.role === "admin"} />} />
            <Route path="/settlements" element={<Settlements canUpload={session.role === "admin"} />} />
          </Routes>
        </div>
      </main>
    </>
  );
}
