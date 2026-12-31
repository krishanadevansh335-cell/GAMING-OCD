import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './app/App';
import { PerformanceHud } from './pages/Performance/PerformanceHud';
import './styles/globals.css';
import './styles/motion.css';
import './styles/ui.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {new URLSearchParams(window.location.search).get('hud') === '1' ? <PerformanceHud /> : <App />}
  </React.StrictMode>
);
