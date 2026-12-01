import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
export function ErrorNotice({ message, retry }) {
    return _jsxs("div", { className: "notice error", role: "alert", children: [_jsx("p", { children: message }), retry && _jsx("button", { className: "button secondary", onClick: retry, children: "Volver a intentar" })] });
}
export function Loading({ label = 'Cargando información…' }) {
    return _jsxs("div", { className: "loading", role: "status", children: [_jsx("span", { className: "spinner", "aria-hidden": "true" }), label] });
}
export function Status({ active }) {
    return _jsx("span", { className: `badge ${active ? 'active' : 'inactive'}`, children: active ? 'Activo' : 'Inactivo' });
}
