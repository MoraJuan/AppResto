import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Breadcrumbs, WorkspaceSidebar } from '../shared/ui/WorkspaceNavigation';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { LoginPage } from '../features/auth/LoginPage';
import { useSession } from '../features/auth/SessionProvider';
import { roleLabels } from '../features/organization/types';
import { ErrorNotice, Loading } from '../shared/ui/Feedback';
import { errorMessage } from '../shared/api/client';
const BranchWorkspace = lazy(() => import('../features/catalog/BranchWorkspace').then(module => ({ default: module.BranchWorkspace })));
const CommercePage = lazy(() => import('../features/organization/CommercePage').then(module => ({ default: module.CommercePage })));
const BranchesPage = lazy(() => import('../features/organization/BranchesPage').then(module => ({ default: module.BranchesPage })));
const MembersPage = lazy(() => import('../features/organization/MembersPage').then(module => ({ default: module.MembersPage })));
const TablesPage = lazy(() => import('../features/service/TablesPage').then(module => ({ default: module.TablesPage })));
const OrdersPage = lazy(() => import('../features/service/OrdersPage').then(module => ({ default: module.OrdersPage })));
const OrderDetailPage = lazy(() => import('../features/service/OrdersPage').then(module => ({ default: module.OrderDetailPage })));
const SalonsPage = lazy(() => import('../features/service/SalonsPage').then(module => ({ default: module.SalonsPage })));
const KitchenPage = lazy(() => import('../features/service/KitchenPage').then(module => ({ default: module.KitchenPage })));
const CashPage = lazy(() => import('../features/service/CashPage').then(module => ({ default: module.CashPage })));
const CollectionsPage = lazy(() => import('../features/service/CollectionsPage').then(module => ({ default: module.CollectionsPage })));
const SalesPage = lazy(() => import('../features/service/SalesPage').then(module => ({ default: module.SalesPage })));
const PaymentDetailPage = lazy(() => import('../features/service/PaymentDetailPage').then(module => ({ default: module.PaymentDetailPage })));
const FinancialSaleDetailPage = lazy(() => import('../features/service/FinancialSaleDetailPage').then(module => ({ default: module.FinancialSaleDetailPage })));
const CashSessionDetailPage = lazy(() => import('../features/service/CashSessionDetailPage').then(module => ({ default: module.CashSessionDetailPage })));
const InventoryPage = lazy(() => import('../features/inventory/InventoryPage').then(module => ({ default: module.InventoryPage })));
const PartiesPage = lazy(() => import('../features/parties/PartiesPage').then(module => ({ default: module.PartiesPage })));
function RouteLoading() { return _jsx(Loading, { label: "Cargando secci\u00F3n\u2026" }); }
function CommercePicker() {
    const { session } = useSession();
    return _jsxs("section", { children: [_jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "ESPACIO DE TRABAJO" }), _jsx("h1", { children: "Tus comercios" }), _jsx("p", { className: "muted", children: "Eleg\u00ED el comercio con el que vas a trabajar." })] }) }), session?.comercios.length ? _jsx("div", { className: "commerce-grid", children: session.comercios.map(commerce => _jsxs(Link, { className: "commerce-card", to: `/comercios/${commerce.id}/sucursales`, children: [_jsx("span", { className: "card-monogram", "aria-hidden": "true", children: commerce.nombre.slice(0, 1).toUpperCase() }), _jsx("span", { className: "badge", children: roleLabels[commerce.rol] }), _jsx("h2", { children: commerce.nombre }), _jsxs("p", { children: [commerce.moneda, " \u00B7 ", commerce.slug] }), _jsxs("span", { className: "card-link", children: ["Abrir comercio ", _jsx("span", { "aria-hidden": "true", children: "\u2192" })] })] }, commerce.id)) }) : _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "No ten\u00E9s comercios disponibles" }), _jsx("p", { children: "Pedile al propietario que revise tu acceso." })] })] });
}
function Shell() {
    const { session, logout } = useSession();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const location = useLocation();
    const main = useRef(null);
    const commerce = session?.comercios.find(item => location.pathname.startsWith(`/comercios/${item.id}/`));
    useEffect(() => { main.current?.focus(); setError(''); }, [location.pathname]);
    const exit = async () => { setBusy(true); setError(''); try {
        await logout();
    }
    catch (error) {
        setError(errorMessage(error));
    }
    finally {
        setBusy(false);
    } };
    return _jsxs("div", { className: "app-shell administration-workspace", children: [_jsx("a", { href: "#main", className: "skip-link", children: "Ir al contenido" }), _jsxs(WorkspaceSidebar, { children: [_jsxs("nav", { "aria-label": "Navegaci\u00F3n principal", children: [_jsx(NavLink, { to: "/comercios", end: true, children: "Mis comercios" }), commerce && _jsxs(_Fragment, { children: [_jsx(NavLink, { to: `/comercios/${commerce.id}/sucursales`, children: "Sucursales" }), _jsx(NavLink, { to: `/comercios/${commerce.id}/datos`, children: "Datos del comercio" }), commerce.rol === 'propietario' && _jsx(NavLink, { to: `/comercios/${commerce.id}/empleados`, children: "Empleados" })] })] }), _jsxs("div", { className: "sidebar-foot", children: [_jsx("span", { className: "small", children: "Organizaci\u00F3n y acceso" }), _jsx("span", { className: "small muted", children: "App Resto" })] })] }), _jsxs("div", { className: "workspace", children: [_jsxs("header", { className: "topbar", children: [_jsxs("div", { children: [_jsx("span", { className: "small muted", children: "ADMINISTRACI\u00D3N" }), _jsx("strong", { children: commerce?.nombre ?? 'Administración' })] }), _jsxs("div", { className: "account", children: [_jsx("span", { className: "account-name", children: session?.usuario.nombre }), _jsx("button", { className: "button secondary", onClick: exit, disabled: busy, children: busy ? 'Saliendo…' : 'Cerrar sesión' })] })] }), _jsxs("main", { id: "main", ref: main, tabIndex: -1, className: "main-content", children: [_jsxs(Breadcrumbs, { children: [_jsx(Link, { to: "/comercios", children: "Mis comercios" }), commerce && _jsxs(_Fragment, { children: [_jsx("span", { "aria-hidden": "true", children: "/" }), _jsx(Link, { to: `/comercios/${commerce.id}/sucursales`, children: commerce.nombre }), _jsx("span", { "aria-hidden": "true", children: "/" }), _jsx("span", { "aria-current": "page", children: location.pathname.endsWith('/datos') ? 'Datos del comercio' : location.pathname.endsWith('/empleados') ? 'Empleados' : 'Sucursales' })] })] }), error && _jsx(ErrorNotice, { message: error }), _jsx(Outlet, {})] })] })] });
}
export function CommerceBoundary() {
    const { commerceId } = useParams();
    const { session } = useSession();
    const commerce = session?.comercios.find(item => item.id === commerceId);
    if (!commerce)
        return _jsxs("section", { className: "empty-state", children: [_jsx("h1", { children: "Comercio no disponible" }), _jsx("p", { children: "Tu cuenta no tiene acceso activo a este comercio." }), _jsx(Link, { className: "button primary", to: "/comercios", children: "Volver a mis comercios" })] });
    return _jsx(Outlet, { context: commerce });
}
export function App() {
    const { status, refresh, message } = useSession();
    if (status === 'checking')
        return _jsx("main", { className: "boot-state", children: _jsx(Loading, { label: "Comprobando tu sesi\u00F3n\u2026" }) });
    if (status === 'error')
        return _jsx("main", { className: "boot-state", children: _jsx(ErrorNotice, { message: message, retry: () => { void refresh(); } }) });
    if (status === 'anonymous')
        return _jsx(LoginPage, {});
    return _jsx(Suspense, { fallback: _jsx("main", { className: "route-loading", "aria-live": "polite", children: _jsx(RouteLoading, {}) }), children: _jsxs(Routes, { children: [_jsx(Route, { path: "/comercios/:commerceId/sucursales/:branchId", element: _jsx(CommerceBoundary, {}), children: _jsxs(Route, { element: _jsx(BranchWorkspace, {}), children: [_jsx(Route, { index: true, element: null }), _jsx(Route, { path: "mesas", element: _jsx(TablesPage, {}) }), _jsx(Route, { path: "mesas/:mesaId", element: _jsx(TablesPage, {}) }), _jsx(Route, { path: "configuracion-mesas", element: _jsx(SalonsPage, {}) }), _jsx(Route, { path: "pedidos", element: _jsx(OrdersPage, {}) }), _jsx(Route, { path: "pedidos/:pedidoId", element: _jsx(OrderDetailPage, {}) }), _jsx(Route, { path: "cocina", element: _jsx(KitchenPage, {}) }), _jsx(Route, { path: "cobros", element: _jsx(CollectionsPage, {}) }), _jsx(Route, { path: "ventas", element: _jsx(SalesPage, {}) }), _jsx(Route, { path: "ventas/:ventaId", element: _jsx(FinancialSaleDetailPage, {}) }), _jsx(Route, { path: "pagos/:pagoId", element: _jsx(PaymentDetailPage, {}) }), _jsx(Route, { path: "caja", element: _jsx(CashPage, {}) }), _jsx(Route, { path: "caja/sesiones/:sesionId", element: _jsx(CashSessionDetailPage, {}) }), _jsx(Route, { path: "stock", element: _jsx(InventoryPage, {}) }), _jsx(Route, { path: "clientes", element: _jsx(PartiesPage, {}) })] }) }), _jsxs(Route, { element: _jsx(Shell, {}), children: [_jsx(Route, { path: "/comercios", element: _jsx(CommercePicker, {}) }), _jsxs(Route, { path: "/comercios/:commerceId", element: _jsx(CommerceBoundary, {}), children: [_jsx(Route, { index: true, element: _jsx(Navigate, { to: "sucursales", replace: true }) }), _jsx(Route, { path: "sucursales", element: _jsx(BranchesPage, {}) }), _jsx(Route, { path: "datos", element: _jsx(CommercePage, {}) }), _jsx(Route, { path: "empleados", element: _jsx(MembersPage, {}) })] }), _jsx(Route, { path: "*", element: _jsx(Navigate, { to: "/comercios", replace: true }) })] })] }) });
}
