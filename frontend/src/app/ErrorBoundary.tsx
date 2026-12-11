import { Component, type ReactNode } from "react";
import { Button } from "../components/ui";

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Error boundary isolates render failures without crashing the shell.
  }

  render() {
    if (this.state.hasError) {
      return (
        <main
          className="container"
          style={{
            padding: "64px 16px",
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: "16px",
          }}
        >
          <span className="mono" style={{ fontSize: "14px", color: "var(--accent)" }}>
            500 / RENDER_ERROR
          </span>
          <h1 style={{ fontSize: "28px" }}>Something broke on this page.</h1>
          <p style={{ color: "var(--ink-secondary)", maxWidth: "52ch" }}>
            An unexpected error prevented this view from rendering. Reload the page to recover.
          </p>
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload page
          </Button>
        </main>
      );
    }
    return this.props.children;
  }
}
