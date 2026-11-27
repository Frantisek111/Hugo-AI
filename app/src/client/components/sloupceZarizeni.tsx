import { UserPlus } from 'lucide-react';
import { Button, StatusDot, type Column } from '../ui';
import { detiText, porovnatStav, stavVeVete, videnoText, vysetreniText, type PohledZarizeni } from '../lib/zarizeni';

const porovnat = (a: string, b: string) => a.localeCompare(b, 'cs');

export type KlicSloupce = 'nazev' | 'umisteni' | 'dite' | 'vysetreni' | 'stav' | 'baterie' | 'videno' | 'firmware' | 'akce';

export interface MoznostiSloupcu {
  now: number;
  /** které sloupce zobrazit, v tomto pořadí */
  sloupce: KlicSloupce[];
  /** tlačítko „Vydat dítěti“ v posledním sloupci (jen u volných medvídků) */
  onVydat?: (p: PohledZarizeni) => void;
}

const CHYBI = '—';

/** Společné sloupce tabulek zařízení (Přehled i Zařízení). Neznámé hodnoty jsou „—“. */
export function sloupceZarizeni({ now, sloupce, onVydat }: MoznostiSloupcu): Column<PohledZarizeni>[] {
  const vse: Record<KlicSloupce, Column<PohledZarizeni>> = {
    nazev: {
      id: 'nazev',
      header: 'Medvídek',
      sort: (a, b) => porovnat(a.device.nazev, b.device.nazev),
      cell: (p) => <span className="font-medium">{p.device.nazev}</span>,
    },
    umisteni: {
      id: 'umisteni',
      header: 'Místnost',
      sort: (a, b) => porovnat(a.device.umisteni, b.device.umisteni),
      hideBelow: 'md',
      cell: (p) => p.device.umisteni || CHYBI,
    },
    dite: {
      id: 'dite',
      header: 'Dítě',
      sort: (a, b) => porovnat(detiText(a.device), detiText(b.device)),
      cell: (p) => detiText(p.device),
    },
    vysetreni: {
      id: 'vysetreni',
      header: 'Vyšetření',
      hideBelow: 'lg',
      sort: (a, b) => porovnat(vysetreniText(a.device), vysetreniText(b.device)),
      cell: (p) => vysetreniText(p.device),
    },
    stav: {
      id: 'stav',
      header: 'Stav',
      sort: porovnatStav,
      cell: (p) => <StatusDot tone={p.tone} text={stavVeVete(p, now)} />,
    },
    baterie: {
      id: 'baterie',
      header: 'Baterie',
      align: 'right',
      hideBelow: 'xl',
      // firmware zatím baterii nehlásí, proto vždy „—“
      cell: () => <span className="text-text-muted">{CHYBI}</span>,
    },
    videno: {
      id: 'videno',
      header: 'Naposledy viděn',
      hideBelow: 'md',
      sort: (a, b) => (a.videnoNaposled ?? '').localeCompare(b.videnoNaposled ?? ''),
      cell: (p) => <time>{videnoText(p, now)}</time>,
    },
    firmware: {
      id: 'firmware',
      header: 'Firmware',
      hideBelow: 'xl',
      cell: (p) => <span className="num">{p.spojeni?.fw ?? (p.device.firmware_verze || CHYBI)}</span>,
    },
    akce: {
      id: 'akce',
      header: '',
      align: 'right',
      cell: (p) =>
        onVydat && p.stav === 'online' && !p.vydan ? (
          <Button
            variant="secondary"
            icon={<UserPlus className="h-4 w-4" />}
            onClick={(e) => {
              e.stopPropagation();
              onVydat(p);
            }}
          >
            Vydat dítěti
          </Button>
        ) : null,
    },
  };
  return sloupce.map((k) => vse[k]);
}
