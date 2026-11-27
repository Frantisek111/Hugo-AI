/**
 * Živý stav aplikace ze serveru (SSE /api/udalosti). Jedno spojení pro celou aplikaci.
 *
 *   const { snapshot, spojeni } = useLive();
 *   const device = useDevice(id);
 *
 * snapshot je null jen do prvního načtení. Po výpadku se EventSource sám připojí znovu.
 * Po uložení přes api.* není nutné nic obnovovat – server pošle nový snapshot sám.
 */
import { useSyncExternalStore } from 'react';
import type { Device, Snapshot } from '@shared/schema';

export type Spojeni = 'pripojuji' | 'pripojeno' | 'odpojeno';

interface LiveState { snapshot: Snapshot | null; spojeni: Spojeni }

let state: LiveState = { snapshot: null, spojeni: 'pripojuji' };
const listeners = new Set<() => void>();
let source: EventSource | null = null;

function set(next: Partial<LiveState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function connect() {
  if (source) return;
  source = new EventSource('/api/udalosti');
  source.addEventListener('snapshot', (ev) => {
    try {
      set({ snapshot: JSON.parse((ev as MessageEvent).data) as Snapshot, spojeni: 'pripojeno' });
    } catch {
      /* poškozená zpráva – počkáme na další */
    }
  });
  source.onopen = () => set({ spojeni: 'pripojeno' });
  source.onerror = () => set({ spojeni: source?.readyState === EventSource.CLOSED ? 'odpojeno' : 'pripojuji' });
}

function subscribe(l: () => void) {
  listeners.add(l);
  connect();
  return () => listeners.delete(l);
}

export function useLive(): LiveState {
  return useSyncExternalStore(subscribe, () => state);
}

export function useDevice(id: string | undefined): Device | undefined {
  const { snapshot } = useLive();
  return snapshot?.zarizeni.find((d) => d.id === id);
}
