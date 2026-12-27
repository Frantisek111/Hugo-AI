import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Database, GraduationCap, RefreshCw, Send } from 'lucide-react';
import { MIN_ROZHOVORU, type Lekce, type StavUceni, type VerzeLekci } from '@shared/uceni';
import { ApiChyba } from '../../api';
import { useRole } from '../../hooks/useRole';
import { apiUceni } from '../../lib/apiUceni';
import { datumCas, sklonuj } from '../../lib/format';
import { Badge, Banner, Button, Card, EmptyState, Skeleton, SkeletonRows, Switch, cn } from '../../ui';
import { PotvrditRady } from './PotvrditRady';
import {
  akceNavrhu, DRUH_POPIS, lzePotvrdit, nazevPrepinace, popisEfektu, popisLekce, pripravitKontrolu,
  seskupitLekce, souhrnHodnoceni, vRozhovorech, zkontrolovatNavrh, type KontrolaRad,
} from './uceniModel';

function zpravaChyby(e: unknown, jinak: string): string {
  if (e instanceof ApiChyba && e.status === 403) return 'K této akci nemáte oprávnění. Obraťte se na správce.';
  if (e instanceof ApiChyba && e.status === 409) return 'Návrh se mezitím změnil. Obnovte ho a znovu zkontrolujte výběr.';
  return jinak;
}

const privolani = () => document.querySelector('[role="alertdialog"]');

/* ------------------------------------------------------------------ jedna lekce */

interface LekceRadekProps {
  id: string;
  lekce: Lekce;
  smiUpravit: boolean;
  onZmena: (id: string, zapnuto: boolean) => void;
  children: ReactNode;
}

function LekceRadek({ id, lekce, smiUpravit, onZmena, children }: LekceRadekProps) {
  const druh = DRUH_POPIS[lekce.druh];
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0 flex-1">
          <p className={cn(!lekce.zapnuto && 'text-text-muted')}>{popisLekce(lekce.text)}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-text-muted">
            <Badge tone={druh.tone}>{druh.text}</Badge>
            <span className="num">{vRozhovorech(lekce.pocet_rozhovoru)}</span>
            <span className="num">{popisEfektu(lekce.efekt)}</span>
          </div>
        </div>
        <Switch
          id={id}
          checked={lekce.zapnuto}
          ariaLabel={nazevPrepinace(lekce)}
          onChange={(v) => onZmena(lekce.id, v)}
          disabled={!smiUpravit}
          className="shrink-0"
        />
      </div>
      {children}
    </li>
  );
}

/* ------------------------------------------------------------------ schválená verze a historie */

