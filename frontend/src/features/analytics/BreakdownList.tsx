import { formatNumber } from "../../lib/formatters";
import type { BreakdownItem } from "../../lib/types";
import styles from "./BreakdownList.module.css";

interface BreakdownListProps {
  title: string;
  items: BreakdownItem[];
  emptyMessage?: string;
}

export function BreakdownList({
  title,
  items,
  emptyMessage = "No data in this time range.",
}: BreakdownListProps) {
  const maxCount = items.reduce((m, item) => Math.max(m, item.count), 0);

  return (
    <section className={styles.panel} aria-label={title}>
      <div className={styles.header}>
        <h3 className={styles.title}>{title}</h3>
        <span className={styles.colHint}>Clicks / Share</span>
      </div>
      {items.length === 0 ? (
        <p className={styles.empty}>{emptyMessage}</p>
      ) : (
        <ul className={styles.list}>
          {items.map((item) => {
            const barWidth = maxCount > 0 ? Math.max(2, (item.count / maxCount) * 100) : 0;
            return (
              <li key={item.label} className={styles.item}>
                <span
                  className={styles.bar}
                  style={{ width: `${barWidth}%` }}
                  aria-hidden="true"
                />
                <span className={styles.label} title={item.label}>
                  {item.label}
                </span>
                <span className={styles.metrics}>
                  <span className={styles.count}>{formatNumber(item.count)}</span>
                  <span className={styles.pct}>{item.percentage.toFixed(1)}%</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
