/** HUGO DOMŮ: místní API pro sestru (účty rodičů, aktivace, zápůjčky). Kontrakt shared/domov.ts. */
import { useCallback, useEffect, useState } from 'react';
import type { AktivaceRodice, NovyUcetRodice, UcetRodiceSestra, Zapujcka } from '@shared/domov';
import { ApiChyba } from '../api';

async function volat<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method, credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiChyba(0, { chyba: 'Server neodpovídá.' });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiChyba(res.status, data ?? { chyba: `Chyba serveru (${res.status}).` });
  return data as T;
}

const e = encodeURIComponent;
/** ostatní obrazovky se dozví o změně (karta medvídka, panel) */
const UDALOST = 'hugo-domov';
const zmeneno = <T,>(x: T) => { window.dispatchEvent(new Event(UDALOST)); return x; };

export const domovApi = {
  ucty: () => volat<UcetRodiceSestra[]>('GET', '/api/domov/ucty'),
  vytvorit: (n: NovyUcetRodice) => volat<UcetRodiceSestra>('POST', '/api/domov/ucty', n).then(zmeneno),
  aktivace: (id: string) => volat<AktivaceRodice>('POST', `/api/domov/ucty/${e(id)}/aktivace`).then(zmeneno),
  odhlasit: (id: string) => volat<{ ok: true }>('POST', `/api/domov/ucty/${e(id)}/odhlasit`).then(zmeneno),
  smazat: (id: string) => volat<{ ok: true }>('DELETE', `/api/domov/ucty/${e(id)}`).then(zmeneno),
  zapujcky: () => volat<Record<string, Zapujcka>>('GET', '/api/domov/zapujcky'),
  pujcit: (zarizeni: string, ucet: string, doKdy: string) => volat<Zapujcka>('POST', `/api/zarizeni/${e(zarizeni)}/domov`, { ucet, do: doKdy }).then(zmeneno),
  ukoncit: (zarizeni: string) => volat<{ ok: true }>('POST', `/api/zarizeni/${e(zarizeni)}/domov/konec`).then(zmeneno),
};

/** zápůjčky všech medvídků; obnoví se po změně v této záložce a každých 30 s */
export function useZapujcky(): { zapujcky: Record<string, Zapujcka>; obnovit: () => void } {
  const [zapujcky, setZapujcky] = useState<Record<string, Zapujcka>>({});
  const obnovit = useCallback(() => { domovApi.zapujcky().then(setZapujcky).catch(() => { /* bez zápůjček */ }); }, []);
  useEffect(() => {
    obnovit();
    window.addEventListener(UDALOST, obnovit);
    const t = window.setInterval(obnovit, 30_000);
    return () => { window.removeEventListener(UDALOST, obnovit); window.clearInterval(t); };
  }, [obnovit]);
  return { zapujcky, obnovit };
}

export function useUcty(): { ucty: UcetRodiceSestra[] | null; chyba: string; obnovit: () => void } {
  const [ucty, setUcty] = useState<UcetRodiceSestra[] | null>(null);
  const [chyba, setChyba] = useState('');
  const obnovit = useCallback(() => {
    domovApi.ucty().then((u) => { setUcty(u); setChyba(''); }).catch((er) => setChyba(er instanceof ApiChyba ? er.message : 'Účty se nepodařilo načíst.'));
  }, []);
  useEffect(() => {
    obnovit();
    window.addEventListener(UDALOST, obnovit);
    return () => window.removeEventListener(UDALOST, obnovit);
  }, [obnovit]);
  return { ucty, chyba, obnovit };
}

const formatDen = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' });
/** „12. 12.“ */
export const denMesic = (iso: string) => formatDen.format(new Date(iso));
