import { useParams } from "react-router-dom";
import { useDocumentTitle } from "../../lib/hooks";

export function LinkDetailPage() {
  const { code = "" } = useParams();
  useDocumentTitle(`${code ? `/${code}` : "Link"} analytics | snip/`);
  return (
    <section style={{ padding: "32px 0" }}>
      <h1 style={{ fontSize: "28px" }} className="mono">
        /{code}
      </h1>
      <p style={{ marginTop: "8px", color: "var(--ink-secondary)" }}>
        Time-series analytics chart and breakdowns land in Milestone 11.
      </p>
    </section>
  );
}
