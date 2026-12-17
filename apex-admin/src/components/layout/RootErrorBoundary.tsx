import { Component, type ReactNode } from "react";

/**
 * Last line of defence for errors outside a page (shell, providers, corrupt stored data).
 * Deliberately dependency-free (no kit components, no store) so it renders even if those failed.
 */
export class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  /** Clears only this browser's sign-in session (never clinic data, which lives on the server). */
  private signOutAndReload = () => {
    try {
      localStorage.removeItem("apex.auth");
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
            The workspace hit an unexpected error. No clinic data has been lost: it is stored on the server. Reloading usually fixes this. If it keeps happening, sign out and back in, and tell your administrator.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button onClick={() => location.reload()} className="h-9 rounded-[10px] bg-brand-700 px-4 text-[13.5px] font-medium text-white hover:bg-brand-600">
              Reload
            </button>
            <button onClick={this.signOutAndReload} className="h-9 rounded-[10px] bg-white px-4 text-[13.5px] font-medium text-ink-800 ring-1 ring-line-strong hover:bg-canvas">
              Sign out and reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
