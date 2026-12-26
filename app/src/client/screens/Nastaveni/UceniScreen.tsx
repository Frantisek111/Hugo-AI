import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Database, GraduationCap, RefreshCw, Send } from 'lucide-react';
import { MIN_ROZHOVORU, type Lekce, type StavUceni, type VerzeLekci } from '@shared/uceni';
import { api, ApiChyba } from '../../api';
import { useRole } from '../../hooks/useRole';
import { datumCas, sklonuj } from '../../lib/format';
import { Badge, Banner, Button, Card, EmptyState, Skeleton, SkeletonRows, Switch, cn, useToast } from '../../ui';
import { akceNavrhu, DRUH_POPIS, popisEfektu, seskupitLekce, souhrnHodnoceni, vRozhovorech, zkontrolovatNavrh } from './uceniModel';

type ZmenaLekce = { zapnuto: boolean };

/** 403 přeloží na srozumitelnou větu; jinak česká chyba ze serveru. */
function zpravaChyby(e: unknown, jinak: string): string {
  if (e instanceof ApiChyba && e.status === 403) return 'Tuto změnu smí udělat jen správce. Obraťte se na něj.';
  return e instanceof ApiChyba ? e.message : jinak;
}

/* ------------------------------------------------------------------ jedna lekce */

interface LekceRadekProps {
  lekce: Lekce;
  smiUpravit: boolean;
  /** vrátí českou chybu, nebo null po úspěchu */
  onZmena: (id: string, zmena: ZmenaLekce) => Promise<string | null>;
}

function LekceRadek({ lekce, smiUpravit, onZmena }: LekceRadekProps) {
  const [chyba, setChyba] = useState<string | null>(null);
  async function prepnout(zapnuto: boolean) {
    setChyba(null);
    setChyba(await onZmena(lekce.id, { zapnuto }));
  }
  const druh = DRUH_POPIS[lekce.druh];
  const popis = lekce.text === 'řekl nebolí to' ? 'slib, že to nebude bolet' : lekce.text;
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0 flex-1">
        <p className={cn(!lekce.zapnuto && 'text-text-muted')}>{popis}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-text-muted">
          <Badge tone={druh.tone}>{druh.text}</Badge>
          <span className="num">{vRozhovorech(lekce.pocet_rozhovoru)}</span>
          <span className="num">{popisEfektu(lekce.efekt)}</span>
        </div>
        {chyba ? <p role="alert" className="mt-1.5 text-sm font-medium text-danger-ink">{chyba}</p> : null}
      </div>
      <Switch
        checked={lekce.zapnuto}
        ariaLabel={popis}
        onChange={(v) => void prepnout(v)}
        disabled={!smiUpravit}
        className="shrink-0"
      />
    </li>
  );
}

/* ------------------------------------------------------------------ schválená verze a historie */

