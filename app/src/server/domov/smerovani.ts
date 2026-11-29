/**
 * HUGO DOMŮ: kdo upozornění vidí. Medvídek zapůjčený domů posílá prosby a upozornění rodiči, ne sestrám;
 * naléhavé jde oběma. Nastaví ho events/start.ts (SluzbaDomova.skrytSestre); bez modulu domov se nic neskrývá.
 */
import type { Upozorneni } from '../../shared/udalosti.js';

let skryt: (u: Pick<Upozorneni, 'zarizeni' | 'uroven'>) => boolean = () => false;
let doma: (zarizeni: string) => boolean = () => false;

export function nastavitSmerovani(f: typeof skryt, jeDoma?: typeof doma): void {
  skryt = f;
  if (jeDoma) doma = jeDoma;
}

/** medvídek je zapůjčený domů (nesmí se vydat dítěti v nemocnici) */
export const jeMedvidekDoma = (zarizeni: string): boolean => doma(zarizeni);

/** true = upozornění nepatří na obrazovku sester (medvídek je doma a není naléhavé) */
export const skrytSestre = (u: Pick<Upozorneni, 'zarizeni' | 'uroven'>): boolean => skryt(u);
