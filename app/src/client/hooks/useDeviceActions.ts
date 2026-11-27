import { useCallback } from 'react';
import type { Device } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { useToast } from '../ui';

/** Rychlé akce nad zařízením s českými oznámeními. Používá přehled i detail. */
export function useDeviceActions() {
  const toast = useToast();

  const chyba = useCallback(
    (e: unknown) => toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Něco se nepovedlo. Zkuste to prosím znovu.' }),
    [toast],
  );

  const noveDite = useCallback(
    async (d: Device) => {
      try {
        await api.noveDite(d.id);
        toast.show({ tone: 'ok', text: `${d.nazev}: údaje o dítěti i vzpomínky jsou smazané.` });
        return true;
      } catch (e) {
        chyba(e);
        return false;
      }
    },
    [toast, chyba],
  );

  /** posune hlasitost o delta procent (po 5) a nepřekročí 0–100 */
  const hlasitost = useCallback(
    async (d: Device, delta: number) => {
      const next = Math.max(0, Math.min(100, d.DEFAULT_VOLUME + delta));
      if (next === d.DEFAULT_VOLUME) return;
      try {
        await api.ulozit(d.id, { DEFAULT_VOLUME: next });
      } catch (e) {
        chyba(e);
      }
    },
    [chyba],
  );

  const smazat = useCallback(
    async (d: Device) => {
      try {
        await api.smazat(d.id);
        toast.show({ tone: 'ok', text: `Medvídek „${d.nazev}“ byl smazán.` });
        return true;
      } catch (e) {
        chyba(e);
        return false;
      }
    },
    [toast, chyba],
  );

  return { noveDite, hlasitost, smazat, chyba };
}
