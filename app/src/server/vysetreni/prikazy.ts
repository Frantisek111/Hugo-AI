import { z } from 'zod';
import { produkce } from '../podminky.js';
import { StorageError, validBody } from '../storage/index.js';

// Starší místní nástroje ve vývoji mohou vazbu vynechat. V provozu i „bez návštěvy“ vyžaduje výslovné null.
export const vazba = { navsteva: z.string().uuid().nullable().optional() };
const PouzeNavsteva = z.object(vazba).strict();

export function pouzeNavsteva(telo: unknown) {
  return validBody(PouzeNavsteva, telo === undefined ? {} : telo).navsteva;
}

/** Porovnat až při zápisu, vždy s návštěvou ze stejného okamžiku jako pokyn personálu. */
export function overitNavstevu(aktualni: string | undefined, puvodni: string | null | undefined) {
  if ((puvodni !== undefined || produkce()) && (aktualni ?? null) !== puvodni) {
    throw new StorageError(409, 'Návštěva se mezitím změnila. Zkontrolujte, kdo má medvídka nyní.');
  }
}
