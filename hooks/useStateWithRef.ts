import { useCallback, useRef, useState } from "react";

/**
 * State that is also mirrored in a ref, so a submit handler can read the
 * latest value without being recreated each time it changes.
 */
export function useStateWithRef<T>(initial: T) {
  const [value, setValueState] = useState(initial);
  const ref = useRef(initial);

  const setValue = useCallback((next: T) => {
    setValueState(next);
    ref.current = next;
  }, []);

  return [value, setValue, ref] as const;
}
