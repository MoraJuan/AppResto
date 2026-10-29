import { useEffect, useReducer, useState } from 'react'
import { errorMessage } from '../api/client'

type State<T> = { loading: boolean; data?: T; error: string }

// Each request owns its cancellation signal; old commerce responses cannot replace new ones.
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [version, reload] = useReducer((value: number) => value + 1, 0)
  const [state, setState] = useState<State<T>>({ loading: true, error: '' })
  useEffect(() => {
    const controller = new AbortController()
    // Keep the last value for refreshes in this keyed context so an active editor
    // is not unmounted when polling invalidates its resource.
    setState(current => ({ ...current, loading: true, error: '' }))
    load(controller.signal).then(
      data => { if (!controller.signal.aborted) setState({ loading: false, data, error: '' }) },
      error => { if (!controller.signal.aborted) setState({ loading: false, error: errorMessage(error) }) },
    )
    return () => controller.abort()
  }, [load, version])
  return { ...state, reload }
}
