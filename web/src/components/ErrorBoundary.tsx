import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

// Without this, an uncaught render/effect error anywhere in the tree
// unmounts the ENTIRE app (React's default behavior) - the whole page,
// sidebar included, silently goes blank with nothing in the UI to explain
// why. This catches that at the root and shows something actionable
// instead, and logs the error so it's traceable (see docs/PLAN.md's
// logging note - console.error here is picked up the same way the API
// Lambda's errors are).
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Unhandled UI error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="auth-shell">
          <div className="auth-card">
            <h3 style={{ marginTop: 0 }}>Something went wrong</h3>
            <p style={{ color: "var(--muted)" }}>
              This page hit an unexpected error. Reloading usually fixes it.
            </p>
            <p className="error">{this.state.error.message}</p>
            <button className="btn" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
