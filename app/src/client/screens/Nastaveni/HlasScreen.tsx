import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, RefreshCw, Save, Square } from 'lucide-react';
import { Link } from 'react-router-dom';
import { detailyHlasu } from './hlasModel';
import { sklonuj } from '../../lib/format';
import type { HlasOddeleni, SeznamHlasu } from '@shared/hlas';
import { api, ApiChyba } from '../../api';
import { useLive } from '../../hooks/useLive';
import { useDraft } from '../../hooks/useDraft';
import { useRole } from '../../hooks/useRole';
import { Badge, Banner, Button, Card, EmptyState, Field, Select, Slider, Skeleton } from '../../ui';

function rychlostText(rychlost: number): string {
  return `${rychlost.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;
}

/** Nastavení → Hlas Huga: správa hlasů ElevenLabs a výchozí hlas každého oddělení. */
export default function HlasScreen() {
  const { spravce } = useRole();
  const { snapshot } = useLive();
  const [seznam, setSeznam] = useState<SeznamHlasu | null>(null);
  const [chyba, setChyba] = useState('');
  const [nacitam, setNacitam] = useState(false);
  const [vybrane, setVybrane] = useState('');
  const nacteni = useRef<AbortController | null>(null);
  const [prehrava, setPrehrava] = useState('');
  const [chybaPrehravani, setChybaPrehravani] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const settings = snapshot?.nastaveni;
  const vyber = settings?.oddeleni.includes(vybrane) ? vybrane : settings?.oddeleni[0] ?? '';
  const puvodni = settings?.hlas_oddeleni[vyber];
  const hlas = useDraft({
    oddeleni: vyber,
    hlasId: puvodni?.voice_id ?? settings?.vychozi.VOICE_ID ?? '',
    rychlost: puvodni?.rychlost ?? settings?.vychozi.VOICE_SPEED ?? 0.95,
    obnoveni: false,
  }, ['hlas_oddeleni'], 'Hlas oddělení se mezitím změnil. Zrušte úpravy a zkontrolujte aktuální nastavení.');
  const { oddeleni, hlasId, rychlost, obnoveni } = hlas.draft;
  const { saving: ukladam, dirty: zmeneno } = hlas;
  const chybiOddeleni = zmeneno && !settings?.oddeleni.includes(oddeleni);
  const jinyVychozi = obnoveni && (hlasId !== settings?.vychozi.VOICE_ID || rychlost !== settings?.vychozi.VOICE_SPEED);
  const chybaUlozeni = chybiOddeleni ? 'Oddělení už není v nabídce. Zrušte úpravy a vyberte aktuální oddělení.'
    : jinyVychozi ? 'Výchozí hlas se mezitím změnil. Zrušte obnovení a zkontrolujte aktuální hodnoty.' : hlas.error;

  const nacist = useCallback(async () => {
    nacteni.current?.abort();
    const rizeni = new AbortController();
    nacteni.current = rizeni;
    setNacitam(true);
    setChyba('');
    try {
      const seznamHlasu = await api.hlasy(rizeni.signal);
      if (rizeni.signal.aborted) return;
      setSeznam(seznamHlasu);
    } catch (e) {
      if (rizeni.signal.aborted) return;
      setChyba(e instanceof ApiChyba ? e.message : 'Seznam hlasů se nepodařilo načíst.');
    } finally {
      if (!rizeni.signal.aborted) setNacitam(false);
    }
  }, []);

  useEffect(() => {
    if (spravce) void nacist();
    return () => nacteni.current?.abort();
  }, [spravce, nacist]);

  useEffect(() => () => {
    audio.current?.pause();
    audio.current = null;
  }, []);

  function vybratOddeleni(next: string) {
    hlas.reset();
    setVybrane(next);
  }

  function obnovit() {
    if (!settings?.hlas_oddeleni[oddeleni]) return;
    hlas.setDraft({
      oddeleni, hlasId: settings.vychozi.VOICE_ID, rychlost: settings.vychozi.VOICE_SPEED, obnoveni: true,
    });
  }

  function ulozit() {
    if (!settings || !oddeleni || (!hlasId && !obnoveni) || chybiOddeleni || jinyVychozi) return;
    const mapa = { ...settings.hlas_oddeleni };
    if (obnoveni) {
      delete mapa[oddeleni];
      void hlas.save({ hlas_oddeleni: mapa }, `Oddělení „${oddeleni}“ opět používá výchozí hlas a rychlost řeči.`);
    } else {
      const zmena: HlasOddeleni = { oddeleni, voice_id: hlasId, rychlost };
      const hlasy = { ...mapa, [oddeleni]: { voice_id: hlasId, rychlost } };
      void hlas.save({ hlas_oddeleni: hlasy }, `Hlas pro oddělení „${oddeleni}“ je uložený.`, zmena);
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
  if (chybiOddeleni) wardOptions.unshift({ value: oddeleni, label: oddeleni });
  const hlasOptions = hlasy.map((voice) => ({ value: voice.voice_id, label: voice.jmeno }));
  const fallbackName = settings?.hlasy.find((hlas) => hlas.id === hlasId)?.nazev;
  const overeno = seznam?.klic && !chyba && !nacitam;
  const hasVoice = hlasy.some((hlas) => hlas.voice_id === hlasId);

  return (
    <div className="flex min-w-0 flex-col gap-5 [overflow-wrap:anywhere]">
      <Card as="section" padding="lg" aria-labelledby="hlas-huga-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="hlas-huga-title" className="text-lg font-semibold">Hlas Huga</h2>
            <p className="mt-1 text-text-muted">Po uložení začne medvídek mluvit novým hlasem od další věty.</p>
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
        ) : settings.oddeleni.length === 0 && !zmeneno ? (
            <EmptyState
              title="Není nastavené žádné oddělení"
              text="Nejprve přidejte oddělení v obecném nastavení."
              action={<Link className="inline-flex min-h-9 items-center rounded border border-border px-3 font-medium text-accent-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent coarse:min-h-11" to="/nastaveni">Otevřít obecné nastavení</Link>}
            />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] sm:items-end">
            <Field label="Oddělení" help={zmeneno ? 'Před výběrem jiného oddělení změny uložte nebo zrušte.' : 'Hlas oddělení platí pro medvídky bez vlastního nastavení.'}>
              <Select zalomit disabled={ukladam || zmeneno} value={oddeleni} options={wardOptions} onChange={vybratOddeleni} />
            </Field>
            <Field label="Hlas oddělení">
              <Select zalomit
                value={hlasId}
                options={hasVoice || !hlasId ? hlasOptions : [{ value: hlasId, label: fallbackName || `Aktuální hlas (${hlasId})` }, ...hlasOptions]}
                onChange={(value) => hlas.setDraft({ ...hlas.draft, hlasId: value })}
                disabled={ukladam || obnoveni || !!hlas.onCheck || !overeno || hlasOptions.length === 0}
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
                onChange={(value) => hlas.setDraft({ ...hlas.draft, rychlost: value })}
                min={0.7}
                max={1.2}
                step={0.05}
                ariaLabel="Rychlost řeči"
                valueText={rychlostText(rychlost)}
                disabled={!oddeleni || !overeno || ukladam || !hasVoice || obnoveni || !!hlas.onCheck}
              />
            </Field>
            {obnoveni ? (
              <p role="status" className="text-sm [overflow-wrap:anywhere] sm:col-span-2">
                Po uložení bude oddělení „{oddeleni}“ používat hlas a rychlost řeči z obecných nastavení. Vlastní nastavení jednotlivých medvídků se nezmění.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              {hlas.onCheck ? (
                <Button key="overit" variant="primary" loading={ukladam} onClick={hlas.onCheck}>Zkontrolovat změny</Button>
              ) : (
                <Button key="ulozit" variant="primary" icon={<Save className="h-4 w-4" />} loading={ukladam}
                  disabled={hlas.invalid || !oddeleni || !zmeneno || chybiOddeleni || jinyVychozi || (!obnoveni && (!overeno || !hasVoice))} onClick={ulozit}>
                  {obnoveni ? 'Uložit obnovení hlasu' : 'Uložit hlas oddělení'}
                </Button>
              )}
              {zmeneno ? (
                <Button disabled={ukladam} onClick={hlas.reset}>{obnoveni ? 'Zrušit obnovení' : 'Zrušit úpravy'}</Button>
              ) : Object.hasOwn(settings.hlas_oddeleni, oddeleni) ? (
                <Button disabled={ukladam} onClick={obnovit}>Obnovit výchozí hlas</Button>
              ) : null}
              {chybaUlozeni ? <p role="alert" className="text-danger-ink [overflow-wrap:anywhere]">{chybaUlozeni}</p> : null}
              {hlas.ulozeno && <Badge tone="ok">Uloženo</Badge>}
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
            <p className="mt-1 text-sm text-text-muted">Českou ukázku vytvoří služba ElevenLabs při prvním přehrání. Centrum ji uloží pro další poslech.</p>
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
          <ul className="divide-y divide-border" aria-label="Ukázky hlasů">
            {hlasy.map((h) => {
              const popis = detailyHlasu(h);
              const ukazka = (jazyk: 'cs' | 'en', url: string) => {
                const id = `${h.voice_id}:${jazyk}`;
                const hraje = prehrava === id;
                const rec = jazyk === 'cs' ? 'česky' : 'anglicky';
                return (
                  <Button
                    icon={hraje ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    aria-label={`${hraje ? 'Zastavit' : 'Přehrát'} ${rec} – ${h.jmeno}`}
                    disabled={!overeno}
                    onClick={() => void prehrat(id, url)}
                  >
                    {hraje ? `Zastavit (${rec})` : `Přehrát ${rec}`}
                  </Button>
                );
              };
              return (
                <li key={h.voice_id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-base font-medium">{h.jmeno}</h3>
                    {popis && <p className="mt-1 text-sm text-text-muted">{popis}</p>}
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:justify-end">
                    {ukazka('cs', api.ukazkaHlasuUrl(h.voice_id))}
                    {h.preview_url && ukazka('en', h.preview_url)}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
