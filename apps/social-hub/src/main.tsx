import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles-tokens.css';
import './styles.css';
import './styles-space.css';
import './styles-workspace.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