function VerzeSekce({ stav }: { stav: StavUceni }) {
  const id = useId();
  const [vybrana, setVybrana] = useState<number | null>(null);
  const [detail, setDetail] = useState<VerzeLekci | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const cteni = useRef<AbortController | null>(null);
  const { schvaleno, historie } = stav;
  const odebrat = !schvaleno && (historie[0]?.odvolano || stav.vynechano);

  useLayoutEffect(() => {
    setVybrana(null);
    setChyba(null);
    setDetail(null);
    return () => cteni.current?.abort();
  }, [stav]);

  async function nacist(cislo: number) {
    cteni.current?.abort();
    const pozadavek = new AbortController();
    cteni.current = pozadavek;
    setDetail(null);
    setChyba(null);
    try {
      const v = await apiUceni.verze(stav, cislo, pozadavek.signal);
      if (!pozadavek.signal.aborted) setDetail(v);
    } catch (e) {
      if (!pozadavek.signal.aborted) setChyba(zpravaChyby(e, 'Verzi se nepodařilo načíst.'));
    }
  }

  function prepnout(cislo: number) {
    if (vybrana === cislo) {
      cteni.current?.abort();
      setVybrana(null);
      return;
    }
    setVybrana(cislo);
    void nacist(cislo);
  }

  return (
    <Card as="section" padding="lg" aria-labelledby={`${id}-nadpis`} className="flex flex-col gap-4">
      <div>
        <h2 id={`${id}-nadpis`} className="text-lg">Schválená verze</h2>
        {schvaleno ? (
          <p className="mt-1 max-w-2xl text-text-muted">Po schválení a při každém připojení Centrum žádá medvídky v nemocnici o použití těchto rad. Přijetí nepotvrzují.</p>
        ) : null}
      </div>
      {schvaleno ? (
        <>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm sm:flex sm:flex-wrap sm:gap-x-6">
            <div className="contents sm:flex sm:gap-2"><dt className="text-text-muted">Verze</dt><dd className="num font-medium">{schvaleno.cislo}</dd></div>
            <div className="contents sm:flex sm:gap-2"><dt className="text-text-muted">Schváleno</dt><dd><time dateTime={schvaleno.cas}>{datumCas(schvaleno.cas)}</time></dd></div>
            <div className="contents sm:flex sm:gap-2"><dt className="text-text-muted">Kdo schválil</dt><dd className="break-words">{schvaleno.kdo || '—'}</dd></div>
          </dl>
          <pre className="min-w-0 whitespace-pre-wrap rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed [overflow-wrap:anywhere]">{schvaleno.text}</pre>
        </>
      ) : odebrat ? (
        <p className="max-w-2xl text-text-muted">Žádné rady teď neplatí. Při každém připojení Centrum žádá medvídky v nemocnici o odstranění dřívějších rad. Přijetí požadavku nepotvrzují.</p>
      ) : (
        <p className="text-text-muted">Centrum začne posílat rady po schválení první verze.</p>
      )}

      {historie.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="text-base">Historie verzí</h3>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {historie.map((v) => {
              if (v.odvolano) return (
                <li key={v.cislo} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
                  <span className="num font-medium">Verze {v.cislo}</span>
                  <time className="num text-sm text-text-muted" dateTime={v.cas}>{datumCas(v.cas)}</time>
                  <span className="min-w-0 break-words text-sm text-text-muted">{v.kdo || '—'}</span>
                  <Badge tone="info">Odvolání všech rad</Badge>
                </li>
              );
              const otevrena = vybrana === v.cislo;
              const detailId = `${id}-verze-${v.cislo}`;
              return (
                <li key={v.cislo}>
                  <button
                    id={`${detailId}-prepinac`}
                    type="button"
                    aria-expanded={otevrena}
                    aria-controls={otevrena ? detailId : undefined}
                    onClick={() => prepnout(v.cislo)}
                    className={cn(
                      'flex min-h-10 w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-left transition-colors duration-150 hover:bg-surface-2 coarse:min-h-12',
                      otevrena && 'bg-surface-2',
                    )}
                  >
                    <span className="num font-medium">Verze {v.cislo}</span>
                    <time className="num text-sm text-text-muted" dateTime={v.cas}>{datumCas(v.cas)}</time>
                    <span className="min-w-0 break-words text-sm text-text-muted">{v.kdo || '—'}</span>
                    {schvaleno?.cislo === v.cislo ? <Badge tone="ok">Platí</Badge> : null}
                    <span className="ml-auto text-sm text-accent-ink">{otevrena ? 'Skrýt text' : 'Zobrazit text'}</span>
                  </button>
                  {otevrena ? (
                    <div id={detailId} role="region" aria-label={`Text verze ${v.cislo}`} className="flex flex-col gap-3 border-t border-border px-3 py-3">
                      {chyba ? (
                        <Banner tone="danger" action={
                          <Button onClick={() => {
                            document.getElementById(`${detailId}-prepinac`)?.focus();
                            void nacist(v.cislo);
                          }}>Zkusit znovu</Button>
                        }>{chyba}</Banner>
                      ) : !detail ? (
                        <div role="status" aria-label="Načítám text verze" className="flex flex-col gap-2">
                          <Skeleton className="w-3/4" />
                          <Skeleton className="w-2/3" />
                          <Skeleton className="w-1/2" />
                        </div>
                      ) : (
                        <pre className="min-w-0 whitespace-pre-wrap rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed [overflow-wrap:anywhere]">{detail.text}</pre>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ obrazovka */

type Misto = 'uvod' | 'navrh' | `lekce-${string}`;
type Hlaseni = { misto: Misto; typ: 'cekam' | 'chyba' | 'hotovo'; text: string };
type Operace = (signal: AbortSignal) => Promise<{ data: StavUceni; text?: string }>;

/** Nastavení → Co se Hugo naučil. Návrh i schválenou verzi vždy přebíráme z ověřené odpovědi. */
export default function UceniScreen() {
  const { spravce } = useRole();
  const id = useId();
  const [stav, setStav] = useState<StavUceni | null>(null);
  const [hlaseni, setHlaseni] = useState<Hlaseni | null>(null);
  const [potvrzeni, setPotvrzeni] = useState<KontrolaRad | null>(null);
  const pozadavek = useRef<AbortController | null>(null);

  // Zámek platí už před dalším vykreslením. Při odchodu přerušíme čtení a zahodíme výsledek zápisu.
  const provest = useCallback(async (misto: Misto, cekam: string, chyba: string, operace: Operace) => {
    if (pozadavek.current) return;
    const p = new AbortController();
    pozadavek.current = p;
    setHlaseni({ misto, typ: 'cekam', text: cekam });
    try {
      const vysledek = await operace(p.signal);
      if (p.signal.aborted) return;
      setStav(vysledek.data);
      setHlaseni(vysledek.text ? { misto, typ: 'hotovo', text: vysledek.text } : null);
    } catch (e) {
      if (!p.signal.aborted) setHlaseni({ misto, typ: 'chyba', text: zpravaChyby(e, chyba) });
    } finally {
      if (pozadavek.current === p) pozadavek.current = null;
    }
  }, []);

  const nacist = useCallback((misto: Misto, prvni = false) => provest(
    misto, 'Načítám návrh…', 'Návrh se nepodařilo načíst. Zkuste ho obnovit znovu.',
    async (signal) => {
      // StrictMode může ihned uzavřít první pohled ještě před odesláním.
      await Promise.resolve();
      if (signal.aborted) throw signal.reason;
      const data = await apiUceni.stav(signal);
      return prvni ? { data } : { data, text: 'Návrh je obnovený.' };
    },
  ), [provest]);

  useLayoutEffect(() => {
    void nacist('uvod', true);
    return () => {
      pozadavek.current?.abort();
      pozadavek.current = null;
    };
  }, [nacist]);

  const pracuji = hlaseni?.typ === 'cekam';
  const chyba = hlaseni?.typ === 'chyba';
  const smiUpravit = spravce && !pracuji && !chyba;
  const prazdno = !stav || (!stav.hodnoceni.celkem && !stav.schvaleno && !stav.lekce.length);
  // Po obnovení může zmizet původní lekce nebo i celý návrh.
  const mistoHlaseni = hlaseni && !prazdno && (hlaseni.misto === 'navrh'
    || stav?.lekce.some((l) => `lekce-${l.id}` === hlaseni.misto)) ? hlaseni.misto : 'uvod';

  useLayoutEffect(() => {
    if (!hlaseni || document.hidden || privolani()) return;
    const stavovyText = document.getElementById(`${id}-vysledek`);
    const aktivni = document.activeElement;
    if (aktivni !== document.body && aktivni !== stavovyText && !aktivni?.matches(':disabled')) return;
    const prepinac = hlaseni.typ === 'hotovo' && mistoHlaseni.startsWith('lekce-')
      ? document.getElementById(`${id}-${mistoHlaseni}`) : null;
    const cil = chyba ? document.getElementById(`${id}-obnovit`) : prepinac ?? stavovyText;
    if (cil && !cil.closest('[inert]')) cil.focus();
  }, [id, hlaseni, chyba, mistoHlaseni]);

  if (!stav && hlaseni?.typ === 'chyba') {
    return (
      <Banner tone="danger" title="Lekce se nenačetly" action={
        <Button id={`${id}-obnovit`} onClick={() => void nacist('uvod')}>Zkusit znovu</Button>
      }>
        {hlaseni.text}
      </Banner>
    );
  }

  if (!stav) {
    return (
      <div role="status" aria-label="Načítám lekce" className="flex flex-col gap-6">
        <Card padding="lg" className="flex flex-col gap-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="w-96 max-w-full" />
        </Card>
        <SkeletonRows rows={5} columns={3} />
      </div>
    );
  }

  const skupiny = seskupitLekce(stav.lekce);
  const kontrola = zkontrolovatNavrh(stav.navrh);
  const moznost = akceNavrhu(stav);
  const odvolat = moznost === 'odvolat';
  const schvaleny = stav.navrh === stav.schvaleno?.text;
  const keKontrole = pripravitKontrolu(stav);

  function odezva(misto: Misto) {
    if (!hlaseni || mistoHlaseni !== misto) return null;
    return hlaseni.typ === 'chyba' ? (
      <Banner tone="danger" action={
        <Button id={`${id}-obnovit`} aria-describedby={`${id}-chyba`} onClick={() => void nacist(misto)}>
          Obnovit návrh
        </Button>
      }>
        <span id={`${id}-chyba`}>{hlaseni.text}</span>
      </Banner>
    ) : (
      <p
        id={`${id}-vysledek`}
        tabIndex={-1}
        role="status"
        aria-live="polite"
        className={cn('rounded font-medium', pracuji ? 'text-text-muted' : 'text-ok-ink')}
      >
        {hlaseni.text}
      </p>
    );
  }

  const zmenitLekci = (lekce: string, zapnuto: boolean) => {
    if (!smiUpravit || potvrzeni || privolani()) return;
    void provest(`lekce-${lekce}`, 'Ukládám výběr…', 'Uložení výběru se nepodařilo ověřit. Obnovte návrh a zkontrolujte přepínače.',
      async () => ({
        data: await apiUceni.upravitLekci(stav, lekce, zapnuto),
        text: 'Výběr je uložený. Přepínače mění jen návrh.',
      }));
  };

  const schvalit = (overena: KontrolaRad) => {
    if (potvrzeni !== overena || !smiUpravit || pozadavek.current || privolani()) return;
    setPotvrzeni(null);
    if (!lzePotvrdit(overena, stav, spravce)) {
      setHlaseni({ misto: 'navrh', typ: 'chyba', text: 'Návrh se změnil. Obnovte ho a znovu zkontrolujte výběr.' });
      return;
    }
    const odvolani = overena.druh === 'odvolat';
    void provest('navrh', odvolani ? 'Odvolávám rady…' : 'Schvaluji rady…',
      'Změnu se nepodařilo ověřit. Obnovte návrh a zkontrolujte schválenou verzi.',
      async () => {
        const data = await apiUceni.schvalit(overena.stav);
        if (odvolani && data.schvaleno === null) return { data, text: 'Rady jsou v Centru odvolané.' };
        if (!odvolani && data.schvaleno) return { data, text: `Verze ${data.schvaleno.cislo} je schválená.` };
        throw new Error('Odpověď neodpovídá potvrzené změně.');
      });
  };

  const naplnitDemo = () => {
    if (!smiUpravit || potvrzeni || !prazdno || stav.demo !== true || privolani()) return;
    void provest('uvod', 'Přidávám ukázková hodnocení…', 'Přidání ukázkových hodnocení se nepodařilo ověřit. Obnovte návrh.',
      async (signal) => {
        const { pridano } = await apiUceni.demo();
        if (signal.aborted) throw signal.reason;
        const data = await apiUceni.stav(signal);
        return {
          data,
          text: pridano
            ? `Přidáno ${pridano} ${sklonuj(pridano, 'ukázkové hodnocení', 'ukázková hodnocení', 'ukázkových hodnocení')}.`
            : 'Ukázková hodnocení už byla přidána.',
        };
      });
  };

  return (
    <div className="flex min-w-0 flex-col gap-6 [overflow-wrap:anywhere]">
      <Card as="section" padding="lg" aria-labelledby={`${id}-nadpis`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={`${id}-nadpis`} className="text-lg">Co se Hugo naučil</h2>
            {stav.demo ? <Badge tone="info">Zkušební režim</Badge> : null}
            <p className="mt-1 max-w-3xl text-text-muted">
              {souhrnHodnoceni(stav.hodnoceni)}
              {stav.hodnoceni.posledni ? (
                <>
                  {' '}Poslední vyhodnocení <time className="num" dateTime={stav.hodnoceni.posledni}>{datumCas(stav.hodnoceni.posledni)}</time>.
                </>
              ) : null}
            </p>
          </div>
          <Button
            icon={<RefreshCw className="h-4 w-4" />}
            disabled={pracuji || chyba || !!potvrzeni}
            onClick={() => void nacist('uvod')}
          >Obnovit</Button>
        </div>
        {odezva('uvod')}
        {stav.vynechano ? (
          <Banner tone="info">Centrum vynechalo starší záznamy, u kterých nelze ověřit původ textu.</Banner>
        ) : null}
        {!spravce ? (
          <Banner tone="info">Lekce vybírá a schvaluje správce. Tady si je můžete přečíst.</Banner>
        ) : null}
      </Card>

      {prazdno ? (
        <EmptyState
          icon={<GraduationCap className="h-5 w-5" />}
          title="Hugo se zatím nic nenaučil"
          text="Lekce vznikají z opakovaných zkušeností v hodnocení rozhovorů. Po dalších návštěvách zvolte „Obnovit“."
          action={
            spravce && stav.demo === true ? (
              <Button variant="primary" icon={<Database className="h-4 w-4" />} disabled={!smiUpravit} onClick={naplnitDemo}>
                Přidat ukázková hodnocení
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <Card as="section" padding="lg" aria-labelledby={`${id}-lekce`} className="flex flex-col gap-5">
            <div>
              <h2 id={`${id}-lekce`} className="text-lg">Lekce z rozhovorů</h2>
              <p className="mt-1 max-w-3xl text-text-muted">
                Lekce vznikne, když se stejná zkušenost objeví aspoň ve {MIN_ROZHOVORU} rozhovorech. Přepínače mění jen návrh.
              </p>
              <p className="mt-2 max-w-3xl text-text-muted">
                Uvádíme průměrný rozdíl skóre strachu na stupnici 0 až 5. Od skóre před vyšetřením odečítáme skóre po něm.
                Záporná hodnota znamená vyšší skóre po vyšetření. Údaje z rozhovorů neprokazují účinek postupu.
              </p>
            </div>
            {skupiny.length === 0 ? (
              <p className="text-text-muted">Zatím žádná lekce. Žádná zkušenost se ještě neopakovala ve {MIN_ROZHOVORU} rozhovorech.</p>
            ) : (
              skupiny.map((s) => (
                <div key={s.id} className="flex flex-col gap-2">
                  <h3 id={`${id}-sk-${s.id}`} className="text-base">
                    {s.nazev}{' '}
                    <span className="num text-sm font-normal text-text-muted">
                      {s.lekce.length} {sklonuj(s.lekce.length, 'lekce', 'lekce', 'lekcí')}
                    </span>
                  </h3>
                  <ul aria-labelledby={`${id}-sk-${s.id}`} className="flex flex-col divide-y divide-border rounded-lg border border-border px-3 py-3">
                    {s.lekce.map((l) => (
                      <LekceRadek key={l.id} id={`${id}-lekce-${l.id}`} lekce={l} smiUpravit={smiUpravit} onZmena={zmenitLekci}>
                        {odezva(`lekce-${l.id}`)}
                      </LekceRadek>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </Card>

          <Card as="section" padding="lg" aria-labelledby={`${id}-navrh-nadpis`} className="flex flex-col gap-4">
            <div>
              <h2 id={`${id}-navrh-nadpis`} className="text-lg">Návrh pro medvídky</h2>
              {chyba ? (
                <p className="mt-1 text-text-muted">Návrh nemusí být aktuální. Před další změnou ho obnovte.</p>
              ) : odvolat ? (
                <p className="mt-1 max-w-3xl text-text-muted">
                  Všechny lekce jsou vypnuté. Dříve schválené rady dál platí, dokud je správce neodvolá.
                  Potom Centrum požádá medvídky v nemocnici o odstranění rad. Přijetí požadavku nepotvrzují.
                </p>
              ) : stav.navrh ? (
                <p className="mt-1 max-w-3xl text-text-muted">
                  Centrum používá jen předem připravené věty. Po schválení požádá připojené medvídky v nemocnici o použití tohoto textu.
                </p>
              ) : null}
            </div>
            {stav.navrh ? (
              <pre className="min-w-0 whitespace-pre-wrap rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed [overflow-wrap:anywhere]">{stav.navrh}</pre>
            ) : null}
            {kontrola.odrazek < stav.lekce.filter((l) => l.zapnuto).length ? (
              <Banner tone="info">Do návrhu se vešly jen nejčastější rady. Výběr můžete změnit vypnutím některých lekcí.</Banner>
            ) : null}
            {schvaleny && !chyba && !pracuji && mistoHlaseni !== 'navrh' ? <p className="text-ok-ink">Tento text už je schválený.</p> : null}
            {!odvolat && kontrola.chyba && stav.lekce.length > 0 ? <p className="text-text-muted">{kontrola.chyba}</p> : null}
            {!stav.lekce.length && !odvolat ? <p className="text-text-muted">Návrh se zobrazí po první lekci.</p> : null}
            {spravce && moznost ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={odvolat ? 'danger' : 'primary'}
                  icon={odvolat ? undefined : <Send className="h-4 w-4" />}
                  disabled={!smiUpravit || !keKontrole}
                  onClick={() => {
                    if (smiUpravit && keKontrole && !pozadavek.current && !privolani()) setPotvrzeni(keKontrole);
                  }}
                >
                  {odvolat ? 'Odvolat všechny rady' : 'Schválit a poslat'}
                </Button>
              </div>
            ) : null}
            {odezva('navrh')}
          </Card>
        </>
      )}

      {!pracuji && !chyba && (!prazdno || stav.vynechano || stav.historie.length > 0) ? (
        <VerzeSekce key={stav.revize} stav={stav} />
      ) : null}
      {potvrzeni && spravce && potvrzeni.stav === stav ? (
        <PotvrditRady kontrola={potvrzeni} zpet={() => setPotvrzeni(null)} potvrdit={schvalit} />
      ) : null}
    </div>
  );
}
