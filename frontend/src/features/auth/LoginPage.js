import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Brand } from '../../shared/ui/Brand';
import { useState } from 'react';
import { useSession } from './SessionProvider';
import { errorMessage } from '../../shared/api/client';
import { ErrorNotice } from '../../shared/ui/Feedback';
export function LoginPage() {
    const { login, message } = useSession();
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
    return _jsxs("main", { className: "login-page", children: [_jsxs("section", { className: "login-story", "aria-label": "App Resto", children: [_jsx("div", { className: "brand", children: _jsx(Brand, {}) }), _jsxs("div", { className: "story-copy", children: [_jsx("span", { className: "eyebrow", children: "TU COMERCIO, EN ORDEN" }), _jsxs("h1", { children: ["Una base simple.", _jsx("br", {}), "Un equipo conectado."] }), _jsx("p", { children: "Administr\u00E1 tus comercios, organiz\u00E1 las sucursales y dale a cada persona el acceso que necesita." })] }), _jsx("span", { className: "story-foot", children: "Organizaci\u00F3n y acceso" })] }), _jsx("section", { className: "login-content", children: _jsxs("form", { className: "login-form", onSubmit: submit, children: [_jsx("span", { className: "eyebrow", children: "BIENVENIDO" }), _jsx("h2", { children: "Ingres\u00E1 a tu cuenta" }), _jsx("p", { className: "muted", children: "Us\u00E1 el acceso que te dio tu comercio." }), message && _jsx("div", { className: "notice", role: "status", children: message }), error && _jsx(ErrorNotice, { message: error }), _jsxs("fieldset", { disabled: busy, children: [_jsx("label", { htmlFor: "email", children: "Correo electr\u00F3nico" }), _jsx("input", { id: "email", name: "email", type: "email", autoComplete: "username", maxLength: 254, placeholder: "nombre@comercio.com", required: true, autoFocus: true }), _jsx("label", { htmlFor: "password", children: "Contrase\u00F1a" }), _jsxs("div", { className: "password-field", children: [_jsx("input", { id: "password", name: "password", type: visible ? 'text' : 'password', autoComplete: "current-password", required: true }), _jsx("button", { type: "button", "aria-label": visible ? 'Ocultar contraseña' : 'Mostrar contraseña', onClick: () => setVisible(!visible), children: visible ? 'Ocultar' : 'Mostrar' })] }), _jsx("button", { className: "button primary full", type: "submit", children: busy ? 'Ingresando…' : 'Ingresar' })] }), _jsx("p", { className: "login-help", children: "Si todav\u00EDa no ten\u00E9s acceso, ped\u00EDselo al propietario de tu comercio." })] }) })] });
}
