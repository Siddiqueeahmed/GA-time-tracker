import { Component } from "react";
import * as Sentry from "@sentry/react";

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(err, info) {
    Sentry.captureException(err, { extra: info });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: "100vh", display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center",
          background: "#080808", color: "#f2ede4", fontFamily: "monospace",
          gap: 16,
        }}>
          <div style={{ fontSize: 32 }}>⚠</div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>Something went wrong</div>
          <div style={{ fontSize: 12, color: "#999" }}>
            The error has been reported. Please reload to continue.
          </div>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: 8, padding: "10px 24px", background: "#c8f135",
              color: "#111", border: "none", borderRadius: 6,
              cursor: "pointer", fontFamily: "monospace", fontSize: 12,
              fontWeight: 500, textTransform: "uppercase", letterSpacing: ".07em",
            }}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
