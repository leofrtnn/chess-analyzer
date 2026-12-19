/**
 * A page part that fails to load (network cut, or a page left open across a new version whose files were renamed)
 * must not leave a blank screen: the import is retried, then the page reloads once, then a message offers a reload.
 */
import { Component, lazy, type ComponentType, type ReactNode } from 'react';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyRetry<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try { return await load(); } catch {
      await new Promise((r) => setTimeout(r, 800));
      try { return await load(); } catch (e) {
        // a newer version is online: reload once to get its files
        let last = 0;
        try { last = Number(sessionStorage.getItem('chunk-reload') ?? 0); } catch { /* private mode */ }
        if (Date.now() - last > 30_000) { try { sessionStorage.setItem('chunk-reload', String(Date.now())); } catch { /* private mode */ } location.reload(); }
        throw e;
      }
    }
  });
}

export class Recover extends Component<{ children: ReactNode; reset: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(prev: { reset: string }) { if (prev.reset !== this.props.reset && this.state.failed) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card mx-auto max-w-md text-center" role="alert" data-testid="recover">
        <p className="text-4xl">🔌</p>
        <b className="block text-lg">Cette page n’a pas pu s’afficher.</b>
        <p className="text-sm text-zinc-400">La connexion a peut-être été coupée, ou une nouvelle version vient d’être publiée.</p>
        <button className="btn btn-primary mt-3" onClick={() => location.reload()}>Recharger</button>
      </div>
    );
  }
}
