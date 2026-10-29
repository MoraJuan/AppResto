import { useEffect, useRef } from 'react'

const eventName = 'resto:branch-invalidated'
export function useBranchRefresh(commerceId: string, branchId: string, reload: () => void) {
  const callback = useRef(reload)
  callback.current = reload
  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ commerceId: string; branchId: string }>).detail
      if (detail?.commerceId === commerceId && detail.branchId === branchId) callback.current()
    }
    window.addEventListener(eventName, listener)
    return () => window.removeEventListener(eventName, listener)
  }, [commerceId, branchId])
}

export function invalidateBranchResources(commerceId: string, branchId: string) {
  window.dispatchEvent(new CustomEvent(eventName, { detail: { commerceId, branchId } }))
}
