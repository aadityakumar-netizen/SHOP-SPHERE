import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { isPreview } from './utils/previewMode';
import { RouteLoading } from './components/RouteBoundary';
const DesignSystemPage = lazy(() => import('./design/DesignSystemPage'));
import './index.css';

const showDesignSystem = (import.meta.env.DEV || isPreview) &&
  window.location.pathname.replace(/\/+$/, '') === '/design-system';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {showDesignSystem ? <Suspense fallback={<RouteLoading />}><DesignSystemPage /></Suspense> : <App />}
  </React.StrictMode>
);
