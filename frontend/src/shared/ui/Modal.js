import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useId, useRef, useState } from 'react';
export function Modal({ title, children, onClose, busy = false, className = '' }) {
    const ref = useRef(null);
    const inlineRef = useRef(null);
    const nested = useState(() => Boolean(document.querySelector('dialog[open]')))[0];
    const titleId = useId();
    const closeRef = useRef(onClose);
    const busyRef = useRef(busy);
    closeRef.current = onClose;
    busyRef.current = busy;
    useEffect(() => {
        const previous = document.activeElement;
        if (!nested)
            ref.current?.showModal();
        else
            inlineRef.current?.focus();
        return () => { previous?.focus(); };
    }, [nested]);
    useEffect(() => {
        if (!nested)
            return;
        const escape = (event) => { if (event.key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!busyRef.current)
                closeRef.current();
        } };
        document.addEventListener('keydown', escape, true);
        return () => document.removeEventListener('keydown', escape, true);
    }, [nested]);
    if (nested)
        return _jsxs("section", { ref: inlineRef, className: "nested-panel", role: "region", "aria-labelledby": titleId, tabIndex: -1, children: [_jsxs("div", { className: "modal-heading", children: [_jsx("h2", { id: titleId, children: title }), _jsx("button", { type: "button", className: "icon-button", "aria-label": "Cerrar formulario", disabled: busy, onClick: onClose, children: "\u00D7" })] }), children] });
    return _jsxs("dialog", { ref: ref, className: className, "aria-labelledby": titleId, onCancel: event => { event.preventDefault(); if (!busy)
            onClose(); }, children: [_jsxs("div", { className: "modal-heading", children: [_jsx("h2", { id: titleId, children: title }), _jsx("button", { type: "button", className: "icon-button", "aria-label": "Cerrar formulario", disabled: busy, onClick: onClose, children: "\u00D7" })] }), children] });
}
