import { useNavigate } from "react-router-dom";
import { Button } from "../components/ui";
import { useDocumentTitle } from "../lib/hooks";
import styles from "./StatusPages.module.css";

interface LinkStatusPageProps {
  kind: "not_found" | "expired" | "app_not_found";
  code?: string | null;
}

export function StatusPage({ kind, code }: LinkStatusPageProps) {
  const navigate = useNavigate();

  const copy =
    kind === "expired"
      ? {
          docTitle: "Link expired | snip/",
          badge: "410 / LINK_EXPIRED",
          heading: "This short link is no longer active.",
          description:
            "The link has either reached its expiration date or was disabled by its owner.",
        }
      : kind === "not_found"
        ? {
            docTitle: "Link not found | snip/",
            badge: "404 / LINK_NOT_FOUND",
            heading: "No short link matches this code.",
            description:
              "Double-check the spelling and letter casing of the short code, or create a new link.",
          }
        : {
            docTitle: "Page not found | snip/",
            badge: "404 / NOT_FOUND",
            heading: "This page does not exist.",
            description:
              "The route you requested is not part of this application. Return home to shorten a link.",
          };

  useDocumentTitle(copy.docTitle);

  return (
    <div className={styles.page}>
      <section className={styles.frame}>
        <span className={styles.statusCode}>{copy.badge}</span>
        <h1 className={styles.title}>{copy.heading}</h1>
        {code && <code className={styles.codeSpecimen}>/{code}</code>}
        <p className={styles.description}>{copy.description}</p>
        <div className={styles.actions}>
          <Button variant="primary" onClick={() => navigate("/")}>
            Shorten a new URL
          </Button>
          <Button variant="secondary" onClick={() => navigate("/dashboard")}>
            Open dashboard
          </Button>
        </div>
      </section>
    </div>
  );
}
