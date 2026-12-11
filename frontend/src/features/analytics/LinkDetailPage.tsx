import { lazy, Suspense, useMemo, useState } from "react";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  PauseCircle,
  Pencil,
  PlayCircle,
  QrCode as QrIcon,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import {
  Badge,
  Button,
  CopyButton,
  Modal,
  QrCode,
  Skeleton,
  Tooltip,
  useToast,
} from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import { isDemoEmail } from "../../lib/demo";
import { useAuth } from "../auth/AuthContext";
import {
  formatAbsoluteDate,
  formatNumber,
  formatRelativeDate,
  splitShortUrl,
  splitUrlDisplay,
} from "../../lib/formatters";
import { useDocumentTitle } from "../../lib/hooks";
import type { AnalyticsInterval, LinkItem } from "../../lib/types";
import { LinkFormDrawer } from "../links/LinkFormDrawer";
import { BreakdownList } from "./BreakdownList";
import styles from "./LinkDetailPage.module.css";

const ClicksChart = lazy(() =>
  import("./ClicksChart").then((m) => ({ default: m.ClicksChart })),
);

type RangePreset = "24h" | "7d" | "30d" | "90d";

const PRESETS: { id: RangePreset; label: string; defaultInterval: AnalyticsInterval; ms: number }[] = [
  { id: "24h", label: "24h", defaultInterval: "hour", ms: 24 * 60 * 60 * 1000 },
  { id: "7d", label: "7d", defaultInterval: "day", ms: 7 * 24 * 60 * 60 * 1000 },
  { id: "30d", label: "30d", defaultInterval: "day", ms: 30 * 24 * 60 * 60 * 1000 },
  { id: "90d", label: "90d", defaultInterval: "day", ms: 90 * 24 * 60 * 60 * 1000 },
];

