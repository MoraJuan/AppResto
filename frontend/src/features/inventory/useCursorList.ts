import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import type { Page } from './api'

type State<P> = { loading: boolean; loadingMore: boolean; data?: P; error: string }
type LoadPage<P> = (cursor: string | undefined, signal: AbortSignal) => Promise<P>

// P may extend Page with fields that describe the whole list (such as totals); each page refreshes them.
export function useCursorList<T, P extends Page<T> = Page<T>>(loadPage: LoadPage<P>) {
  const [version, reload] = useReducer((value: number) => value + 1, 0)
  const [state, setState] = useState<State<P>>({ loading: true, loadingMore: false, error: '' })
  const controllerRef = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    controllerRef.current = controller
    setState({ loading: true, loadingMore: false, data: undefined, error: '' })
    loadPage(undefined, controller.signal).then(
      data => { if (!controller.signal.aborted) setState({ loading: false, loadingMore: false, data, error: '' }) },
      error => { if (!controller.signal.aborted) setState({ loading: false, loadingMore: false, error: errorMessage(error) }) },
    )
    return () => { controller.abort(); if (controllerRef.current === controller) controllerRef.current = null }
  }, [loadPage, version])

  const loadMore = useCallback(async () => {
    const cursor = state.data?.siguiente_cursor
    const controller = controllerRef.current
    if (!cursor || !controller || controller.signal.aborted || state.loadingMore) return
    setState(current => ({ ...current, loadingMore: true, error: '' }))
    try {
      const next = await loadPage(cursor, controller.signal)
      if (!controller.signal.aborted) setState(current => ({ loading: false, loadingMore: false, data: { ...next, items: [...(current.data?.items ?? []), ...next.items] }, error: '' }))
    } catch (error) {
      if (!controller.signal.aborted) setState(current => ({ ...current, loadingMore: false, error: errorMessage(error) }))
    }
  }, [loadPage, state.data?.siguiente_cursor, state.loadingMore])
  return { ...state, reload, loadMore }
}
