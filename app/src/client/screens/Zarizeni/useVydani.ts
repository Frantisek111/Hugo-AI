import { useMemo, useState } from 'react';
import type { Device } from '@shared/schema';
import { useLive } from '../../hooks/useLive';
import { duvodNedostupnosti, lzeVydat, type PohledZarizeni } from '../../lib/zarizeni';
import { useShortcuts, useToast } from '../../ui';

/** Panel i vnořená okna jsou portály s rolí dialog. Jen N smí obsloužit samotný panel. */
export function blokujeZkratku(povolitPanel = false): boolean {
  if (document.querySelector('dialog[open], [role="alertdialog"], [role="menu"]')) return true;
  return document.querySelectorAll('[role="dialog"]').length > (povolitPanel ? 1 : 0);
}

/** Přehled i Zařízení musí při stisku N respektovat otevřený panel nebo řádek pod fokusem. */
export function useVydani(pohledy: PohledZarizeni[], otevreny: PohledZarizeni | null) {
  const { spojeni, snapshot } = useLive();
  const pripojeno = spojeni === 'pripojeno' && !!snapshot && !snapshot.zamceno;
  const volni = useMemo(() => pripojeno ? pohledy.filter(lzeVydat) : [], [pohledy, pripojeno]);
  const duvod = !pripojeno ? 'Čekám na spojení s Centrem.' : !volni.length ? 'Teď není žádný medvídek k vydání.' : undefined;
  const toast = useToast();
  // Předvolba patří k okamžiku otevření. Dialog ji ověřuje proti živému seznamu volných.
  const [vyber, setVyber] = useState<{ zarizeni: Device | null } | null>(null);

  function vydat(cil: PohledZarizeni | null) {
    if (cil && !volni.includes(cil)) {
      const text = cil.vydan ? `${cil.device.nazev} je u dítěte. Nejdřív ho vraťte.`
        : !pohledy.includes(cil) ? 'Medvídek je na jiném oddělení.' : duvodNedostupnosti(cil, pripojeno);
      toast.show({ tone: 'info', text });
      return;
    }
    if (duvod) {
      toast.show({ tone: 'info', text: duvod });
      return;
    }
    setVyber({ zarizeni: cil?.device ?? null });
  }

  useShortcuts({
    n: (e) => {
      if (blokujeZkratku(!!otevreny)) return;
      e.preventDefault();
      const radek = document.activeElement?.closest('tr, [data-karta]');
      const id = radek?.querySelector('[data-zarizeni]')?.getAttribute('data-zarizeni');
      vydat(otevreny ?? pohledy.find((p) => p.device.id === id) ?? null);
    },
  });

  const dialog = { open: vyber != null, onClose: () => setVyber(null), zarizeni: vyber?.zarizeni ?? null, volni };
  return { spojeni, pripojeno, volni, duvod, vydat, dialog };
}
