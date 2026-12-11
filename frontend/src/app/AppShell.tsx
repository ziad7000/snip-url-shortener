import { ChevronDown, LayoutDashboard, LogOut, Moon, Sun, User as UserIcon } from "lucide-react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { Button, IconButton, Menu } from "../components/ui";
import { useAuth } from "../features/auth/AuthContext";
import { useTheme } from "../lib/theme";
import styles from "./AppShell.module.css";

export function AppShell() {
  const { user, isAuthenticated, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  return (
    <div className={styles.shell}>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <header className={styles.header}>
        <div className={`container ${styles.headerInner}`}>
          <Link to="/" className={styles.brand} aria-label="Snip home, by Ziad Islam">
            <span className={styles.brandWordmark}>
              <span>snip</span>
              <span className={styles.brandSlash} aria-hidden="true">
                /
              </span>
            </span>
            <span className={styles.brandByline}>by Ziad Islam</span>
          </Link>

          <nav className={styles.nav} aria-label="Primary">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `${styles.navLink} ${styles.navLinkPrimary} ${isActive ? styles.navLinkActive : ""}`
              }
            >
              Shorten
            </NavLink>

            <IconButton
              label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              onClick={toggleTheme}
            >
              {theme === "dark" ? (
                <Sun size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Moon size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
            </IconButton>

            {isAuthenticated && user ? (
              <>
                <NavLink
                  to="/dashboard"
                  className={({ isActive }) =>
                    `${styles.navLink} ${isActive ? styles.navLinkActive : ""}`
                  }
                >
                  Dashboard
                </NavLink>
                <Menu
                  header={user.email}
                  items={[
                    {
                      label: "Dashboard",
                      icon: <LayoutDashboard size={15} strokeWidth={1.5} aria-hidden="true" />,
                      onSelect: () => navigate("/dashboard"),
                    },
                    {
                      label: "Sign out",
                      icon: <LogOut size={15} strokeWidth={1.5} aria-hidden="true" />,
                      dividerBefore: true,
                      onSelect: () => {
                        logout();
                        navigate("/");
                      },
                    },
                  ]}
                  trigger={({ toggle, ...aria }) => (
                    <button
                      type="button"
                      className={styles.accountButton}
                      onClick={toggle}
                      aria-label={`Account menu for ${user.email}`}
                      {...aria}
                    >
                      <UserIcon size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span className={styles.accountEmail}>{user.email}</span>
                      <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  )}
                />
              </>
            ) : (
              <>
                <NavLink
                  to="/login"
                  className={({ isActive }) =>
                    `${styles.navLink} ${isActive ? styles.navLinkActive : ""}`
                  }
                >
                  Sign in
                </NavLink>
                <Button size="sm" variant="primary" onClick={() => navigate("/register")}>
                  Create account
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main id="main-content" className={`container ${styles.main}`}>
        <Outlet />
      </main>

      <footer className={styles.footer}>
        <div className={`container ${styles.footerInner}`}>
          <span>Snip URL shortener. IPs are hashed with HMAC-SHA256 and never stored raw.</span>
          <div className={styles.footerLinks}>
            <a href="/docs" className={styles.footerLink}>
              API Docs
            </a>
            <a href="/health" className={styles.footerLink}>
              Health
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
