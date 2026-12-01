import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { usePlatformSession } from './SessionProvider';
import { errorMessage } from '../../shared/api/client';
import { ErrorNotice } from '../../shared/ui/Feedback';
export function PlatformLogin() {
    const { login, message } = usePlatformSession();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [visible, setVisible] = useState(false);
    async function submit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        setBusy(true);
        setError('');
        try {
            await login(String(data.get('email')), String(data.get('password')));
        }
        catch (error) {
            setError(errorMessage(error));
            form.querySelector('#password')?.focus();
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs("main", { className: "login-page", children: [_jsxs("section", { className: "login-story", "aria-label": "App Resto", children: [_jsxs("div", { className: "brand", children: [_jsx("span", { className: "brand-mark", "aria-hidden": "true", children: "R" }), "App Resto"] }), _jsxs("div", { className: "story-copy", children: [_jsx("span", { className: "eyebrow", children: "ADMINISTRACI\u00D3N DE LA PLATAFORMA" }), _jsxs("h1", { children: ["Tus comercios.", _jsx("br", {}), "Una plataforma."] }), _jsx("p", { children: "Gestion\u00E1 el alta y la habilitaci\u00F3n de los comercios que usan App Resto." })] }), _jsx("span", { className: "story-foot", children: "Administraci\u00F3n del SaaS" })] }), _jsx("section", { className: "login-content", children: _jsxs("form", { className: "login-form", onSubmit: submit, children: [_jsx("span", { className: "eyebrow", children: "ACCESO INTERNO" }), _jsx("h2", { children: "Ingres\u00E1 a la plataforma" }), _jsx("p", { className: "muted", children: "Us\u00E1 tu cuenta de administrador de plataforma." }), message && (_jsx("div", { className: "notice", role: "status", children: message })), error && _jsx(ErrorNotice, { message: error }), _jsxs("fieldset", { disabled: busy, children: [_jsx("label", { htmlFor: "email", children: "Correo electr\u00F3nico" }), _jsx("input", { id: "email", name: "email", type: "email", autoComplete: "username", maxLength: 254, placeholder: "administrador@plataforma.com", required: true, autoFocus: true }), _jsx("label", { htmlFor: "password", children: "Contrase\u00F1a" }), _jsxs("div", { className: "password-field", children: [_jsx("input", { id: "password", name: "password", type: visible ? 'text' : 'password', autoComplete: "current-password", required: true }), _jsx("button", { type: "button", "aria-label": visible ? 'Ocultar contraseña' : 'Mostrar contraseña', onClick: () => setVisible(!visible), children: visible ? 'Ocultar' : 'Mostrar' })] }), _jsx("button", { className: "button primary full", type: "submit", children: busy ? 'Ingresando…' : 'Ingresar' })] }), _jsx("p", { className: "login-help", children: "Este acceso es exclusivo para la administraci\u00F3n del SaaS." })] }) })] }));
}
