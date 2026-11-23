import { Component, type ReactNode } from "react";
import { DB_KEY } from "@/types";

/**
 * Last line of defence for errors outside a page (shell, providers, corrupt stored data).
 * Deliberately dependency-free (no kit components, no store) so it renders even if those failed.
 */
export class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  private resetData = () => {
    try {
      localStorage.removeItem(DB_KEY);
      localStorage.removeItem("apex.crm.touched");
    } catch {
      /* storage unavailable */
    }
    location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-card">
          <h1 className="font-display text-[22px] font-[500] text-ink-950">Something went wrong</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-ink-500">
            The dashboard hit an unexpected error. Reloading usually fixes it. If it keeps happening, the demo data saved in this browser may be damaged and can be reset.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button onClick={() => location.reload()} className="h-9 rounded-[10px] bg-brand-700 px-4 text-[13.5px] font-medium text-white hover:bg-brand-600">
              Reload
            </button>
            <button onClick={this.resetData} className="h-9 rounded-[10px] bg-white px-4 text-[13.5px] font-medium text-ink-800 ring-1 ring-line-strong hover:bg-canvas">
              Reset demo data
            </button>
          </div>
        </div>
      </div>
    );
  }
}
