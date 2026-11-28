import type { ReactNode } from 'react';
import { UserPlus } from 'lucide-react';
import { Button, StatusDot, type Column } from '../ui';
import { DiteStitky } from '../vysetreni/DiteStitky';
import { ChybaMedvidka } from './ChybaMedvidka';
import { detiText, porovnatStav, stavVeVete, videnoText, vysetreniText, type PohledZarizeni } from '../lib/zarizeni';

const porovnat = (a: string, b: string) => a.localeCompare(b, 'cs', { numeric: true });

export type KlicSloupce = 'nazev' | 'umisteni' | 'dite' | 'vysetreni' | 'stav' | 'baterie' | 'videno' | 'firmware' | 'akce';

export interface MoznostiSloupcu {
  now: number;
  /** které sloupce zobrazit, v tomto pořadí */
  sloupce: KlicSloupce[];
  /** tlačítko „Vydat dítěti“ v posledním sloupci (jen u volných medvídků) */
  onVydat?: (p: PohledZarizeni) => void;
  /** vlastní obsah sloupce akcí (má přednost před onVydat) */
  akce?: (p: PohledZarizeni) => ReactNode;
  /** na užší obrazovce (pod 1024 px) schová méně důležité sloupce a jejich údaje ukáže pod sousední buňkou */
  skladat?: boolean;
}

const CHYBI = '—';

const vysetreni = (p: PohledZarizeni) => (p.vydan ? vysetreniText(p.device) : CHYBI);
// jen to, co medvídek sám nahlásil; hodnota v zarizeni.yaml může být stará nebo vymyšlená
const firmware = (p: PohledZarizeni) => p.spojeni?.fw || CHYBI;

/** Druhý řádek buňky, který je vidět jen ve složené (tabletové) tabulce. */
const Slozene = ({ children }: { children: ReactNode }) => <span className="block text-text-muted lg:hidden">{children}</span>;

/** Společné sloupce tabulek zařízení (Přehled i Zařízení). Neznámé hodnoty jsou „—“. */
export function sloupceZarizeni({ now, sloupce, onVydat, akce, skladat = false }: MoznostiSloupcu): Column<PohledZarizeni>[] {
  const vedlejsi = skladat ? 'lg' : 'md';
  const vse: Record<KlicSloupce, Column<PohledZarizeni>> = {
    nazev: {
      id: 'nazev',
      header: 'Medvídek',
      sort: (a, b) => porovnat(a.device.nazev, b.device.nazev),
      // data-zarizeni: podle něj zkratka N pozná medvídka v řádku, na kterém je fokus
      cell: (p) => (
        <span data-zarizeni={p.device.id} className="block">
          <span className="block font-medium">{p.device.nazev}</span>
          {skladat && p.device.umisteni ? <Slozene>{p.device.umisteni}</Slozene> : null}
        </span>
      ),
    },
    umisteni: {
      id: 'umisteni',
      header: 'Místnost',
      sort: (a, b) => porovnat(a.device.umisteni, b.device.umisteni),
      hideBelow: vedlejsi,
      cell: (p) => p.device.umisteni || CHYBI,
    },
    dite: {
      id: 'dite',
      header: 'Dítě',
      sort: (a, b) => porovnat(detiText(a.device), detiText(b.device)),
      cell: (p) => (
        <>
          {detiText(p.device)}
          {p.vydan ? <DiteStitky id={p.device.id} /> : null}
          {skladat && p.vydan ? <Slozene>{vysetreni(p)}</Slozene> : null}
        </>
      ),
    },
    vysetreni: {
      id: 'vysetreni',
      header: 'Vyšetření',
      hideBelow: 'lg',
      sort: (a, b) => porovnat(vysetreni(a), vysetreni(b)),
      cell: vysetreni,
    },
    stav: {
      id: 'stav',
      header: 'Stav',
      sort: porovnatStav,
      cell: (p) => (
        <>
          <StatusDot tone={p.tone} text={skladat ? p.stavText : stavVeVete(p, now)} />
          <ChybaMedvidka id={p.device.id} />
          {skladat && p.videnoNaposled && p.stav !== 'online' ? (
            <Slozene>
              viděn <time>{videnoText(p, now)}</time>
            </Slozene>
          ) : null}
        </>
      ),
    },
    baterie: {
      id: 'baterie',
      header: 'Baterie',
      align: 'right',
      // pod 1536 px se nevejde vedle akcí; baterii a firmware vidí sestra i technik v bočním panelu
      hideBelow: '2xl',
      sort: (a, b) => (a.device.baterie ?? -1) - (b.device.baterie ?? -1),
      // firmware zatím baterii nehlásí (null) → „—“
      cell: (p) => (p.device.baterie === null ? <span className="text-text-muted">{CHYBI}</span> : <span className="num">{p.device.baterie} %</span>),
    },
    videno: {
      id: 'videno',
      header: 'Naposledy viděno',
      hideBelow: vedlejsi,
      sort: (a, b) => (a.videnoNaposled ?? '').localeCompare(b.videnoNaposled ?? ''),
      cell: (p) => <time className="num">{videnoText(p, now)}</time>,
    },
    firmware: {
      id: 'firmware',
      header: 'Firmware',
      hideBelow: '2xl',
      sort: (a, b) => porovnat(firmware(a), firmware(b)),
      cell: (p) => (
        <span className="num block max-w-[7.5rem] truncate" title={firmware(p)}>
          {firmware(p)}
        </span>
      ),
    },
    akce: {
      id: 'akce',
      header: akce ? 'Akce' : '',
      align: akce ? 'left' : 'right',
      cell: (p) => {
        if (akce) return akce(p);
        return onVydat && p.stav === 'online' && !p.vydan ? (
          <Button
            variant="secondary"
            icon={<UserPlus className="h-4 w-4" />}
            onClick={(e) => {
              e.stopPropagation();
              onVydat(p);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            Vydat dítěti
          </Button>
        ) : null;
      },
    },
  };
  return sloupce.map((k) => vse[k]);
}
