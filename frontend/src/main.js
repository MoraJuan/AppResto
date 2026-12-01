import { jsx as _jsx } from "react/jsx-runtime";
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { App } from './app/App';
import { SessionProvider } from './features/auth/SessionProvider';
import './app/styles.css';
import { PlatformApp } from './features/platform/PlatformApp';
import { PlatformSessionProvider } from './features/platform/SessionProvider';
function Entry() {
    const { pathname } = useLocation();
    return pathname === '/plataforma' || pathname.startsWith('/plataforma/') ? (_jsx(PlatformSessionProvider, { children: _jsx(PlatformApp, {}) })) : (_jsx(SessionProvider, { children: _jsx(App, {}) }));
}
createRoot(document.getElementById('root')).render(_jsx(StrictMode, { children: _jsx(BrowserRouter, { children: _jsx(Entry, {}) }) }));
