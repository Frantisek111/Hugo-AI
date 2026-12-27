/** Jedno smazání pro oba druhy připojení. Obrazovky znovu zpřístupníme až po dokončení. */
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { zahajitSmazani } from '../store/store';
import { sLimitem } from '../store/spusteni';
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

async function vycistitTelefon() {
  // Nejdřív zamknout postup a synchronně zrušit obě připojení. Počkat i na poslední nativní operaci.
  const [disk, ...ostatni] = await Promise.allSettled([
    zahajitSmazani(), odpojit(), zapomenout(),
    Promise.resolve().then(() => Notifications.cancelAllScheduledNotificationsAsync()),
    Promise.resolve().then(() => Notifications.dismissAllNotificationsAsync()),
  ]);
  if (stav !== 'mazani' || disk.status !== 'fulfilled' || ostatni.some((r) => r.status !== 'fulfilled' || r.value === false)) return null;
  // Po vypršení limitu bez nového pokynu značka zůstane i pro příští spuštění.
  await disk.value.odstranitZnacku();
  return disk.value.potvrdit;
}

let uklid: ReturnType<typeof vycistitTelefon> | undefined;

export async function smazatTelefon() {
  if (stav === 'mazani') return false;
  zmenit('mazani');
  // Limit ukončí jen čekání. Opakování se přidá k běžícímu mazání, aby pozdější
  // smazání klíčenky nebo oznámení nemohlo zasáhnout novou návštěvu.
  uklid ??= vycistitTelefon().finally(() => { uklid = undefined; });
  const potvrdit = await sLimitem(uklid).catch(() => null);
  const uspech = potvrdit?.() ?? false;
  zmenit(uspech ? null : 'selhalo');
  return uspech;
}