export function LinkDetailPage() {
  const { code = "" } = useParams();
  useDocumentTitle(`${code ? `/${code}` : "Link"} analytics | snip/`);

  const { user } = useAuth();
  const isDemo = isDemoEmail(user?.email);
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [range, setRange] = useState<RangePreset>("30d");
  const [interval, setInterval] = useState<AnalyticsInterval>("day");
  const [qrOpen, setQrOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const rangeBounds = useMemo(() => {
    const preset = PRESETS.find((p) => p.id === range) ?? PRESETS[2]!;
    const to = new Date();
    const from = new Date(to.getTime() - preset.ms);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [range]);

  const linkQuery = useQuery({
    queryKey: ["link", code],
    queryFn: () => api.links.get(code),
    enabled: Boolean(code),
  });

  const analyticsQuery = useQuery({
    queryKey: ["link-analytics", code, range, interval],
    queryFn: () =>
      api.analytics.forLink(code, {
        from: rangeBounds.from,
        to: rangeBounds.to,
        interval,
      }),
    enabled: Boolean(code),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (nextActive: boolean) => api.links.update(code, { is_active: nextActive }),
    onMutate: async (nextActive) => {
      await queryClient.cancelQueries({ queryKey: ["link", code] });
      const prev = queryClient.getQueryData<LinkItem>(["link", code]);
      if (prev) {
        queryClient.setQueryData<LinkItem>(["link", code], { ...prev, is_active: nextActive });
      }
      return { prev };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(["link", code], ctx.prev);
      notify({
        tone: "error",
        message: err instanceof ApiError ? err.message : "Could not update link status.",
      });
    },
    onSuccess: (_data, nextActive) => {
      notify({ message: nextActive ? `Re-enabled /${code}.` : `Disabled /${code}.` });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["link", code] });
      void queryClient.invalidateQueries({ queryKey: ["links"] });
    },
  });

  const handleRangeChange = (nextRange: RangePreset) => {
    setRange(nextRange);
    const preset = PRESETS.find((p) => p.id === nextRange);
    if (preset) {
      // Hour interval is capped at 14 days on the backend; switch cleanly to day for 30d/90d.
      if ((nextRange === "30d" || nextRange === "90d") && interval === "hour") {
        setInterval("day");
      } else if (nextRange === "24h") {
        setInterval("hour");
      }
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const blob = await api.analytics.exportCsv(code, {
        from: rangeBounds.from,
        to: rangeBounds.to,
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `snip-${code}-analytics.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      notify({ message: `Exported CSV for /${code}.` });
    } catch (err) {
      notify({
        tone: "error",
        message: err instanceof ApiError ? err.message : "Could not export CSV.",
      });
    } finally {
      setExportingCsv(false);
    }
  };

  if (linkQuery.isLoading) {
    return (
      <div className={styles.page} aria-label="Loading link analytics">
        <Skeleton width={140} height={24} />
        <Skeleton height={132} />
        <Skeleton height={260} />
      </div>
    );
  }

  if (linkQuery.isError || !linkQuery.data) {
    const errMsg =
      linkQuery.error instanceof ApiError
        ? linkQuery.error.message
        : "Could not load this link.";
    return (
      <div className={styles.page}>
        <Link to="/dashboard" className={styles.backLink}>
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Back to dashboard</span>
        </Link>
        <div className={styles.errorBox} role="alert">
          <strong>Unable to open /{code}.</strong>
          <span>{errMsg}</span>
          <Button variant="secondary" size="sm" onClick={() => void linkQuery.refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const link = linkQuery.data;
  const shortParts = splitShortUrl(link.short_url);
  const destParts = splitUrlDisplay(link.target_url);
  const analytics = analyticsQuery.data;
  const hourDisabled = range === "30d" || range === "90d";

  return (
    <div className={styles.page}>
      <Link to="/dashboard" className={styles.backLink}>
        <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        <span>Back to dashboard</span>
      </Link>

      {isDemo && (
        <aside className={styles.demoBanner} aria-label="Demo data notice">
          <strong>Demo data:</strong> click history below is seeded sample telemetry (resets daily).
        </aside>
      )}

      {/* Header card */}
      <section className={styles.headerCard} aria-label="Link summary">
        <div className={styles.headerLeft}>
          <div className={styles.titleLine}>
            <a
              href={link.short_url}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.shortUrl}
            >
              <span className={styles.origin}>{shortParts.origin}</span>
              <span className={styles.code}>{shortParts.code}</span>
            </a>
            {link.is_expired ? (
              <Badge tone="expired" dot>
                Expired
              </Badge>
            ) : link.is_active ? (
              <Badge tone="active" dot>
                Active
              </Badge>
            ) : (
              <Badge tone="disabled" dot>
                Disabled
              </Badge>
            )}
          </div>

          {link.title && <div className={styles.linkTitle}>{link.title}</div>}

          <div className={styles.destRow}>
            <span aria-hidden="true">-&gt;</span>
            <Tooltip content={link.target_url}>
              <span className={styles.destTruncate}>
                <span className={styles.destHost}>{destParts.host}</span>
                <span>{destParts.rest}</span>
              </span>
            </Tooltip>
          </div>

          <div className={styles.metaRow}>
            <Tooltip content={formatAbsoluteDate(link.created_at)}>
              <span>Created {formatRelativeDate(link.created_at)}</span>
            </Tooltip>
            <span>
              {link.expires_at
                ? `Expires ${formatAbsoluteDate(link.expires_at)}`
                : "No expiration date"}
            </span>
          </div>
        </div>

        <div className={styles.headerActions}>
          <CopyButton value={link.short_url} variant="primary" size="sm" />
          <Button variant="secondary" size="sm" onClick={() => setQrOpen(true)}>
            <QrIcon size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>QR</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={exportingCsv}
            onClick={() => void handleExportCsv()}
          >
            <Download size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>CSV</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>Edit</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            loading={toggleActiveMutation.isPending}
            onClick={() => toggleActiveMutation.mutate(!link.is_active)}
          >
            {link.is_active ? (
              <>
                <PauseCircle size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>Disable</span>
              </>
            ) : (
              <>
                <PlayCircle size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>Enable</span>
              </>
            )}
          </Button>
        </div>
      </section>

      {/* Analytics body */}
      {analyticsQuery.isLoading ? (
        <div style={{ display: "grid", gap: "16px" }} aria-label="Loading analytics charts">
          <Skeleton height={84} />
          <Skeleton height={260} />
          <div className={styles.breakdowns}>
            <Skeleton height={180} />
            <Skeleton height={180} />
          </div>
        </div>
      ) : analyticsQuery.isError || !analytics ? (
        <div className={styles.errorBox} role="alert">
          <strong>Could not load click analytics.</strong>
          <span>
            {analyticsQuery.error instanceof ApiError
              ? analyticsQuery.error.message
              : "Retry in a moment."}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void analyticsQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : analytics.all_time_clicks === 0 ? (
        <section className={styles.zeroState} aria-label="No clicks recorded yet">
          <div className={styles.zeroCopy}>
            <h2 className={styles.zeroTitle}>No clicks recorded yet.</h2>
            <p className={styles.zeroDesc}>
              Share your short link or open it in a browser tab to record the first click. Time
              series, referrers, browsers, operating systems, and devices will appear here.
            </p>
            <code className={styles.zeroUrl}>{link.short_url}</code>
            <div className={styles.headerActions}>
              <CopyButton value={link.short_url} variant="primary" size="md" />
              <a
                href={link.short_url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "none" }}
              >
                <Button variant="secondary" size="md">
                  <ExternalLink size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>Test redirect</span>
                </Button>
              </a>
            </div>
          </div>
          <QrCode value={link.short_url} filename={`snip-${link.code}.png`} size={136} />
        </section>
      ) : (
        <>
          <div className={styles.controls}>
            <div className={styles.segmented} role="group" aria-label="Date range">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`${styles.segBtn} ${range === preset.id ? styles.segActive : ""}`}
                  aria-pressed={range === preset.id}
                  onClick={() => handleRangeChange(preset.id)}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className={styles.segmented} role="group" aria-label="Time interval">
              <button
                type="button"
                className={`${styles.segBtn} ${interval === "day" ? styles.segActive : ""}`}
                aria-pressed={interval === "day"}
                onClick={() => setInterval("day")}
              >
                Day
              </button>
              <button
                type="button"
                className={`${styles.segBtn} ${interval === "hour" ? styles.segActive : ""}`}
                aria-pressed={interval === "hour"}
                disabled={hourDisabled}
                title={hourDisabled ? "Hourly buckets are available for 24h and 7d ranges." : undefined}
                onClick={() => setInterval("hour")}
              >
                Hour
              </button>
            </div>
          </div>

          <section className={styles.kpiStrip} aria-label="Link metrics">
            <div className={styles.kpi}>
              <span className={styles.kpiLabel}>Clicks ({range})</span>
              <span className={styles.kpiValue}>{formatNumber(analytics.total_clicks)}</span>
            </div>
            <div className={styles.kpi}>
              <span className={styles.kpiLabel}>Unique visitors ({range})</span>
              <span className={styles.kpiValue}>{formatNumber(analytics.unique_visitors)}</span>
            </div>
            <div className={styles.kpi}>
              <span className={styles.kpiLabel}>All-time clicks</span>
              <span className={styles.kpiValue}>{formatNumber(analytics.all_time_clicks)}</span>
            </div>
          </section>

          <Suspense fallback={<Skeleton height={260} />}>
            <ClicksChart series={analytics.series} interval={analytics.interval} />
          </Suspense>

          <div className={styles.breakdowns}>
            <BreakdownList title="Top referrers" items={analytics.referrers} />
            <BreakdownList title="Browsers" items={analytics.browsers} />
            <BreakdownList title="Operating systems" items={analytics.operating_systems} />
            <BreakdownList title="Devices" items={analytics.devices} />
            {analytics.countries.length > 0 && (
              <BreakdownList title="Countries" items={analytics.countries} />
            )}
          </div>
        </>
      )}

      <Modal open={qrOpen} onClose={() => setQrOpen(false)} title={`QR code for /${link.code}`}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "16px" }}>
          <QrCode value={link.short_url} filename={`snip-${link.code}.png`} size={200} />
          <code className="mono" style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>
            {link.short_url}
          </code>
        </div>
      </Modal>

      <LinkFormDrawer
        open={editOpen}
        mode="edit"
        link={link}
        onClose={() => setEditOpen(false)}
        onSaved={(saved) => {
          queryClient.setQueryData(["link", code], saved);
          void queryClient.invalidateQueries({ queryKey: ["links"] });
          notify({ message: `Updated /${saved.code}.` });
        }}
      />
    </div>
  );
}
