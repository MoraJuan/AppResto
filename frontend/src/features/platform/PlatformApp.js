import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { usePlatformSession } from './SessionProvider';
import { PlatformLogin } from './LoginPage';
import { CommerceList, CommerceDetail, CreateCommerce } from './Commerces';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { errorMessage } from '../../shared/api/client';
function Shell() {
    const { session, logout } = usePlatformSession();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const main = useRef(null);
    const location = useLocation();
    useEffect(() => {
        main.current?.focus();
        setError('');
    }, [location.pathname]);
    async function exit() {
        setBusy(true);
        try {
            await logout();
        }
        catch (e) {
            setError(errorMessage(e));
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs("div", { className: "app-shell", children: [_jsx("a", { href: "#main", className: "skip-link", children: "Ir al contenido" }), _jsxs("aside", { className: "sidebar", children: [_jsxs(Link, { className: "brand", to: "/plataforma/comercios", children: [_jsx("span", { className: "brand-mark", "aria-hidden": "true", children: "R" }), "App Resto"] }), _jsx("p", { className: "sidebar-label", children: "PLATAFORMA" }), _jsxs("nav", { "aria-label": "Navegaci\u00F3n de plataforma", children: [_jsx(NavLink, { to: "/plataforma/comercios", end: true, children: "Comercios" }), _jsx(NavLink, { to: "/plataforma/comercios/nuevo", children: "Alta de comercio" })] }), _jsx("div", { className: "sidebar-foot", children: _jsx("span", { className: "small", children: "Administraci\u00F3n del SaaS" }) })] }), _jsxs("div", { className: "workspace", children: [_jsxs("header", { className: "topbar", children: [_jsxs("div", { children: [_jsx("span", { className: "small muted", children: "ACCESO INTERNO" }), _jsx("strong", { children: "Administraci\u00F3n de la plataforma" })] }), _jsxs("div", { className: "account", children: [_jsx("span", { className: "account-name", children: session?.administrador.nombre }), _jsx("button", { className: "button secondary", disabled: busy, onClick: exit, children: busy ? 'Saliendo…' : 'Cerrar sesión' })] })] }), _jsxs("main", { id: "main", className: "main-content", ref: main, tabIndex: -1, children: [error && _jsx(ErrorNotice, { message: error }), _jsx(Outlet, {})] })] })] }));
}
export function PlatformApp() {
    const { status, message, refresh } = usePlatformSession();
    if (status === 'checking')
        return (_jsx("main", { className: "boot-state", children: _jsx(Loading, { label: "Comprobando acceso de plataforma\u2026" }) }));
    if (status === 'error')
        return (_jsx("main", { className: "boot-state", children: _jsx(ErrorNotice, { message: message, retry: () => {
                    void refresh();
                } }) }));
    if (status === 'anonymous')
        return _jsx(PlatformLogin, {});
    return (_jsx(Routes, { children: _jsxs(Route, { element: _jsx(Shell, {}), children: [_jsx(Route, { path: "/plataforma/comercios", element: _jsx(CommerceList, {}) }), _jsx(Route, { path: "/plataforma/comercios/nuevo", element: _jsx(CreateCommerce, {}) }), _jsx(Route, { path: "/plataforma/comercios/:id", element: _jsx(CommerceDetail, {}) }), _jsx(Route, { path: "*", element: _jsx(Navigate, { to: "/plataforma/comercios", replace: true }) })] }) }));
}
