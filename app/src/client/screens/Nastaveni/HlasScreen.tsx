import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, RefreshCw, Save, Square } from 'lucide-react';
import { Link } from 'react-router-dom';
import { detailyHlasu } from './hlasModel';
import { sklonuj } from '../../lib/format';
import type { HlasOddeleni, SeznamHlasu } from '@shared/hlas';
import { api, ApiChyba } from '../../api';
import { useLive } from '../../hooks/useLive';
import { useRole } from '../../hooks/useRole';
import { Badge, Banner, Button, Card, EmptyState, Field, Select, Slider, Skeleton, useToast } from '../../ui';

function rychlostText(rychlost: number): string {
  return `${rychlost.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;
}

/** Nastavení → Hlas Huga: správa hlasů ElevenLabs a výchozí hlas každého oddělení. */
export default function HlasScreen() {
  const { spravce } = useRole();
  const { snapshot } = useLive();
  const toast = useToast();
  const [seznam, setSeznam] = useState<SeznamHlasu | null>(null);
  const [chyba, setChyba] = useState('');
  const [chybaUlozeni, setChybaUlozeni] = useState('');
  const [nacitam, setNacitam] = useState(false);
  const [oddeleni, setOddeleni] = useState('');
  const [hlasId, setHlasId] = useState('');
  const [rychlost, setRychlost] = useState(0.95);
  const [zmeneno, setZmeneno] = useState(false);
  const [obnoveni, setObnoveni] = useState<HlasOddeleni | null>(null);
  const [ukladam, setUkladam] = useState(false);
  const [ulozeno, setUlozeno] = useState(false);
  const [prehrava, setPrehrava] = useState('');
  const [chybaPrehravani, setChybaPrehravani] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const settings = snapshot?.nastaveni;

  const nacist = useCallback(async () => {
    setNacitam(true);
    setChyba('');
    try {
      const seznamHlasu = await api.hlasy();
      if (seznamHlasu.chyba) setChyba('Služba ElevenLabs nevrátila seznam hlasů. Zkontrolujte připojení a obnovte seznam.');
      setSeznam(seznamHlasu);
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Seznam hlasů se nepodařilo načíst.');
    } finally {
      setNacitam(false);
    }
  }, []);

  useEffect(() => {
    if (spravce) void nacist();
  }, [spravce, nacist]);

  useEffect(() => () => audio.current?.pause(), []);

  useEffect(() => {
    if (!settings) return;
    const platne = settings.oddeleni.includes(oddeleni);
    if (platne && zmeneno) return;
    const vyber = platne ? oddeleni : settings.oddeleni[0] ?? '';
    const ulozene = settings.hlas_oddeleni[vyber];
    setHlasId(ulozene?.voice_id ?? settings.vychozi.VOICE_ID);
    setRychlost(ulozene?.rychlost ?? settings.vychozi.VOICE_SPEED);
    if (vyber !== oddeleni) {
      setOddeleni(vyber);
      setObnoveni(null);
      setZmeneno(false);
      setUlozeno(false);
      setChybaUlozeni('');
    }
  }, [settings, oddeleni, zmeneno]);

  function vybratOddeleni(next: string) {
    if (!settings) return;
    const ulozene = settings.hlas_oddeleni[next];
    setObnoveni(null);
    setChybaUlozeni('');
    setOddeleni(next);
    setHlasId(ulozene?.voice_id ?? settings.vychozi.VOICE_ID);
    setRychlost(ulozene?.rychlost ?? settings.vychozi.VOICE_SPEED);
    setZmeneno(false);
    setUlozeno(false);
  }

  function obnovit() {
    const puvodni = settings?.hlas_oddeleni[oddeleni];
    if (!settings || !puvodni) return;
    setObnoveni({ oddeleni, ...puvodni });
    setHlasId(settings.vychozi.VOICE_ID);
    setRychlost(settings.vychozi.VOICE_SPEED);
    setChybaUlozeni('');
    setZmeneno(true);
    setUlozeno(false);
  }

  async function ulozit() {
    if (!oddeleni || (!hlasId && !obnoveni) || ukladam) return;
    setChybaUlozeni('');
    setUkladam(true);
    setUlozeno(false);
    try {
      if (obnoveni) {
        // Ukládá se celá mapa hlasů. Vezmeme aktuální nastavení i pro ostatní oddělení.
        const stav = await api.stav();
        const hlasy = { ...stav.nastaveni.hlas_oddeleni };
        const nyni = hlasy[oddeleni];
        if (obnoveni.oddeleni !== oddeleni || !stav.nastaveni.oddeleni.includes(oddeleni)
          || nyni?.voice_id !== obnoveni.voice_id || nyni.rychlost !== obnoveni.rychlost) {
          setChybaUlozeni('Hlas oddělení se mezitím změnil. Zrušte obnovení a zkontrolujte aktuální nastavení.');
          return;
        }
        delete hlasy[oddeleni];
        await api.ulozitNastaveni({ hlas_oddeleni: hlasy });
        setObnoveni(null);
      } else {
        await api.ulozitHlasOddeleni({ oddeleni, voice_id: hlasId, rychlost });
      }
      setZmeneno(false);
      setUlozeno(true);
      toast.show({ tone: 'ok', text: obnoveni ? `Oddělení „${oddeleni}“ opět používá výchozí hlas a rychlost řeči.` : `Hlas pro oddělení „${oddeleni}“ je uložený.` });
    } catch (e) {
      setChybaUlozeni(e instanceof ApiChyba ? e.message : 'Výchozí hlas se nepodařilo uložit.');
    } finally {
      setUkladam(false);
    }
  }

  async function prehrat(id: string, url: string) {
    if (prehrava === id) {
      audio.current?.pause();
      audio.current = null;
      setPrehrava('');
      return;
    }
    audio.current?.pause();
    setChybaPrehravani('');
    const next = new Audio(url);
    audio.current = next;
    next.onended = () => {
      if (audio.current === next) {
        audio.current = null;
        setPrehrava('');
      }
    };
    next.onerror = () => {
      if (audio.current === next) {
        audio.current = null;
        setPrehrava('');
        setChybaPrehravani('Ukázku se nepodařilo přehrát.');
      }
    };
    setPrehrava(id);
    try {
      await next.play();
    } catch {
      if (audio.current === next) {
        audio.current = null;
        setPrehrava('');
        setChybaPrehravani('Přehrání ukázky se nepodařilo spustit.');
      }
    }
  }

  if (!spravce) return <Banner tone="info">Seznam hlasů a výchozí hlasy oddělení spravuje správce.</Banner>;

  const hlasy = seznam?.hlasy ?? [];
  const wardOptions = settings?.oddeleni.map((name) => ({ value: name, label: name })) ?? [];
  const hlasOptions = hlasy.map((voice) => ({ value: voice.voice_id, label: voice.jmeno }));
  const fallbackName = settings?.hlasy.find((hlas) => hlas.id === hlasId)?.nazev;
  const overeno = seznam?.klic && !chyba && !nacitam;
  const hasVoice = hlasy.some((hlas) => hlas.voice_id === hlasId);

  return (
    <div className="flex flex-col gap-5">
      <Card as="section" padding="lg" aria-labelledby="hlas-huga-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="hlas-huga-title" className="text-lg font-semibold">Hlas Huga</h2>
            <p className="mt-1 text-text-muted">Hlas se změní při další větě medvídka.</p>
          </div>
          <Button icon={<RefreshCw className="h-4 w-4" />} loading={nacitam} onClick={() => void nacist()}>Obnovit seznam</Button>
        </div>

        {!seznam?.klic && seznam ? (
          <Banner tone="warn" title="Chybí klíč ElevenLabs">
            V obecném nastavení v části „Klíče a hesla“ doplňte klíč ElevenLabs. Poté obnovte seznam hlasů.
          </Banner>
        ) : null}
        {chyba ? <Banner tone="danger" title="Seznam hlasů není dostupný">{chyba}</Banner> : null}

        {!settings ? (
          <Skeleton className="h-24 w-full" />
        ) : settings.oddeleni.length === 0 ? (
            <EmptyState
              title="Není nastavené žádné oddělení"
              text="Nejprve přidejte oddělení v obecném nastavení."
              action={<Link className="inline-flex min-h-9 items-center rounded border border-border px-3 font-medium text-accent-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent coarse:min-h-11" to="/nastaveni">Otevřít obecné nastavení</Link>}
            />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] sm:items-end">
            <Field label="Oddělení" help="Hlas oddělení platí pro medvídky bez vlastního nastavení.">
              <Select disabled={ukladam} value={oddeleni} options={wardOptions} onChange={vybratOddeleni} />
            </Field>
            <Field label="Hlas oddělení">
              <Select
                value={hlasId}
                options={hasVoice || !hlasId ? hlasOptions : [{ value: hlasId, label: fallbackName || `Aktuální hlas (${hlasId})` }, ...hlasOptions]}
                onChange={(value) => { setHlasId(value); setZmeneno(true); setUlozeno(false); }}
                disabled={ukladam || Boolean(obnoveni) || !overeno || hlasOptions.length === 0}
                placeholder="Vyberte hlas"
              />
            </Field>
            <Field
              label="Rychlost řeči"
              help="Nastavení platí pro nové věty."
              className="sm:col-span-2"
              action={<output className="num font-medium" aria-live="polite">{rychlostText(rychlost)}</output>}
            >
              <Slider
                value={rychlost}
                onChange={(value) => { setRychlost(value); setZmeneno(true); setUlozeno(false); }}
                min={0.7}
                max={1.2}
                step={0.05}
                ariaLabel="Rychlost řeči"
                valueText={rychlostText(rychlost)}
                disabled={!oddeleni || !overeno || ukladam || !hasVoice || Boolean(obnoveni)}
              />
            </Field>
            {obnoveni ? (
              <p role="status" className="text-sm [overflow-wrap:anywhere] sm:col-span-2">
                Po uložení bude oddělení „{oddeleni}“ používat hlas a rychlost řeči z obecných nastavení. Vlastní nastavení jednotlivých medvídků se nezmění.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <Button variant="primary" icon={<Save className="h-4 w-4" />} loading={ukladam} disabled={!oddeleni || !zmeneno || (!obnoveni && (!overeno || !hasVoice))} onClick={() => void ulozit()}>
                {obnoveni ? 'Uložit obnovení hlasu' : 'Uložit hlas oddělení'}
              </Button>
              {obnoveni || Object.hasOwn(settings.hlas_oddeleni, oddeleni) ? (
                <Button disabled={ukladam} onClick={() => obnoveni ? vybratOddeleni(oddeleni) : obnovit()}>
                  {obnoveni ? 'Zrušit obnovení' : 'Obnovit výchozí hlas'}
                </Button>
              ) : null}
              {chybaUlozeni ? <p role="alert" className="text-danger-ink">{chybaUlozeni}</p> : null}
              {ulozeno ? <Badge tone="ok">Uloženo</Badge> : null}
              {hlasId && overeno && !hasVoice ? <Badge tone="warn">Aktuální hlas není v účtu</Badge> : null}
            </div>
          </div>
        )}
      </Card>

      {chybaPrehravani ? <p role="status" className="text-sm text-danger-ink">{chybaPrehravani}</p> : null}
      <p className="sr-only" role="status" aria-live="polite">
        {prehrava ? 'Přehrává se ukázka hlasu.' : ''}
      </p>

      <Card as="section" padding="none" aria-labelledby="hlasovy-seznam-title" className="overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-5 py-4">
          <div>
            <h2 id="hlasovy-seznam-title" className="text-lg font-semibold">Hlasy v účtu ElevenLabs</h2>
            <p className="mt-1 text-sm text-text-muted">Anglický náhled poskytuje ElevenLabs. Česká ukázka se vytvoří na serveru a uloží do mezipaměti.</p>
          </div>
          <span className="num text-sm text-text-muted">{overeno ? `${hlasy.length} ${sklonuj(hlasy.length, 'hlas', 'hlasy', 'hlasů')}` : null}</span>
        </div>
        {nacitam && !seznam ? (
          <div className="space-y-3 p-5"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div>
        ) : chyba ? null : hlasy.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title="Zatím tu nejsou žádné hlasy"
              text={seznam?.klic ? 'Účet zatím nevrátil žádné dostupné hlasy.' : 'Nastavte klíč ElevenLabs a obnovte seznam hlasů.'}
              action={<Button icon={<RefreshCw className="h-4 w-4" />} loading={nacitam} onClick={() => void nacist()}>Obnovit seznam</Button>}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <caption className="sr-only">Hlasy v účtu ElevenLabs a jejich ukázky</caption>
              <thead className="bg-surface-2 text-text-muted">
                <tr>
                  <th scope="col" className="px-5 py-3 font-medium">Hlas</th>
                  <th scope="col" className="px-5 py-3 font-medium">Popis</th>
                  <th scope="col" className="px-5 py-3 font-medium">Ukázky</th>
                </tr>
              </thead>
              <tbody>
                {hlasy.map((hlas) => {
                  const english = `${hlas.voice_id}:en`;
                  const czech = `${hlas.voice_id}:cs`;
                  return (
                    <tr key={hlas.voice_id} className="border-t border-border align-top">
                      <th scope="row" className="px-5 py-4 font-medium">{hlas.jmeno}</th>
                      <td className="max-w-md px-5 py-4 text-text-muted">{detailyHlasu(hlas) || 'Popis není k dispozici.'}</td>
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap gap-2">
                          {hlas.preview_url ? (
                            <Button
                              icon={prehrava === english ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                              aria-label={`${prehrava === english ? 'Zastavit' : 'Přehrát'} anglicky – ${hlas.jmeno}`}
                              onClick={() => void prehrat(english, hlas.preview_url!)}
                            >
                              {prehrava === english ? 'Zastavit' : 'Přehrát anglicky'}
                            </Button>
                          ) : <span className="self-center text-text-muted">Anglická ukázka není k dispozici.</span>}
                          <Button
                            icon={prehrava === czech ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                            aria-label={`${prehrava === czech ? 'Zastavit' : 'Přehrát'} česky – ${hlas.jmeno}`}
                            disabled={!seznam?.klic}
                            onClick={() => void prehrat(czech, api.ukazkaHlasuUrl(hlas.voice_id))}
                          >
                            {prehrava === czech ? 'Zastavit' : 'Přehrát česky'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
