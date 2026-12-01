import { useEffect, useReducer, useRef, useState } from 'react';
import { errorMessage } from '../api/client';
// Each request owns its cancellation signal; old commerce responses cannot replace new ones.
export function useResource(load) {
    const [version, reload] = useReducer((value) => value + 1, 0);
    const [state, setState] = useState({ loading: true, error: '' });
    const previousLoad = useRef(load);
    useEffect(() => {
        const controller = new AbortController();
        // Preserve the value for refreshes, but never carry data into a new resource context.
        const sameContext = previousLoad.current === load;
        previousLoad.current = load;
        setState(current => ({ loading: true, data: sameContext ? current.data : undefined, error: '' }));
        load(controller.signal).then(data => { if (!controller.signal.aborted)
            setState({ loading: false, data, error: '' }); }, error => { if (!controller.signal.aborted)
            setState(current => ({ loading: false, data: sameContext ? current.data : undefined, error: errorMessage(error) })); });
        return () => controller.abort();
    }, [load, version]);
    return { ...state, reload };
}
