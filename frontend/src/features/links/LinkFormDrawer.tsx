import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button, Drawer, Field, Input } from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import { useDebouncedValue } from "../../lib/hooks";
import type { LinkItem } from "../../lib/types";
import styles from "./LinkFormDrawer.module.css";

interface LinkFormDrawerProps {
  open: boolean;
  mode: "create" | "edit";
  link?: LinkItem | null;
  onClose: () => void;
  onSaved: (link: LinkItem) => void;
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function LinkFormDrawer({
  open,
  mode,
  link,
  onClose,
  onSaved,
}: LinkFormDrawerProps) {
  const [targetUrl, setTargetUrl] = useState("");
  const [title, setTitle] = useState("");
  const [customAlias, setCustomAlias] = useState("");
  const [expiresAtLocal, setExpiresAtLocal] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{
    targetUrl?: string;
    customAlias?: string;
    expiresAt?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const urlRef = useRef<HTMLInputElement>(null);
  const aliasRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && link) {
      setTargetUrl(link.target_url);
      setTitle(link.title ?? "");
      setCustomAlias(link.code);
      setExpiresAtLocal(toDatetimeLocalValue(link.expires_at));
      setIsActive(link.is_active);
    } else {
      setTargetUrl("");
      setTitle("");
      setCustomAlias("");
      setExpiresAtLocal("");
      setIsActive(true);
    }
    setFieldErrors({});
    setFormError(null);
  }, [open, mode, link]);

  const trimmedAlias = customAlias.trim();
  const debouncedAlias = useDebouncedValue(trimmedAlias, 300);

  const aliasQuery = useQuery({
    queryKey: ["alias-check", debouncedAlias],
    queryFn: () => api.links.checkAlias(debouncedAlias),
    enabled: open && mode === "create" && debouncedAlias.length >= 1,
    staleTime: 10_000,
    retry: false,
  });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const errors: { targetUrl?: string; customAlias?: string; expiresAt?: string } = {};
    const cleanUrl = targetUrl.trim();
    if (!cleanUrl) {
      errors.targetUrl = "Enter a destination URL.";
    } else if (!/^https?:\/\//i.test(cleanUrl)) {
      errors.targetUrl = "URL must start with http:// or https://.";
    }

    if (mode === "create" && trimmedAlias) {
      if (!/^[A-Za-z0-9_-]{3,32}$/.test(trimmedAlias)) {
        errors.customAlias = "Use 3 to 32 letters, numbers, hyphens, or underscores.";
      } else if (aliasQuery.data && !aliasQuery.data.available) {
        errors.customAlias = aliasQuery.data.reason ?? "This alias is unavailable.";
      }
    }

    let expiresIso: string | null = null;
    if (expiresAtLocal) {
      const parsed = new Date(expiresAtLocal);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        errors.expiresAt = "Expiration date must be in the future.";
      } else {
        expiresIso = parsed.toISOString();
      }
    }

    setFieldErrors(errors);
    if (errors.targetUrl) {
      urlRef.current?.focus();
      return;
    }
    if (errors.customAlias) {
      aliasRef.current?.focus();
      return;
    }
    if (errors.expiresAt) {
      return;
    }

    setSubmitting(true);
    try {
      let saved: LinkItem;
      if (mode === "create") {
        saved = await api.links.create({
          target_url: cleanUrl,
          title: title.trim() || null,
          custom_alias: trimmedAlias || null,
          expires_at: expiresIso,
        });
      } else if (link) {
        saved = await api.links.update(link.code, {
          target_url: cleanUrl,
          title: title.trim() || null,
          expires_at: expiresIso,
          is_active: isActive,
        });
      } else {
        return;
      }
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "INVALID_URL") {
          setFieldErrors((prev) => ({ ...prev, targetUrl: err.message }));
          urlRef.current?.focus();
        } else if (err.code === "INVALID_ALIAS" || err.code === "ALIAS_TAKEN") {
          setFieldErrors((prev) => ({ ...prev, customAlias: err.message }));
          aliasRef.current?.focus();
        } else if (err.code === "INVALID_EXPIRY") {
          setFieldErrors((prev) => ({ ...prev, expiresAt: err.message }));
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError("Unable to save this link right now. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={mode === "create" ? "Create short link" : `Edit /${link?.code ?? ""}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="link-drawer-form" variant="primary" loading={submitting}>
            {mode === "create" ? "Create link" : "Save changes"}
          </Button>
        </>
      }
    >
      <form id="link-drawer-form" onSubmit={handleSubmit} className={styles.form} noValidate>
        {formError && (
          <div className={styles.alert} role="alert">
            {formError}
          </div>
        )}

        <Field id="drawer-target-url" label="Destination URL" error={fieldErrors.targetUrl}>
          <Input
            ref={urlRef}
            id="drawer-target-url"
            type="url"
            mono
            placeholder="https://fastapi.tiangolo.com/"
            value={targetUrl}
            onChange={(e) => {
              setTargetUrl(e.target.value);
              if (fieldErrors.targetUrl) setFieldErrors((p) => ({ ...p, targetUrl: undefined }));
            }}
            hasError={Boolean(fieldErrors.targetUrl)}
          />
        </Field>

        <Field
          id="drawer-title"
          label="Title"
          optional
          hint="Short label shown in your dashboard and analytics."
        >
          <Input
            id="drawer-title"
            type="text"
            maxLength={120}
            placeholder="FastAPI tutorial"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>

        {mode === "create" && (
          <Field
            id="drawer-alias"
            label="Custom alias"
            optional
            error={fieldErrors.customAlias}
            hint={
              !trimmedAlias ? "Leave blank to generate a 7-character Base62 code." : undefined
            }
          >
            <div
              className={`${styles.aliasRow} ${fieldErrors.customAlias ? styles.aliasRowError : ""}`}
            >
              <span className={styles.aliasPrefix} aria-hidden="true">
                /
              </span>
              <input
                ref={aliasRef}
                id="drawer-alias"
                type="text"
                maxLength={32}
                placeholder="spring-release"
                className={styles.aliasInput}
                value={customAlias}
                onChange={(e) => {
                  setCustomAlias(e.target.value);
                  if (fieldErrors.customAlias) {
                    setFieldErrors((p) => ({ ...p, customAlias: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.customAlias) || undefined}
              />
            </div>

            {trimmedAlias.length > 0 && !fieldErrors.customAlias && (
              <div className={styles.aliasStatus} aria-live="polite">
                {aliasQuery.isFetching || trimmedAlias !== debouncedAlias ? (
                  <span className={styles.aliasChecking}>Checking availability...</span>
                ) : aliasQuery.data?.available ? (
                  <span className={styles.aliasAvailable}>
                    <Check size={13} strokeWidth={2} aria-hidden="true" /> /{debouncedAlias} is
                    available
                  </span>
                ) : aliasQuery.data ? (
                  <span className={styles.aliasUnavailable}>
                    <X size={13} strokeWidth={2} aria-hidden="true" />{" "}
                    {aliasQuery.data.reason ?? "Unavailable"}
                  </span>
                ) : null}
              </div>
            )}
          </Field>
        )}

        <Field
          id="drawer-expiry"
          label="Expiration date"
          optional
          error={fieldErrors.expiresAt}
          hint="Visitors after this time receive HTTP 410 Gone."
        >
          <div className={styles.expiryRow}>
            <Input
              id="drawer-expiry"
              type="datetime-local"
              value={expiresAtLocal}
              onChange={(e) => {
                setExpiresAtLocal(e.target.value);
                if (fieldErrors.expiresAt) setFieldErrors((p) => ({ ...p, expiresAt: undefined }));
              }}
              hasError={Boolean(fieldErrors.expiresAt)}
            />
            {expiresAtLocal && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setExpiresAtLocal("");
                  setFieldErrors((p) => ({ ...p, expiresAt: undefined }));
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </Field>

        {mode === "edit" && (
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>Link is active (uncheck to disable redirects immediately)</span>
          </label>
        )}
      </form>
    </Drawer>
  );
}
