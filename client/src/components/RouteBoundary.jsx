import React from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';

export function RouteLoading() {
  return (
    <div className="ss-route-state" role="status" aria-live="polite">
      <Loader2 className="animate-spin" size={28} aria-hidden="true" />
      <p>Loading page…</p>
    </div>
  );
}

// A cached entry document can reference a retired chunk after a deployment.
// Keep the navigation usable, and allow an explicit reload (never loop).
export default class RouteBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) {
      return (
        <section className="ss-route-state" role="alert">
          <AlertCircle size={28} aria-hidden="true" />
          <h1>Unable to load this page</h1>
          <p>Check your connection or reload to get the latest version of ShopSphere.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button className="ss-button ss-button--primary" type="button" onClick={() => window.location.reload()}>Reload page</button>
            <Link className="ss-button ss-button--secondary" to="/">Return to home</Link>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}
