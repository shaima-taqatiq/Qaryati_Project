import { useEffect, useState } from 'react';
import { ApiError, get } from './api';
export function useResource<T>(path: string | null, revision = 0) {
  const [state, setState] = useState<{
    path: string | null;
    data: T | null;
    loading: boolean;
    error: ApiError | null;
  }>({ path: null, data: null, loading: !!path, error: null });
  useEffect(() => {
    if (!path) {
      setState({ path: null, data: null, loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    setState({ path, data: null, loading: true, error: null });
    void get<T>(path, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted)
          setState({ path, data, loading: false, error: null });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({
            path,
            data: null,
            loading: false,
            error: error instanceof ApiError ? error : new ApiError(503),
          });
      });
    return () => controller.abort();
  }, [path, revision]);
  return state.path === path
    ? state
    : { path, data: null, loading: !!path, error: null };
}
