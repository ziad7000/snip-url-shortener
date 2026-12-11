import { useMemo, useState, type KeyboardEvent } from "react";
import { formatNumber } from "../../lib/formatters";
import type { AnalyticsInterval, TimeSeriesPoint } from "../../lib/types";
import styles from "./ClicksChart.module.css";

interface ClicksChartProps {
  series: TimeSeriesPoint[];
  interval: AnalyticsInterval;
}

const VIEW_W = 760;
const VIEW_H = 240;
const PAD = { top: 18, right: 16, bottom: 32, left: 44 };
const PLOT_W = VIEW_W - PAD.left - PAD.right;
const PLOT_H = VIEW_H - PAD.top - PAD.bottom;

function formatBucketLabel(iso: string, interval: AnalyticsInterval): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  if (interval === "hour") {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(date);
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function niceMax(rawMax: number): number {
  if (rawMax <= 4) return 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  if (normalized <= 1.2) return Math.ceil(1.2 * magnitude);
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

export function ClicksChart({ series, interval }: ClicksChartProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const computed = useMemo(() => {
    const rawMax = series.reduce((m, p) => Math.max(m, p.clicks), 0);
    const yMax = niceMax(rawMax);
    const count = series.length;
    const stepX = count > 1 ? PLOT_W / (count - 1) : 0;

    const coords = series.map((point, idx) => {
      const x = count === 1 ? PAD.left + PLOT_W / 2 : PAD.left + idx * stepX;
      const y = PAD.top + PLOT_H - (point.clicks / yMax) * PLOT_H;
      return { x, y, point };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(" ");

    const areaPath =
      coords.length > 0
        ? `${linePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${(PAD.top + PLOT_H).toFixed(1)} L ${coords[0]!.x.toFixed(1)} ${(PAD.top + PLOT_H).toFixed(1)} Z`
        : "";

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      value: Math.round(yMax * ratio),
      y: PAD.top + PLOT_H - ratio * PLOT_H,
    }));

    // Pick up to 6 evenly spaced x-axis tick indices.
    const xTickIndices: number[] = [];
    if (count > 0) {
      const targetTicks = Math.min(6, count);
      for (let i = 0; i < targetTicks; i++) {
        const idx =
          targetTicks === 1 ? 0 : Math.round((i * (count - 1)) / (targetTicks - 1));
        if (!xTickIndices.includes(idx)) xTickIndices.push(idx);
      }
    }

    return { coords, linePath, areaPath, yTicks, xTickIndices, yMax };
  }, [series]);

  const activePoint = activeIdx !== null ? computed.coords[activeIdx] ?? null : null;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (series.length === 0) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setActiveIdx((prev) => (prev === null ? 0 : Math.min(series.length - 1, prev + 1)));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveIdx((prev) => (prev === null ? series.length - 1 : Math.max(0, prev - 1)));
    } else if (event.key === "Escape") {
      setActiveIdx(null);
    }
  };

  return (
    <section className={styles.frame} aria-label="Clicks over time">
      <div className={styles.header}>
        <h2 className={styles.title}>Clicks over time</h2>
        <div className={styles.activeReadout} aria-live="polite">
          {activePoint ? (
            <>
              <span>{formatBucketLabel(activePoint.point.bucket, interval)} UTC: </span>
              <strong>{formatNumber(activePoint.point.clicks)} clicks</strong>
            </>
          ) : (
            <span>Hover or use arrow keys to inspect buckets (UTC)</span>
          )}
        </div>
      </div>

      <div
        className={styles.svgWrap}
        tabIndex={0}
        role="group"
        aria-label="Clicks over time chart. Use left and right arrow keys to inspect individual time buckets."
        onKeyDown={handleKeyDown}
        onMouseLeave={() => setActiveIdx(null)}
        onBlur={() => setActiveIdx(null)}
      >
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className={styles.svg}
          role="img"
          aria-hidden="true"
        >
          {/* Horizontal gridlines & Y ticks */}
          {computed.yTicks.map((tick) => (
            <g key={tick.y}>
              <line
                x1={PAD.left}
                x2={VIEW_W - PAD.right}
                y1={tick.y}
                y2={tick.y}
                className={styles.gridLine}
              />
              <text
                x={PAD.left - 8}
                y={tick.y + 4}
                textAnchor="end"
                className={styles.axisLabel}
              >
                {formatNumber(tick.value)}
              </text>
            </g>
          ))}

          {/* X-axis tick labels */}
          {computed.xTickIndices.map((idx) => {
            const coord = computed.coords[idx];
            if (!coord) return null;
            return (
              <text
                key={idx}
                x={coord.x}
                y={VIEW_H - 8}
                textAnchor="middle"
                className={styles.axisLabel}
              >
                {formatBucketLabel(coord.point.bucket, interval)}
              </text>
            );
          })}

          {/* Area fill & line */}
          {computed.areaPath && <path d={computed.areaPath} className={styles.area} />}
          {computed.linePath && <path d={computed.linePath} className={styles.line} />}

          {/* Active crosshair + point */}
          {activePoint && (
            <>
              <line
                x1={activePoint.x}
                x2={activePoint.x}
                y1={PAD.top}
                y2={PAD.top + PLOT_H}
                className={styles.guide}
              />
              <circle cx={activePoint.x} cy={activePoint.y} r={4.5} className={styles.dotActive} />
            </>
          )}

          {/* Sparse data point markers when few buckets */}
          {computed.coords.length <= 16 &&
            computed.coords.map((c, idx) =>
              idx === activeIdx ? null : (
                <circle key={c.point.bucket} cx={c.x} cy={c.y} r={3} className={styles.dot} />
              ),
            )}

          {/* Invisible hit columns for smooth pointer tracking */}
          {computed.coords.map((c, idx) => {
            const colWidth =
              computed.coords.length > 1 ? PLOT_W / (computed.coords.length - 1) : PLOT_W;
            const hitX = Math.max(PAD.left, c.x - colWidth / 2);
            return (
              <rect
                key={`hit-${c.point.bucket}`}
                x={hitX}
                y={PAD.top}
                width={colWidth}
                height={PLOT_H}
                fill="transparent"
                onMouseEnter={() => setActiveIdx(idx)}
              />
            );
          })}
        </svg>

        {activePoint && (
          <div
            className={styles.tooltip}
            style={{
              left: `${Math.min(88, Math.max(12, (activePoint.x / VIEW_W) * 100))}%`,
            }}
          >
            <div className={styles.tooltipCount}>
              {formatNumber(activePoint.point.clicks)}{" "}
              {activePoint.point.clicks === 1 ? "click" : "clicks"}
            </div>
            <div className={styles.tooltipDate}>
              {formatBucketLabel(activePoint.point.bucket, interval)} UTC
            </div>
          </div>
        )}
      </div>

      {/* Screen-reader data table fallback */}
      <table className="sr-only">
        <caption>Clicks over time ({interval} buckets, UTC)</caption>
        <thead>
          <tr>
            <th>Bucket</th>
            <th>Clicks</th>
          </tr>
        </thead>
        <tbody>
          {series.map((point) => (
            <tr key={point.bucket}>
              <td>{formatBucketLabel(point.bucket, interval)}</td>
              <td>{point.clicks}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
