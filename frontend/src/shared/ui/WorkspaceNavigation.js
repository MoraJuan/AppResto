import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Brand } from './Brand';
export function WorkspaceSidebar({ software = false, children }) {
    const [expanded, setExpanded] = useState(false);
    const location = useLocation();
    useEffect(() => { setExpanded(false); }, [location.pathname, location.search]);
    return _jsxs("aside", { className: `sidebar workspace-sidebar ${software ? 'software-sidebar' : ''}`, children: [_jsxs("div", { className: "sidebar-heading", children: [_jsx(Link, { className: "brand", to: "/comercios", children: _jsx(Brand, {}) }), _jsx("button", { className: "button secondary menu-toggle", "aria-expanded": expanded, "aria-controls": "workspace-menu", onClick: () => setExpanded(!expanded), children: "Men\u00FA" })] }), _jsx("p", { className: "sidebar-label", children: software ? 'SOFTWARE GASTRONÓMICO' : 'ADMINISTRACIÓN' }), _jsx("div", { id: "workspace-menu", className: `workspace-menu ${expanded ? 'expanded' : ''}`, children: children })] });
}
export function Breadcrumbs({ children }) {
    return _jsx("nav", { className: "breadcrumbs", "aria-label": "Ubicaci\u00F3n actual", children: children });
}
