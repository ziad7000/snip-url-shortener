import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Field, Input } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { DEMO_EMAIL, DEMO_PASSWORD } from "../../lib/demo";
import { useDocumentTitle } from "../../lib/hooks";
import { useAuth } from "./AuthContext";
import styles from "./AuthPages.module.css";

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  return raw;
}

export function LoginPage() {
  useDocumentTitle("Sign in | snip/");
  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = safeNextPath(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [retrySeconds, setRetrySeconds] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(nextPath, { replace: true });
    }
  }, [isAuthenticated, navigate, nextPath]);

  useEffect(() => {
    if (retrySeconds <= 0) return;
    const id = window.setInterval(() => {
      setRetrySeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [retrySeconds]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const errors: { email?: string; password?: string } = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      errors.email = "Enter your email address.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = "Enter a valid email address (for example, name@company.dev).";
    }
    if (!password) {
      errors.password = "Enter your password.";
    }

    setFieldErrors(errors);
    if (errors.email) {
      emailRef.current?.focus();
      return;
    }
    if (errors.password) {
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await login(trimmedEmail, password);
      navigate(nextPath, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setRetrySeconds(err.retryAfter ?? 60);
          setFormError("Too many sign-in attempts from this address.");
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError("Unable to sign in right now. Try again shortly.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoSignIn = async () => {
    setFormError(null);
    setFieldErrors({});
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    setSubmitting(true);
    try {
      await login(DEMO_EMAIL, DEMO_PASSWORD);
      navigate(nextPath, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setRetrySeconds(err.retryAfter ?? 60);
          setFormError("Too many sign-in attempts from this address.");
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError("Demo account is currently unavailable. Create an account below instead.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.page}>
      <section className={styles.panel} aria-labelledby="login-heading">
        <div className={styles.header}>
          <h1 id="login-heading" className={styles.title}>
            Sign in
          </h1>
          <p className={styles.subtitle}>
            Manage custom aliases, edit destinations, and inspect click analytics.
          </p>
        </div>

        <form onSubmit={handleSubmit} className={styles.form} noValidate>
          {retrySeconds > 0 ? (
            <div className={styles.rateLimitAlert} role="alert">
              Too many sign-in attempts. You can try again in{" "}
              <strong className="mono tabular">{retrySeconds}s</strong>.
            </div>
          ) : formError ? (
            <div className={styles.formAlert} role="alert">
              {formError}
            </div>
          ) : null}

          <Field id="login-email" label="Email" error={fieldErrors.email}>
            <Input
              ref={emailRef}
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="name@company.dev"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
              }}
              hasError={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
            />
          </Field>

          <Field id="login-password" label="Password" error={fieldErrors.password}>
            <Input
              ref={passwordRef}
              id="login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
              }}
              hasError={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
            />
          </Field>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={submitting}
            disabled={retrySeconds > 0}
          >
            Sign in
          </Button>
        </form>

        <div className={styles.demoBox}>
          <div className={styles.demoHeader}>
            <span className={styles.demoTitle}>Demo account</span>
            <span className={styles.demoMeta}>Seeded sample data, resets daily</span>
          </div>
          <div className={styles.demoCreds}>
            <code>{DEMO_EMAIL}</code>
            <span aria-hidden="true">/</span>
            <code>{DEMO_PASSWORD}</code>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            fullWidth
            disabled={submitting || retrySeconds > 0}
            onClick={handleDemoSignIn}
          >
            Sign in as demo user
          </Button>
        </div>

        <p className={styles.footer}>
          New to snip/?{" "}
          <Link
            to={`/register${nextPath !== "/dashboard" ? `?next=${encodeURIComponent(nextPath)}` : ""}`}
            className={styles.link}
          >
            Create an account
          </Link>
        </p>
      </section>
    </div>
  );
}
