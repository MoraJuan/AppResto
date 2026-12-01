import { useEffect, useRef } from 'react';
const eventName = 'resto:branch-invalidated';
export function useBranchRefresh(commerceId, branchId, reload) {
    const callback = useRef(reload);
    callback.current = reload;
    useEffect(() => {
        const listener = (event) => {
            const detail = event.detail;
            if (detail?.commerceId === commerceId && detail.branchId === branchId)
                callback.current();
        };
        window.addEventListener(eventName, listener);
        return () => window.removeEventListener(eventName, listener);
    }, [commerceId, branchId]);
}
export function invalidateBranchResources(commerceId, branchId) {
    window.dispatchEvent(new CustomEvent(eventName, { detail: { commerceId, branchId } }));
}
