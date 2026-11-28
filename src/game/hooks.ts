import { useCallback, useEffect, useRef } from "react";

// Keeps a ref in sync with the latest value, so the game loop and event
// handlers can read current state without re-subscribing every render.
export const useLatest = <T>(value: T) => {
  const ref = useRef(value);
  ref.current = value;
  return ref;
};

// Returns after(ms, fn): a setTimeout that is cancelled when the component
// unmounts, so leaving the page mid-sequence never updates state that no
// longer exists.
export const useTimers = () => {
  const pending = useRef(new Set<number>());

  useEffect(() => {
    const ids = pending.current;
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, []);

  return useCallback((ms: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      pending.current.delete(id);
      fn();
    }, ms);
    pending.current.add(id);
  }, []);
};
