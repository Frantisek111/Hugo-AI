import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ClipboardCopy, Database, GraduationCap, Pencil, RefreshCw, Send } from 'lucide-react';
import { LEKCE_MAX, MAX_ODRAZEK, MIN_ROZHOVORU, type Lekce, type StavUceni, type VerzeLekci } from '@shared/uceni';
import { api, ApiChyba } from '../../api';
import { useRole } from '../../hooks/useRole';
import { datumCas, sklonuj } from '../../lib/format';
import { Badge, Banner, Button, Card, EmptyState, IconButton, Skeleton, SkeletonRows, Switch, TextInput, cn, useToast } from '../../ui';
import { CONTROL_BASE, controlBorder } from '../../ui/Field';
import { DRUH_POPIS, popisEfektu, seskupitLekce, souhrnHodnoceni, vRozhovorech, zkontrolovatNavrh } from './uceniModel';

/** stejná mez jako na serveru (PUT /api/uceni/lekce/:id) */
const LEKCE_TEXT_MAX = 200;

type ZmenaLekce = { zapnuto?: boolean; text?: string };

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
  const id = useId();
  const [upravuji, setUpravuji] = useState(false);
  const [text, setText] = useState(lekce.text);
  const [busy, setBusy] = useState<'prepinac' | 'text' | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const upravitRef = useRef<HTMLButtonElement>(null);
  const vstupRef = useRef<HTMLInputElement>(null);
  const vratitFokus = useRef(false);

  // po otevření úprav fokus do pole, po zavření zpět na tužku
  useEffect(() => {
    if (upravuji) vstupRef.current?.focus();
    else if (vratitFokus.current) {
      vratitFokus.current = false;
      upravitRef.current?.focus();
    }
  }, [upravuji]);

  function otevrit() {
    setText(lekce.text);
    setChyba(null);
    setUpravuji(true);
  }

  function zavrit() {
    vratitFokus.current = true;
    setUpravuji(false);
    setChyba(null);
  }

  async function prepnout(zapnuto: boolean) {
    setBusy('prepinac');
    setChyba(null);
    const c = await onZmena(lekce.id, { zapnuto });
    setBusy(null);
    if (c) setChyba(c);
  }

  async function ulozit(ev: FormEvent) {
    ev.preventDefault();
    const t = text.trim();
    if (!t) {
      setChyba('Text lekce nesmí být prázdný.');
      return;
    }
    if (t === lekce.text) {
      zavrit();
      return;
    }
    setBusy('text');
    setChyba(null);
    const c = await onZmena(lekce.id, { text: t });
    setBusy(null);
    if (c) setChyba(c);
    else zavrit();
  }

  const druh = DRUH_POPIS[lekce.druh];
  const textId = `${id}-text`;
  const vstupId = `${id}-vstup`;
  const pocetId = `${id}-pocet`;
  const chybaId = `${id}-chyba`;

  return (
    <li className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6" aria-busy={busy ? true : undefined}>
      <div className="min-w-0 flex-1">
        {upravuji ? (
          <form
            onSubmit={(e) => void ulozit(e)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && busy !== 'text') {
                e.stopPropagation();
                zavrit();
              }
            }}
            className="flex flex-col gap-2"
          >
            <label htmlFor={vstupId} className="text-sm font-medium">Text lekce</label>
            <TextInput
              ref={vstupRef}
              id={vstupId}
              value={text}
              maxLength={LEKCE_TEXT_MAX}
              invalid={Boolean(chyba)}
              aria-describedby={chyba ? `${pocetId} ${chybaId}` : pocetId}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" loading={busy === 'text'}>Uložit text</Button>
              <Button variant="ghost" onClick={zavrit} disabled={busy === 'text'}>Zrušit</Button>
              <span id={pocetId} className="num ml-auto text-sm text-text-muted">{text.length} z {LEKCE_TEXT_MAX} znaků</span>
            </div>
          </form>
        ) : (
          <p id={textId} className={cn(!lekce.zapnuto && 'text-text-muted')}>{lekce.text}</p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-text-muted">
          <Badge tone={druh.tone}>{druh.text}</Badge>
          {lekce.upraveno ? <Badge tone="info" title="Text upravil správce, nový návrh ho nepřepíše.">Upraveno</Badge> : null}
          <span className="num">{vRozhovorech(lekce.pocet_rozhovoru)}</span>
          <span className="num">{popisEfektu(lekce.efekt)}</span>
        </div>
        {chyba ? <p id={chybaId} role="alert" className="mt-1.5 text-sm font-medium text-danger-ink">{chyba}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Switch checked={lekce.zapnuto} onChange={(v) => void prepnout(v)} disabled={!smiUpravit || busy !== null}>
          <span className="font-medium">
            {lekce.zapnuto ? 'Zapnuto' : 'Vypnuto'}
            <span className="sr-only">, lekce: {lekce.text}</span>
          </span>
        </Switch>
        <IconButton
          ref={upravitRef}
          label="Upravit text"
          aria-describedby={textId}
          icon={<Pencil className="h-4 w-4" />}
          onClick={otevrit}
          disabled={!smiUpravit || upravuji || busy !== null}
        />
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ schválená verze a historie */

interface VerzeSekceProps {
  stav: StavUceni;
  smiKopirovat: boolean;
  onKopirovat: (v: VerzeLekci) => void;
}

function VerzeSekce({ stav, smiKopirovat, onKopirovat }: VerzeSekceProps) {
  const id = useId();
  const [vybrana, setVybrana] = useState<number | null>(null);
  const [detail, setDetail] = useState<VerzeLekci | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const posledni = useRef<number | null>(null);
  const { schvaleno, historie } = stav;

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
        <p className="mt-1 max-w-2xl text-text-muted">Tento text mají medvídci. Dostanou ho při každém připojení a hned po schválení nové verze.</p>
      </div>
      {schvaleno ? (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:flex sm:flex-wrap sm:gap-x-6">
            <div className="contents sm:flex sm:gap-2"><dt className="text-text-muted">Verze</dt><dd className="num font-medium">{schvaleno.cislo}</dd></div>
            <div className="contents sm:flex sm:gap-2"><dt className="text-text-muted">Schváleno</dt><dd><time dateTime={schvaleno.cas}>{datumCas(schvaleno.cas)}</time></dd></div>
            <div className="contents sm:flex sm:gap-2"><dt className="text-text-muted">Kdo schválil</dt><dd>{schvaleno.kdo || '—'}</dd></div>
          </dl>
          <pre className="whitespace-pre-wrap break-words rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed">{schvaleno.text}</pre>
        </>
      ) : (
        <p className="text-text-muted">Zatím není schválená žádná verze. Medvídci se řídí jen základními pokyny.</p>
      )}

      {historie.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="text-base">Historie verzí</h3>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {historie.map((v) => {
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
                    <span className="text-sm text-text-muted">{v.kdo || '—'}</span>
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
                        <>
                          <pre className="whitespace-pre-wrap break-words rounded border border-border bg-surface-2 p-3 font-sans leading-relaxed">{detail.text}</pre>
                          <div className="flex flex-wrap items-center gap-3">
                            <Button icon={<ClipboardCopy className="h-4 w-4" />} disabled={!smiKopirovat} onClick={() => onKopirovat(detail)}>
                              Zkopírovat do návrhu
                            </Button>
                            {!smiKopirovat ? <span className="text-sm text-text-muted">Návrh upravuje správce.</span> : null}
                          </div>
                        </>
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
  /** null = návrh se řídí serverem; jinak ruční úpravy (nebo zkopírovaná verze) */
  const [vlastniNavrh, setVlastniNavrh] = useState<string | null>(null);
  const [lekceZmeneny, setLekceZmeneny] = useState(false);
  const [akce, setAkce] = useState<'pregenerovat' | 'schvalit' | 'demo' | null>(null);
  const [hlaseni, setHlaseni] = useState<Hlaseni | null>(null);
  const navrhRef = useRef<HTMLTextAreaElement>(null);

  const nacist = useCallback(async () => {
    try {
      setStav(await api.uceni.stav());
      setChyba(null);
    } catch (e) {
      setChyba(zpravaChyby(e, 'Lekce se nepodařilo načíst.'));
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
    try {
      setStav(await api.uceni.upravitLekci(lekce, zmena));
      setLekceZmeneny(true);
      return null;
    } catch (e) {
      return zpravaChyby(e, 'Lekci se nepodařilo uložit.');
    }
  }, []);

  async function pregenerovat() {
    const predchozi = vlastniNavrh;
    setAkce('pregenerovat');
    setHlaseni(null);
    try {
      const s = await api.uceni.pregenerovat();
      setStav(s);
      setVlastniNavrh(null);
      setLekceZmeneny(false);
      if (predchozi !== null && predchozi !== s.navrh) {
        toast.undo('Návrh je přegenerovaný a nahradil vaše úpravy.', () => setVlastniNavrh(predchozi));
      }
      setHlaseni({ tone: 'ok', text: 'Návrh je přegenerovaný ze zapnutých lekcí. Medvídkům zatím nic nešlo.' });
    } catch (e) {
      setHlaseni({ tone: 'danger', text: zpravaChyby(e, 'Návrh se nepodařilo přegenerovat.') });
    } finally {
      setAkce(null);
    }
  }

  async function schvalit(text: string) {
    setAkce('schvalit');
    setHlaseni(null);
    try {
      const s = await api.uceni.schvalit(text.trim());
      setStav(s);
      setHlaseni({ tone: 'ok', text: `Verze ${s.schvaleno?.cislo ?? ''} schválena, posláno připojeným medvídkům.` });
    } catch (e) {
      setHlaseni({ tone: 'danger', text: zpravaChyby(e, 'Návrh se nepodařilo schválit.') });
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
        text: r.pridano ? `Přidáno ${r.pridano} ${sklonuj(r.pridano, 'ukázkové hodnocení', 'ukázková hodnocení', 'ukázkových hodnocení')}.` : 'Demo data už jsou, nic se nepřidalo.',
      });
    } catch (e) {
      toast.show({ tone: 'danger', text: zpravaChyby(e, 'Demo data se nepodařilo naplnit.'), durationMs: 10000 });
    } finally {
      setAkce(null);
    }
  }

  function kopirovatVerzi(v: VerzeLekci) {
    setVlastniNavrh(v.text);
    setHlaseni({ tone: 'ok', text: `Text verze ${v.cislo} je v návrhu. Schválením z něj vznikne nová verze.` });
    navrhRef.current?.focus();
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
  const navrh = vlastniNavrh ?? stav.navrh;
  const upraveny = vlastniNavrh !== null && vlastniNavrh !== stav.navrh;
  const kontrola = zkontrolovatNavrh(navrh);
  const presZnaky = kontrola.znaku > LEKCE_MAX;
  const presOdrazky = kontrola.odrazek > MAX_ODRAZEK;
  const ukazChybu = spravce && kontrola.chyba !== null;
  const navrhId = `${id}-navrh`;
  const pocitadloId = `${id}-pocitadlo`;
  const chybaNavrhuId = `${id}-chyba-navrhu`;
  const napovedaId = `${id}-napoveda`;

  return (
    <div className="flex flex-col gap-6">
      <Card as="section" padding="lg" aria-labelledby={`${id}-nadpis`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={`${id}-nadpis`} className="text-lg">Co se Hugo naučil</h2>
            <p className="mt-1 max-w-3xl text-text-muted">
              {souhrnHodnoceni(stav.hodnoceni)}
              {stav.hodnoceni.posledni ? (
                <>
                  {' '}Poslední vyhodnocení <time className="num" dateTime={stav.hodnoceni.posledni}>{datumCas(stav.hodnoceni.posledni)}</time>.
                </>
              ) : null}
            </p>
          </div>
          <Button icon={<RefreshCw className="h-4 w-4" />} loading={obnovuji} onClick={() => void obnovit()}>Obnovit</Button>
        </div>
        {chyba ? <Banner tone="danger" title="Obnovení se nepodařilo">{chyba}</Banner> : null}
        {!spravce ? (
          <Banner tone="info">Lekce zapíná, upravuje a schvaluje správce. Tady je vidíte jen pro čtení.</Banner>
        ) : null}
      </Card>

      {prazdno ? (
        <EmptyState
          icon={<GraduationCap className="h-5 w-5" />}
          title="Hugo se zatím nic nenaučil"
          text="Hugo se učí po každém „Odepnout pacienta“: rozhovor se bez jmen vyhodnotí a z opakujících se zkušeností vzniknou lekce."
          action={
            spravce ? (
              <Button variant="primary" icon={<Database className="h-4 w-4" />} loading={akce === 'demo'} onClick={() => void naplnitDemo()}>
                Naplnit demo data
              </Button>
            ) : (
              <p className="text-sm text-text-muted">Demo data může naplnit správce.</p>
            )
          }
        />
      ) : (
        <>
          <Card as="section" padding="lg" aria-labelledby={`${id}-lekce`} className="flex flex-col gap-5">
            <div>
              <h2 id={`${id}-lekce`} className="text-lg">Lekce z rozhovorů</h2>
              <p className="mt-1 max-w-3xl text-text-muted">
                Lekce vznikne, když se stejná zkušenost objeví aspoň ve {MIN_ROZHOVORU} rozhovorech. Pokles strachu je průměrný rozdíl
                před a po vyšetření na stupnici 0 až 5. Do návrhu jdou jen zapnuté lekce.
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
                      <LekceRadek key={l.id} lekce={l} smiUpravit={spravce} onZmena={zmenitLekci} />
                    ))}
                  </ul>
                </div>
              ))
            )}
          </Card>

          <Card as="section" padding="lg" aria-labelledby={`${id}-navrh-nadpis`} className="flex flex-col gap-4">
            <div>
              <h2 id={`${id}-navrh-nadpis`} className="text-lg">Návrh pro medvídky</h2>
              <p className="mt-1 max-w-3xl text-text-muted">
                Návrh vzniká ze zapnutých lekcí. Medvídkům jde až schválená verze, do té doby se nic nemění.
              </p>
            </div>
            {lekceZmeneny ? (
              <Banner tone="info">Lekce se změnily. Návrh se sám nepřepíše, stiskněte Přegenerovat.</Banner>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <label htmlFor={navrhId} className="font-medium">Text pro medvídky</label>
              <p id={napovedaId} className="-mt-0.5 text-sm text-text-muted">
                Každá rada na vlastním řádku začínajícím „- “, ve druhé osobě, bez jmen.
              </p>
              <textarea
                ref={navrhRef}
                id={navrhId}
                rows={12}
                value={navrh}
                readOnly={!spravce}
                aria-invalid={ukazChybu || undefined}
                aria-describedby={[napovedaId, pocitadloId, ukazChybu ? chybaNavrhuId : ''].filter(Boolean).join(' ')}
                onChange={(e) => {
                  setVlastniNavrh(e.target.value);
                  // staré potvrzení („Verze N schválena…“) by k rozepsanému textu už neplatilo
                  setHlaseni(null);
                }}
                placeholder={spravce ? 'Zatím prázdné. Stiskněte Přegenerovat, nebo napište rady ručně.' : 'Zatím prázdné.'}
                className={cn(CONTROL_BASE, controlBorder(ukazChybu), 'resize-y py-2 leading-relaxed', !spravce && 'bg-surface-2')}
              />
              <p id={pocitadloId} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span className={cn('num', presZnaky ? 'font-medium text-danger-ink' : 'text-text-muted')}>
                  {kontrola.znaku} z {LEKCE_MAX} znaků{presZnaky ? ', přes limit' : ''}
                </span>
                <span className={cn('num', presOdrazky ? 'font-medium text-danger-ink' : 'text-text-muted')}>
                  {kontrola.odrazek} z {MAX_ODRAZEK} odrážek{presOdrazky ? ', přes limit' : ''}
                </span>
                {upraveny ? <span className="text-text-muted">Upraveno ručně, zatím neschváleno</span> : null}
              </p>
              {/* živá oblast zůstává ve stromu přístupnosti; prázdná je sr-only, aby nedělala mezeru */}
              <p id={chybaNavrhuId} aria-live="polite" className={ukazChybu ? 'text-sm font-medium text-danger-ink' : 'sr-only'}>
                {ukazChybu ? kontrola.chyba : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button
                variant="primary"
                icon={<Send className="h-4 w-4" />}
                loading={akce === 'schvalit'}
                disabled={!spravce || kontrola.chyba !== null || (akce !== null && akce !== 'schvalit')}
                onClick={() => void schvalit(navrh)}
              >
                Schválit a poslat medvídkům
              </Button>
              <Button
                icon={<RefreshCw className="h-4 w-4" />}
                loading={akce === 'pregenerovat'}
                disabled={!spravce || (akce !== null && akce !== 'pregenerovat')}
                onClick={() => void pregenerovat()}
              >
                Přegenerovat
              </Button>
              {upraveny && spravce ? (
                <Button variant="ghost" disabled={akce !== null} onClick={() => setVlastniNavrh(null)}>Zahodit úpravy</Button>
              ) : null}
              {!spravce ? <span className="text-sm text-text-muted">Přegenerovat a schválit smí jen správce.</span> : null}
            </div>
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

      {!prazdno || stav.schvaleno ? <VerzeSekce stav={stav} smiKopirovat={spravce && !prazdno} onKopirovat={kopirovatVerzi} /> : null}
    </div>
  );
}
