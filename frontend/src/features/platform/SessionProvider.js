import { jsx as _jsx } from "react/jsx-runtime";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, errorMessage } from '../../shared/api/client';
import { request, sessionExpiredEvent, setCsrfToken } from './api';
const Context = createContext(null);
export function PlatformSessionProvider({ children }) {
    const [state, setState] = useState({ status: 'checking', message: '' });
    const generation = useRef(0);
    const refresh = useCallback(async () => {
        const ticket = ++generation.current;
        try {
            const session = await request('/auth/session', { notifyUnauthorized: false });
            if (ticket !== generation.current)
                return;
            setCsrfToken(session.csrf_token);
            setState({ status: 'active', session, message: '' });
        }
        catch (error) {
            if (ticket !== generation.current)
                return;
            if (error instanceof ApiError && error.status === 401) {
                setCsrfToken('');
                setState((current) => ({
                    status: 'anonymous',
                    message: current.status === 'active' ? 'Tu sesión terminó. Ingresá nuevamente.' : '',
                }));
            }
            else {
                setState((current) => current.status === 'active' ? current : { status: 'error', message: errorMessage(error) });
            }
        }
    }, []);
    useEffect(() => {
        void refresh();
        const expired = () => {
            generation.current++;
            setCsrfToken('');
            setState({ status: 'anonymous', message: 'Tu sesión terminó. Ingresá nuevamente.' });
        };
        const focus = () => {
            void refresh();
        };
        window.addEventListener(sessionExpiredEvent, expired);
        window.addEventListener('focus', focus);
        return () => {
            generation.current++;
            window.removeEventListener(sessionExpiredEvent, expired);
            window.removeEventListener('focus', focus);
        };
    }, [refresh]);
    const login = async (email, password) => {
        const ticket = ++generation.current;
        const result = await request('/auth/login', {
            method: 'POST',
            body: { email, password },
            notifyUnauthorized: false,
        });
        if (ticket !== generation.current)
            return;
        setCsrfToken(result.csrf_token);
        // Read the authoritative commerce list and current roles after authentication.
        const session = await request('/auth/session');
        if (ticket !== generation.current)
            return;
        setState({ status: 'active', session, message: '' });
    };
    const logout = async () => {
        await request('/auth/logout', { method: 'POST' });
        generation.current++;
        setCsrfToken('');
        setState({ status: 'anonymous', message: '' });
    };
    return _jsx(Context.Provider, { value: { ...state, login, logout, refresh }, children: children });
}
export function usePlatformSession() {
    const context = useContext(Context);
    if (!context)
        throw new Error('PlatformSessionProvider is required');
    return context;
}
