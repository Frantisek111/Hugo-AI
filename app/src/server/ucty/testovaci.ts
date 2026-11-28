/** Pomůcka pro testy: služba účtů v dočasné složce (rychlý bcrypt) a přihlášené hlavičky. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type { RoleUctu, ZaznamCinnosti } from '../../shared/ucty.js';
import { COOKIE, pouzitUcty } from './pristup.js';
import { SluzbaUctu } from './sluzba.js';
import type { Uzivatel } from './uloziste.js';

export const HESLO = 'tajne-heslo-123';
const HASH = bcrypt.hashSync(HESLO, 4);

export function testovaciUcty(volby: { now?: () => number } = {}) {
  const soubor = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-ucty-')), 'uzivatele.json');
  const zaznamy: Omit<ZaznamCinnosti, 'cas'>[] = [];
  const sluzba = new SluzbaUctu({ soubor, now: volby.now, cost: 4, zapsat: (z) => { zaznamy.push(z); } });
  pouzitUcty(sluzba);
  let n = 0;

  /** účet s heslem HESLO, bez povinné změny */
  function uzivatel(role: RoleUctu = 'spravce', oddeleni: string[] = [], navic: Partial<Uzivatel> = {}): Uzivatel {
    n++;
    const u: Uzivatel = {
      id: `uz-test-${n}`, jmeno: role === 'spravce' ? `Správce ${n}` : `Sestra ${n}`, osobni_cislo: `t${n}`,
      role, oddeleni, aktivni: true, musi_zmenit_heslo: false, vytvoreno: '2026-11-01T00:00:00.000Z',
      posledni_prihlaseni: null, heslo_hash: HASH, pin_hash: null, ...navic,
    };
    sluzba.uloziste.pridat(u);
    return u;
  }

  /** nová relace daného účtu jako hlavička cookie */
  const relaceZa = (u: Uzivatel) => ({ cookie: `${COOKIE}=${sluzba.relace.vytvorit(u.id).token}` });
  const hlavicky = (role: RoleUctu = 'spravce', oddeleni: string[] = [], navic: Partial<Uzivatel> = {}) =>
    relaceZa(uzivatel(role, oddeleni, navic));

  return { sluzba, soubor, zaznamy, uzivatel, relaceZa, hlavicky };
}

export type TestovaciUcty = ReturnType<typeof testovaciUcty>;
