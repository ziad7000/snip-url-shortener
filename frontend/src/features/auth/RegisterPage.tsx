import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Field, Input } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { useDocumentTitle } from "../../lib/hooks";
import { useAuth } from "./AuthContext";
import styles from "./AuthPages.module.css";

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  return raw;
}

export function RegisterPage() {
  useDocumentTitle("Create account | snip/");
  const { register, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = safeNextPath(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(nextPath, { replace: true });
    }
  }, [isAuthenticated, navigate, nextPath]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const errors: { email?: string; password?: string; confirmPassword?: string } = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      errors.email = "Enter an email address.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = "Enter a valid email address (for example, name@company.dev).";
    }
    if (password.length < 8) {
      errors.password = "Password must be at least 8 characters long.";
    }
    if (confirmPassword !== password) {
      errors.confirmPassword = "Passwords do not match.";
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
    if (errors.confirmPassword) {
      confirmRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await register(trimmedEmail, password);
      navigate(nextPath, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Unable to create your account right now. Try again shortly.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.page}>
      <section className={styles.panel} aria-labelledby="register-heading">
        <div className={styles.header}>
          <h1 id="register-heading" className={styles.title}>
            Create account
          </h1>
          <p className={styles.subtitle}>
            Claim custom aliases, set expiry dates, and track clicks per link.
          </p>
        </div>

        <form onSubmit={handleSubmit} className={styles.form} noValidate>
          {formError && (
            <div className={styles.formAlert} role="alert">
              {formError}
            </div>
          )}

          <Field id="reg-email" label="Email" error={fieldErrors.email}>
            <Input
              ref={emailRef}
              id="reg-email"
              type="email"
              autoComplete="email"
              placeholder="name@company.dev"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
              }}
              hasError={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "reg-email-error" : undefined}
            />
          </Field>

          <Field
            id="reg-password"
            label="Password"
            hint="At least 8 characters."
            error={fieldErrors.password}
          >
            <Input
              ref={passwordRef}
              id="reg-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
              }}
              hasError={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "reg-password-error" : "reg-password-hint"}
            />
          </Field>

          <Field
            id="reg-confirm"
            label="Confirm password"
            error={fieldErrors.confirmPassword}
          >
            <Input
              ref={confirmRef}
              id="reg-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (fieldErrors.confirmPassword) {
                  setFieldErrors((p) => ({ ...p, confirmPassword: undefined }));
                }
              }}
              hasError={Boolean(fieldErrors.confirmPassword)}
              aria-describedby={fieldErrors.confirmPassword ? "reg-confirm-error" : undefined}
            />
          </Field>

          <Button type="submit" variant="primary" size="lg" fullWidth loading={submitting}>
            Create account
          </Button>
        </form>

        <p className={styles.footer}>
          Already have an account?{" "}
          <Link
            to={`/login${nextPath !== "/dashboard" ? `?next=${encodeURIComponent(nextPath)}` : ""}`}
            className={styles.link}
          >
            Sign in
          </Link>
        </p>
      </section>
    </div>
  );
}
