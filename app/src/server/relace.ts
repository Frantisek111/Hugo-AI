/**
 * Relace personálu: POST /api/relace { jmeno, pin } -> token do hlavičky X-Hugo-Relace.
 * PIN je v .env (STAFF_PIN); bez něj stačí jméno. Relace platí 8 h, jen v paměti, a skončí i změnou PINu.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Relace } from '../shared/udalosti.js';
import { stejneTajemstvi } from './events/soubory.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** vyplní requireRelace */
    relace?: { jmeno: string };
  }
}

const PLATNOST_MS = 8 * 3_600_000;
/** ochrana krátkého PINu před hádáním */
const MAX_NEUSPECHU = 5;
const OKNO_NEUSPECHU_MS = 60_000;

/** jméno jde do historie a na obrazovku: jeden řádek bez řídicích znaků */
export const Jmeno = z.string()
  .transform((s) => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim())
  .pipe(z.string().min(1, 'Zadejte své jméno.').max(60, 'Jméno může mít nejvýše 60 znaků.'));

const Prihlaseni = z.object({ jmeno: Jmeno, pin: z.string().max(100).default('') });

const otisk = (s: string) => createHash('sha256').update(s).digest('hex');

export class SluzbaRelace {
  private relace = new Map<string, { jmeno: string; platiDo: number; pin: string }>();
  private neuspechy: number[] = [];

  constructor(private readonly getPin: () => string, private readonly now: () => number) {}

  private pin(): string {
    return this.getPin().trim();
  }

  pinNastaven(): boolean {
    return this.pin() !== '';
  }

  prihlasit(jmeno: string, zadany: string): Relace | { kod: 401 | 429; chyba: string } {
    const ted = this.now();
    const pin = this.pin();
    if (pin) {
      this.neuspechy = this.neuspechy.filter((t) => ted - t < OKNO_NEUSPECHU_MS);
      if (this.neuspechy.length >= MAX_NEUSPECHU) return { kod: 429, chyba: 'Příliš mnoho pokusů o PIN. Zkuste to za minutu.' };
      if (!stejneTajemstvi(zadany.trim(), pin)) {
        this.neuspechy.push(ted);
        return { kod: 401, chyba: 'Nesprávný PIN.' };
      }
    }
    for (const [token, r] of this.relace) if (r.platiDo <= ted) this.relace.delete(token);
    const token = randomBytes(32).toString('base64url');
    const platiDo = ted + PLATNOST_MS;
    this.relace.set(token, { jmeno, platiDo, pin: otisk(pin) });
    return { token, jmeno, plati_do: new Date(platiDo).toISOString() };
  }

  over(token: unknown): { jmeno: string } | undefined {
    const r = typeof token === 'string' ? this.relace.get(token) : undefined;
    if (!r || r.platiDo <= this.now() || r.pin !== otisk(this.pin())) return undefined;
    return { jmeno: r.jmeno };
  }
}

let aktivni: SluzbaRelace | undefined;
export function pouzitRelaci(sluzba: SluzbaRelace): void {
  aktivni = sluzba;
}

const odmitnout = (reply: FastifyReply) => reply.code(401).send({ chyba: 'Zadejte PIN personálu.' });

/** preHandler pro chráněné cesty; jméno přihlášeného je pak v request.relace */
export async function requireRelace(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const relace = aktivni?.over(request.headers['x-hugo-relace']);
  if (!relace) return odmitnout(reply);
  request.relace = relace;
  return undefined;
}

export const relaceRoutes = (sluzba: SluzbaRelace): FastifyPluginAsync => async (app) => {
  app.post('/api/relace', async (request, reply) => {
    const telo = Prihlaseni.safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: telo.error.issues[0]?.path[0] === 'jmeno' ? 'Zadejte své jméno (nejvýše 60 znaků).' : 'Neplatné přihlášení.' });
    const vysledek = sluzba.prihlasit(telo.data.jmeno, telo.data.pin);
    reply.header('Cache-Control', 'no-store');
    return 'kod' in vysledek ? reply.code(vysledek.kod).send({ chyba: vysledek.chyba }) : vysledek;
  });
};
