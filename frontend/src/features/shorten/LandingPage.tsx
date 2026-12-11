import { useDocumentTitle } from "../../lib/hooks";

export function LandingPage() {
  useDocumentTitle("snip/ | Short links with click analytics");
  return (
    <section style={{ padding: "48px 0" }}>
      <h1 style={{ fontSize: "clamp(30px, 4.5vw, 40px)", letterSpacing: "-0.025em" }}>
        Short links built for speed and inspection.
      </h1>
      <p style={{ marginTop: "12px", color: "var(--ink-secondary)", maxWidth: "60ch" }}>
        Paste any URL to create a short link immediately. Full shortening flow lands in Milestone 9.
      </p>
    </section>
  );
}
