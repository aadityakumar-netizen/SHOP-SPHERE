import React, { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import RouteBoundary, { RouteLoading } from '../components/RouteBoundary';
import { routeTitle } from '../utils/routePresentation';

export default function RootLayout() {
  const { pathname } = useLocation();
  const main = useRef(null);
  const previousPath = useRef(pathname);
  useEffect(() => {
    document.title = routeTitle(pathname);
    // Focus the landmark only when moving to a different page, not when
    // typing, filtering a catalogue, or switching query-backed admin tabs.
    if (previousPath.current !== pathname) {
      previousPath.current = pathname;
      main.current?.focus({ preventScroll: true });
    }
  }, [pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-sphere-cloud text-sphere-navy">
      <Navbar />
      <main ref={main} id="main-content" tabIndex={-1} className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-4 lg:px-6 py-6">
        <RouteBoundary key={pathname}>
          <Suspense fallback={<RouteLoading />}><Outlet /></Suspense>
        </RouteBoundary>
      </main>
      <Footer />
    </div>
  );
}
