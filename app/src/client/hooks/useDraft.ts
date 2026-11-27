import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Rozpracovaná úprava hodnoty ze serveru. Dokud uživatel nic nezměnil, sleduje živá data
 * (např. ruční úpravu YAML); jakmile začne psát, jeho text se nepřepisuje.
 */
export function useDraft<T>(source: T) {
  const [draft, setDraftState] = useState<T>(source);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const key = JSON.stringify(source);

  useEffect(() => {
    if (!dirtyRef.current) setDraftState(source);
    // source sledujeme přes jeho serializovanou podobu, aby se draft nepřepisoval při každém snapshotu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const setDraft = useCallback((next: T | ((prev: T) => T)) => {
    dirtyRef.current = true;
    setDirty(true);
    setDraftState(next);
  }, []);

  const reset = useCallback(() => {
    dirtyRef.current = false;
    setDirty(false);
    setDraftState(source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const markSaved = useCallback(() => {
    dirtyRef.current = false;
    setDirty(false);
  }, []);

  return { draft, setDraft, dirty, reset, markSaved };
}
