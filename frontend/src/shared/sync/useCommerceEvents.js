import { useEffect, useRef } from 'react';
import { request } from '../api/client';
// Each mounted commerce/branch context owns its cursor, in-flight request and deduplication set.
export function useCommerceEvents(commerceId, branchId, onInvalidate) {
    const callback = useRef(onInvalidate);
    callback.current = onInvalidate;
    useEffect(() => {
        let stopped = false;
        let timer;
        let controller;
        let cursor;
        let needsResync = false;
        const seen = new Set();
        const seenOrder = [];
        const endpoint = branchId
            ? `/comercios/${encodeURIComponent(commerceId)}/sucursales/${encodeURIComponent(branchId)}/eventos`
            : `/comercios/${encodeURIComponent(commerceId)}/eventos`;
        const schedule = (delay = 3000) => {
            if (stopped || document.visibilityState !== 'visible')
                return;
            if (timer !== undefined)
                window.clearTimeout(timer);
            timer = window.setTimeout(() => { void poll(); }, delay);
        };
        const poll = async () => {
            if (stopped || document.visibilityState !== 'visible' || controller)
                return;
            const currentController = new AbortController();
            controller = currentController;
            try {
                let more = true;
                let shouldReload = false;
                while (more && !stopped && document.visibilityState === 'visible') {
                    const query = new URLSearchParams({ limit: '100' });
                    if (cursor !== undefined)
                        query.set('cursor', cursor);
                    const batch = await request(`${endpoint}?${query}`, { signal: currentController.signal });
                    if (currentController.signal.aborted || stopped)
                        return;
                    if (!Array.isArray(batch.eventos) || typeof batch.cursor !== 'string' || typeof batch.recargar !== 'boolean' || typeof batch.hay_mas !== 'boolean')
                        throw new Error('Respuesta de eventos inválida.');
                    const previousCursor = cursor;
                    cursor = batch.cursor;
                    let containsNewEvent = false;
                    for (const event of batch.eventos) {
                        if (event?.id && !seen.has(event.id)) {
                            seen.add(event.id);
                            seenOrder.push(event.id);
                            containsNewEvent = true;
                            if (seenOrder.length > 1000)
                                seen.delete(seenOrder.shift());
                        }
                    }
                    shouldReload ||= containsNewEvent || batch.recargar || needsResync;
                    needsResync = false;
                    more = batch.hay_mas && (previousCursor === undefined || previousCursor !== batch.cursor);
                }
                if (shouldReload && !stopped)
                    callback.current();
            }
            catch (error) {
                if (!currentController.signal.aborted) {
                    needsResync = true;
                    schedule(3000);
                }
            }
            finally {
                if (controller === currentController) {
                    controller = undefined;
                    schedule();
                }
            }
        };
        const resume = () => {
            if (document.visibilityState !== 'visible')
                return;
            cursor = undefined;
            seen.clear();
            seenOrder.length = 0;
            controller?.abort();
            controller = undefined;
            schedule(0);
        };
        document.addEventListener('visibilitychange', resume);
        window.addEventListener('online', resume);
        schedule(0);
        return () => {
            stopped = true;
            if (timer !== undefined)
                window.clearTimeout(timer);
            controller?.abort();
            document.removeEventListener('visibilitychange', resume);
            window.removeEventListener('online', resume);
        };
    }, [commerceId, branchId]);
}
