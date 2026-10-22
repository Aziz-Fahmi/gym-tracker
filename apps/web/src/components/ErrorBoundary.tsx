import { Component, type ErrorInfo, type ReactNode } from "react";

// Without this, any uncaught render error anywhere in the tree unmounts the
// whole app — React tears down #root and all you're left with is <body>'s
// own background (var(--color-bg)), which is black in dark theme and white
// in light theme. That's the literal "screen turns black or white" bug: a
// transient crash deep in a page (e.g. ActiveSession after completing a set)
// took the entire UI down with it instead of failing just that screen.
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Uncaught render error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center"
          style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
        >
          <div className="text-lg font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            Something went wrong
          </div>
          <p className="text-sm max-w-xs" style={{ color: "var(--color-neutral-500)" }}>
            This screen hit an error. Your data is safe, reload to pick back up.
          </p>
          {/* Shown directly on-screen (not just console) so whatever this
              says can be reported back verbatim instead of guessing blind —
              there's no remote devtools access to this phone. */}
          <code className="text-xs max-w-xs break-words" style={{ color: "var(--color-neutral-600)" }}>
            {this.state.error.message}
          </code>
          <button
            onClick={() => {
              this.setState({ error: null });
              window.location.reload();
            }}
            className="btn-primary h-11 px-6 text-sm"
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
