import { useEffect, useState } from "react";

/** Nilai yang baru berubah setelah pemakai berhenti mengetik/mengubah selama `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
