import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui";

/** Keeps a crash inside one page: the sidebar and top bar stay usable. Resets when `resetKey` (the route) changes. */
export class PageErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) console.error("Page crashed:", error, info.componentStack);
  }

  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto mt-16 flex max-w-md flex-col items-center rounded-2xl bg-surface px-8 py-12 text-center shadow-card">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <AlertTriangle size={20} />
        </span>
        <h2 className="mt-4 text-[15px] font-semibold text-ink-900">This page couldn't load</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-500">
          Something went wrong while showing this view. Your data is safe in this browser. Try again, or pick another page from the sidebar.
        </p>
        <Button
          variant="secondary"
          icon={RotateCcw}
          className="mt-6"
          onClick={() => {
            // A failed lazy import is cached by React.lazy; only a reload fetches the new build.
            if (/dynamically imported module|Failed to fetch|Loading chunk/i.test(this.state.error?.message ?? "")) location.reload();
            else this.setState({ error: null });
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
}
