import { useCallback, useEffect, useState } from 'react';
import api, { errorMessage } from './api';

/** GET `url` on mount / when it changes. Returns { data, error, loading, reload }. */
export default function useApi(url) {
  const [state, setState] = useState({ data: null, error: '', loading: Boolean(url) });
  const load = useCallback(async () => {
    if (!url) return;
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const r = await api.get(url);
      setState({ data: r.data, error: '', loading: false });
    } catch (e) {
      setState({ data: null, error: errorMessage(e), loading: false });
    }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}
