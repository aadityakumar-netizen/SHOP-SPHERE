import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { isPreview } from './utils/previewMode';
import DesignSystemPage from './design/DesignSystemPage';
import './index.css';

const showDesignSystem = (import.meta.env.DEV || isPreview) &&
  window.location.pathname.replace(/\/+$/, '') === '/design-system';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {showDesignSystem ? <DesignSystemPage /> : <App />}
  </React.StrictMode>
);
