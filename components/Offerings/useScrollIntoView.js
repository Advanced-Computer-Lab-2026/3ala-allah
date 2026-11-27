// Scrolls the element that gets the returned ref into view whenever one of `deps` changes. Used for forms and detail
// panels that open away from the button that opened them, so the user sees that something happened.
import { useEffect, useRef } from 'react';

export default function useScrollIntoView(deps) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, deps);
  return ref;
}
