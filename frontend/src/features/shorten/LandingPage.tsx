import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, BarChart3, ExternalLink, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button, CopyButton, Field, Input, QrCode, Tooltip } from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import {
  formatAbsoluteDate,
  formatRelativeDate,
  splitShortUrl,
  splitUrlDisplay,
} from "../../lib/formatters";
import { useDocumentTitle } from "../../lib/hooks";
import type { LinkItem } from "../../lib/types";
import { useAuth } from "../auth/AuthContext";
import {
  clearRecentLinks,
  readRecentLinks,
  saveRecentLink,
  type LocalRecentLink,
} from "./recentLinks";
import styles from "./LandingPage.module.css";

function validateClientUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "Paste a URL to shorten.";
  }
  if (trimmed.length > 2048) {
    return "URL must be at most 2,048 characters long.";
  }
  if (/\s/.test(trimmed)) {
    return "URL cannot contain spaces.";
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return "Include http:// or https:// at the start of the URL.";
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "Enter a valid URL with a full domain name.";
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]"
  ) {
    return "Localhost and loopback URLs cannot be shortened.";
  }
  if (!host.includes(".")) {
    return "Enter a full domain name (for example, https://docs.python.org/3/).";
  }
  return null;
}

export function LandingPage() {
  useDocumentTitle("snip/ | Short links with click analytics");
  const { isAuthenticated } = useAuth();

  const [urlInput, setUrlInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<LinkItem | null>(null);
  const [recentLinks, setRecentLinks] = useState<LocalRecentLink[]>(() => readRecentLinks());

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (retrySeconds <= 0) return;
    const id = window.setInterval(() => {
      setRetrySeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [retrySeconds]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const validationError = validateClientUrl(urlInput);
    if (validationError) {
      setError(validationError);
      inputRef.current?.focus();
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const created = await api.links.create({ target_url: urlInput.trim() });
      setResult(created);
      setUrlInput("");
      const updated = saveRecentLink({
        code: created.code,
        short_url: created.short_url,
        target_url: created.target_url,
        created_at: created.created_at,
      });
      setRecentLinks(updated);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setRetrySeconds(err.retryAfter ?? 60);
          setError(null);
        } else {
          setError(err.message);
          inputRef.current?.focus();
        }
      } else {
        setError("Could not shorten this URL right now. Try again in a moment.");
        inputRef.current?.focus();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearRecent = () => {
    clearRecentLinks();
    setRecentLinks([]);
  };

  const specimenParts = result ? splitShortUrl(result.short_url) : null;
  const targetParts = result ? splitUrlDisplay(result.target_url) : null;
  const savedChars = result ? Math.max(0, result.target_url.length - result.short_url.length) : 0;

  return (
    <div className={styles.page}>
      <div className={styles.split}>
        <section className={styles.primary} aria-labelledby="shorten-heading">
          <div className={styles.intro}>
            <h1 id="shorten-heading" className={styles.heading}>
              Short links with fast redirects and real click telemetry.
            </h1>
            <p className={styles.lead}>
              Paste a long URL to generate a short link and QR code right away. Create an account
              for custom aliases, expiry dates, and per-link analytics.
            </p>
          </div>

          <form onSubmit={handleSubmit} className={styles.form} noValidate>
            <Field id="shorten-url" label="Destination URL" error={error}>
              <div className={styles.inputRow}>
                <div className={styles.inputWrap}>
                  <Input
                    ref={inputRef}
                    id="shorten-url"
                    type="url"
                    inputMode="url"
                    mono
                    placeholder="https://docs.python.org/3/library/asyncio.html"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (error) setError(null);
                    }}
                    hasError={Boolean(error)}
                    aria-describedby={error ? "shorten-url-error" : undefined}
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={submitting}
                  disabled={retrySeconds > 0}
                  className={styles.submitBtn}
                >
                  <span>Shorten URL</span>
                  <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </div>
            </Field>

            {retrySeconds > 0 && (
              <div className={styles.rateLimitBanner} role="alert">
                <span>
                  Rate limit reached for anonymous links. Try again in{" "}
                  <strong className="mono tabular">{retrySeconds}s</strong>.
                </span>
                {!isAuthenticated && (
                  <Link to="/register" className={styles.rateLimitLink}>
                    Create account for 30/min
                  </Link>
                )}
              </div>
            )}
          </form>

          {result && specimenParts && targetParts && (
            <section className={styles.specimen} aria-label="Shortened link result">
              <div className={styles.specimenMain}>
                <div className={styles.specimenHeader}>
                  <span>Ready to share</span>
                  <span className="mono tabular">{result.short_url.length} chars</span>
                </div>

                <a
                  href={result.short_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.specimenUrl}
                >
                  <span className={styles.specimenOrigin}>{specimenParts.origin}</span>
                  <span className={styles.specimenCode}>{specimenParts.code}</span>
                </a>

                <div className={styles.targetPreview}>
                  <span aria-hidden="true">-&gt;</span>
                  <Tooltip content={result.target_url}>
                    <span className={styles.targetTruncate}>
                      <span className={styles.targetHost}>{targetParts.host}</span>
                      <span>{targetParts.rest}</span>
                    </span>
                  </Tooltip>
                </div>

                <div className={styles.specimenActions}>
                  <CopyButton value={result.short_url} variant="primary" size="md" />
                  <a
                    href={result.short_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: "none" }}
                  >
                    <Button variant="secondary" size="md">
                      <ExternalLink size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span>Open</span>
                    </Button>
                  </a>
                  {isAuthenticated && (
                    <Link to={`/links/${result.code}`} style={{ textDecoration: "none" }}>
                      <Button variant="ghost" size="md">
                        <BarChart3 size={15} strokeWidth={1.5} aria-hidden="true" />
                        <span>Analytics</span>
                      </Button>
                    </Link>
                  )}
                </div>

                <div className={styles.ruler}>
                  <span>Original: {result.target_url.length} chars</span>
                  {savedChars > 0 && (
                    <span className={styles.rulerHighlight}>-{savedChars} chars saved</span>
                  )}
                  <span>HTTP 302</span>
                </div>
              </div>

              <div className={styles.specimenQr}>
                <QrCode
                  value={result.short_url}
                  filename={`snip-${result.code}.png`}
                  size={128}
                />
              </div>
            </section>
          )}
        </section>

        <aside className={styles.ledger} aria-label="Service specification">
          <h2 className={styles.ledgerTitle}>How snip/ works</h2>
          <dl className={styles.ledgerList}>
            <div className={styles.ledgerRow}>
              <dt>Redirect</dt>
              <dd>HTTP 302 served from Redis cache-aside with PostgreSQL fallback.</dd>
            </div>
            <div className={styles.ledgerRow}>
              <dt>Short codes</dt>
              <dd>7-character Base62 permutation, non-sequential and collision-free.</dd>
            </div>
            <div className={styles.ledgerRow}>
              <dt>Analytics</dt>
              <dd>Clicks over time, top referrers, browser, OS, device type, and country.</dd>
            </div>
            <div className={styles.ledgerRow}>
              <dt>Ingestion</dt>
              <dd>Click events queue in Redis Streams off the redirect hot path.</dd>
            </div>
            <div className={styles.ledgerRow}>
              <dt>Rate limits</dt>
              <dd>5/min anonymous, 30/min signed in, 600/min redirects per IP.</dd>
            </div>
            <div className={styles.ledgerRow}>
              <dt>Privacy</dt>
              <dd>Client IPs are salted and hashed with HMAC-SHA256. Raw IPs are never stored.</dd>
            </div>
          </dl>
        </aside>
      </div>

      {recentLinks.length > 0 && (
        <section className={styles.recentSection} aria-labelledby="recent-links-heading">
          <div className={styles.recentHeader}>
            <div className={styles.recentTitleGroup}>
              <h2 id="recent-links-heading" className={styles.recentTitle}>
                Recent links
              </h2>
              <span className={styles.recentNote}>Stored in this browser only</span>
            </div>
            <Button variant="ghost" size="sm" onClick={handleClearRecent}>
              <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>Clear all</span>
            </Button>
          </div>

          <ul className={styles.recentList}>
            {recentLinks.map((item) => {
              const target = splitUrlDisplay(item.target_url);
              return (
                <li key={item.code} className={styles.recentItem}>
                  <div className={styles.recentInfo}>
                    <div className={styles.recentTopRow}>
                      <a
                        href={item.short_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.recentShort}
                      >
                        {item.short_url.replace(/^https?:\/\//, "")}
                      </a>
                      <Tooltip content={formatAbsoluteDate(item.created_at)}>
                        <time dateTime={item.created_at} className={styles.recentTime}>
                          {formatRelativeDate(item.created_at)}
                        </time>
                      </Tooltip>
                    </div>
                    <div className={styles.recentTarget} title={item.target_url}>
                      <span className={styles.targetHost}>{target.host}</span>
                      <span>{target.rest}</span>
                    </div>
                  </div>
                  <div className={styles.recentActions}>
                    <CopyButton value={item.short_url} label="Copy" variant="secondary" size="sm" />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
