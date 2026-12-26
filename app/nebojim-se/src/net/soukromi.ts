/** Jedno smazání pro oba druhy připojení. Obrazovky znovu zpřístupníme až po dokončení. */
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { smazatVse } from '../store/store';
import { zapomenout } from './domov';
import { odpojit } from './zive';

let stav: 'mazani' | 'selhalo' | null = null;
const posluchaci = new Set<() => void>();
function zmenit(novy: typeof stav) {
  stav = novy;
  posluchaci.forEach((p) => p());
}

export function useMazani() {
  return useSyncExternalStore(
    (p) => { posluchaci.add(p); return () => { posluchaci.delete(p); }; },
    () => stav,
  );
}

export async function smazatTelefon() {
  if (stav === 'mazani') return false;
  zmenit('mazani');
  // Obě odpojení ruší běžící požadavky, odběry a opakování synchronně před prvním await.
  const vysledky = await Promise.allSettled([
    odpojit(), zapomenout(), smazatVse(),
    Notifications.cancelAllScheduledNotificationsAsync(), Notifications.dismissAllNotificationsAsync(),
  ]);
  const uspech = vysledky.every((r) => r.status === 'fulfilled' && r.value !== false);
  zmenit(uspech ? null : 'selhalo');
  return uspech;
}