function VerzeSekce({ stav }: { stav: StavUceni }) {
  const id = useId();
  const [vybrana, setVybrana] = useState<number | null>(null);
  const [detail, setDetail] = useState<VerzeLekci | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const posledni = useRef<number | null>(null);
  const { schvaleno, historie } = stav;
  const odebrat = !schvaleno && (historie[0]?.odvolano || stav.vynechano);

  async function nacist(cislo: number) {
    posledni.current = cislo;
    setDetail(null);
    setChyba(null);
    try {
      const v = await api.uceni.verze(cislo);
      if (posledni.current === cislo) setDetail(v);
    } catch (e) {
      if (posledni.current === cislo) setChyba(zpravaChyby(e, 'Verzi se nepodařilo načíst.'));
    }
  }

  function prepnout(cislo: number) {
    if (vybrana === cislo) {
      posledni.current = null;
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
          <pre className="whitespace-pre-wrap break-words rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed">{schvaleno.text}</pre>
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
                        <Banner tone="danger" action={<Button onClick={() => void nacist(v.cislo)}>Zkusit znovu</Button>}>{chyba}</Banner>
                      ) : !detail ? (
                        <div role="status" aria-label="Načítám text verze" className="flex flex-col gap-2">
                          <Skeleton className="w-3/4" />
                          <Skeleton className="w-2/3" />
                          <Skeleton className="w-1/2" />
                        </div>
                      ) : (
                        <pre className="whitespace-pre-wrap break-words rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed">{detail.text}</pre>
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

type Hlaseni = { tone: 'ok' | 'danger'; text: string };

/** Nastavení → Co se Hugo naučil: lekce z vyhodnocených rozhovorů, návrh textu, schválení pro medvídky, historie verzí. */
export default function UceniScreen() {
  const { spravce } = useRole();
  const toast = useToast();
  const id = useId();
  const [stav, setStav] = useState<StavUceni | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [obnovuji, setObnovuji] = useState(false);
  const [akce, setAkce] = useState<'lekce' | 'schvalit' | 'demo' | null>(null);
  const [hlaseni, setHlaseni] = useState<Hlaseni | null>(null);
  const [zastaraly, setZastaraly] = useState(false);
  const pozadavek = useRef(0);

  const nacist = useCallback(async () => {
    const cislo = ++pozadavek.current;
    try {
      const data = await api.uceni.stav();
      if (cislo !== pozadavek.current) return;
      if (!data.revize) {
        setStav(null);
        setChyba('Tato verze Centra neumí ověřit návrh. Požádejte správce o aktualizaci.');
        return;
      }
      setStav(data);
      setHlaseni(null);
      setZastaraly(false);
      setChyba(null);
    } catch (e) {
      if (cislo === pozadavek.current) setChyba(zpravaChyby(e, 'Lekce se nepodařilo načíst.'));
    }
  }, []);

  useEffect(() => {
    void nacist();
  }, [nacist]);

  async function obnovit() {
    setObnovuji(true);
    await nacist();
    setObnovuji(false);
  }

  const zmenitLekci = useCallback(async (lekce: string, zmena: ZmenaLekce): Promise<string | null> => {
    setAkce('lekce');
    setHlaseni(null);
    try {
      setStav(await api.uceni.upravitLekci(lekce, zmena));
      return null;
    } catch (e) {
      return zpravaChyby(e, 'Lekci se nepodařilo uložit.');
    } finally {
      setAkce(null);
    }
  }, []);

  async function schvalit({ navrh, revize }: StavUceni) {
    setAkce('schvalit');
    setHlaseni(null);
    try {
      const odeslat: (text: string, revize: string) => Promise<StavUceni> = api.uceni.schvalit;
      const s = await odeslat(navrh, revize);
      setStav(s);
      setHlaseni({
        tone: 'ok', text: s.schvaleno
          ? `Verze ${s.schvaleno.cislo} je schválená.`
          : 'Rady jsou v Centru odvolané. Centrum žádá medvídky o jejich odstranění.',
      });
    } catch (e) {
      setZastaraly(true);
      setHlaseni({ tone: 'danger', text: zpravaChyby(e, 'Změnu se nepodařilo ověřit. Obnovte seznam a zkontrolujte schválenou verzi.') });
    } finally {
      setAkce(null);
    }
  }

  async function naplnitDemo() {
    setAkce('demo');
    try {
      const r = await api.uceni.demo();
      await nacist();
      toast.show({
        tone: 'ok',
        text: r.pridano ? `Přidáno ${r.pridano} ${sklonuj(r.pridano, 'ukázkové hodnocení', 'ukázková hodnocení', 'ukázkových hodnocení')}.` : 'Ukázková hodnocení už byla přidána.',
      });
    } catch (e) {
      toast.show({ tone: 'danger', text: zpravaChyby(e, 'Ukázková hodnocení se nepodařilo přidat.'), durationMs: 10000 });
    } finally {
      setAkce(null);
    }
  }

  if (chyba && !stav) {
    return (
      <Banner tone="danger" title="Lekce se nenačetly" action={<Button loading={obnovuji} onClick={() => void obnovit()}>Zkusit znovu</Button>}>
        {chyba}
      </Banner>
    );
  }

  if (!stav) {
    return (
      <div className="flex flex-col gap-6">
        <Card padding="lg" className="flex flex-col gap-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="w-96 max-w-full" />
        </Card>
        <SkeletonRows rows={5} columns={3} />
      </div>
    );
  }

  const prazdno = stav.hodnoceni.celkem === 0;
  const skupiny = seskupitLekce(stav.lekce);
  const kontrola = zkontrolovatNavrh(stav.navrh);
  const moznost = akceNavrhu(stav);
  const odvolat = moznost === 'odvolat';
  const schvaleny = stav.navrh === stav.schvaleno?.text;
  const pracuji = obnovuji || akce !== null;
  const smiUpravit = spravce && !pracuji && !zastaraly && !chyba;

  return (
    <div className="flex flex-col gap-6">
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
          <Button icon={<RefreshCw className="h-4 w-4" />} loading={obnovuji} disabled={akce !== null} onClick={() => void obnovit()}>Obnovit</Button>
        </div>
        {chyba ? <Banner tone="danger" title="Obnovení se nepodařilo">{chyba}</Banner> : null}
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
            spravce && 'demo' in stav && stav.demo === true ? (
              <Button variant="primary" icon={<Database className="h-4 w-4" />} disabled={!smiUpravit} loading={akce === 'demo'} onClick={() => void naplnitDemo()}>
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
                Lekce vznikne, když se stejná zkušenost objeví aspoň ve {MIN_ROZHOVORU} rozhovorech. Pokles strachu je průměrný rozdíl
                před a po vyšetření na stupnici 0 až 5. Přepínače mění jen návrh.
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
                      <LekceRadek key={l.id} lekce={l} smiUpravit={smiUpravit} onZmena={zmenitLekci} />
                    ))}
                  </ul>
                </div>
              ))
            )}
          </Card>

          <Card as="section" padding="lg" aria-labelledby={`${id}-navrh-nadpis`} className="flex flex-col gap-4">
            <div>
              <h2 id={`${id}-navrh-nadpis`} className="text-lg">Návrh pro medvídky</h2>
              {odvolat ? (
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
              <pre className="whitespace-pre-wrap break-words rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed">{stav.navrh}</pre>
            ) : null}
            {kontrola.odrazek < stav.lekce.filter((l) => l.zapnuto).length ? (
              <Banner tone="info">Do návrhu se vešly jen nejčastější rady. Výběr můžete změnit vypnutím některých lekcí.</Banner>
            ) : null}
            {schvaleny && !hlaseni ? <p className="text-ok-ink">Tento text už je schválený.</p> : null}
            {!odvolat && kontrola.chyba && stav.lekce.length > 0 ? <p className="text-text-muted">{kontrola.chyba}</p> : null}
            {!stav.lekce.length ? <p className="text-text-muted">Návrh se zobrazí po první lekci.</p> : null}
            {spravce && moznost ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={odvolat ? 'danger' : 'primary'}
                  icon={odvolat ? undefined : <Send className="h-4 w-4" />}
                  loading={akce === 'schvalit'}
                  disabled={!smiUpravit || (!odvolat && !!kontrola.chyba) || schvaleny}
                  onClick={() => void schvalit(stav)}
                >
                  {odvolat ? 'Odvolat všechny rady' : 'Schválit a poslat'}
                </Button>
                {zastaraly ? (
                  <Button loading={obnovuji} onClick={() => void obnovit()}>Obnovit návrh</Button>
                ) : null}
              </div>
            ) : null}
            <p
              role="status"
              aria-live="polite"
              className={!hlaseni ? 'sr-only' : cn('font-medium', hlaseni.tone === 'danger' ? 'text-danger-ink' : 'text-ok-ink')}
            >
              {hlaseni?.text ?? ''}
            </p>
          </Card>
        </>
      )}

      {!prazdno || stav.schvaleno || stav.vynechano ? <VerzeSekce stav={stav} /> : null}
    </div>
  );
}
