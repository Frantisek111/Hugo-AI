/** Hesla a PINy: jen bcrypt hash. Nikdy je nelogovat. */
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { DLOUHE_HESLO } from '../../shared/ucty.js';
import { ChybaUctu } from './uloziste.js';

export const COST = 12;

/** bez zaměnitelných znaků 0/O a 1/l/I */
export const ZNAKY_HESLA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export const docasneHeslo = () => Array.from({ length: 12 }, () => ZNAKY_HESLA[randomInt(ZNAKY_HESLA.length)]).join('');

/** bcrypt bere jen prvních 72 bajtů; delší heslo by se potichu uřízlo, proto ho nepřijmeme */
export function overitDelkuHesla(heslo: string, pole: string): void {
  if (!bcrypt.truncates(heslo)) return;
  throw new ChybaUctu(400, DLOUHE_HESLO, { [pole]: DLOUHE_HESLO });
}

export const hashovat = (tajemstvi: string, cost: number) => bcrypt.hash(tajemstvi, cost);

export async function sedi(zadane: string, hash: string): Promise<boolean> {
  const shoda = await bcrypt.compare(zadane, hash);
  return shoda && !bcrypt.truncates(zadane);
}
