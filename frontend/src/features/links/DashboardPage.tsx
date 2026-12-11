import { useDocumentTitle } from "../../lib/hooks";

export function DashboardPage() {
  useDocumentTitle("Dashboard | snip/");
  return (
    <section style={{ padding: "32px 0" }}>
      <h1 style={{ fontSize: "28px" }}>Links dashboard</h1>
      <p style={{ marginTop: "8px", color: "var(--ink-secondary)" }}>
        Dashboard table, filters, and link management drawer land in Milestone 10.
      </p>
    </section>
  );
}
