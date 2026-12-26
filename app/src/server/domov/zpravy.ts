/** Z domova nepřebíráme žádný volný text. Do schránky patří typ události a případná měření. */
import { randomUUID } from 'node:crypto';
import type { PolozkaDomov } from '../../shared/domov.js';
import type { BearZprava } from '../../shared/protokol.js';
import type { DataDomova } from './ucty.js';

type Obsah = Omit<PolozkaDomov, 'id' | 'cas' | 'precteno'>;

export function vlozit(data: DataDomova, ucet: string, cas: string, obsah: Obsah): PolozkaDomov {
  const polozka = { id: randomUUID(), cas, precteno: false, ...obsah };
  data.schranky[ucet] = [polozka, ...(data.schranky[ucet] ?? [])].slice(0, 100);
  return polozka;
}

function porovnani(pred: number | null, po: number | null) {
  return [pred == null ? '' : 'Před ' + pred + ' z 5.', po == null ? '' : 'Teď ' + po + ' z 5.'].filter(Boolean).join(' ');
}

export function proRodice(z: BearZprava, pred: number | null): Obsah | null {
  switch (z.typ) {
    case 'upozorneni':
      if (z.uroven === 'nalehave') {
        return { typ: 'upozorneni', nadpis: 'Hugo volá o pomoc', text: 'Podívejte se hned, co dítě potřebuje.', nalehave: true };
      }
      return z.prosba
        ? { typ: 'prosba', nadpis: 'Dítě o něco prosí', text: 'Zeptejte se dítěte, co potřebuje.', nalehave: false }
        : { typ: 'upozorneni', nadpis: 'Hugo se ozývá', text: 'Zeptejte se dítěte, jak se cítí.', nalehave: false };
    case 'strach':
      return z.kdy === 'po' ? {
        typ: 'strach', nadpis: 'Strach na prstech', text: porovnani(pred, z.hodnota),
        nalehave: false, strach: { pred, po: z.hodnota },
      } : null;
    case 'souhrn': {
      const strach = { pred: z.strach_pred ?? null, po: z.strach_po ?? null };
      const text = porovnani(strach.pred, strach.po);
      return {
        typ: 'souhrn', nadpis: 'Rozhovor s Hugem', nalehave: false,
        text: text || 'Hugo dokončil rozhovor.', ...(text ? { strach } : {}),
      };
    }
    default: return null;
  }
}
