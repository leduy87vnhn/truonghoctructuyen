import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './i18n/index.js';
import 'katex/dist/katex.min.css';
import './styles.css';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import WelcomeSplash from './components/WelcomeSplash.jsx';
import { ConfirmProvider, ToastProvider } from './ui.jsx';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>
            <App />
            <WelcomeSplash />
          </AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
