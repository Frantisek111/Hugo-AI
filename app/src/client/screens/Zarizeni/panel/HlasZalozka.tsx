import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Play, Save } from 'lucide-react';
import type { Device, Settings } from '@shared/schema';
import type { SeznamHlasu } from '@shared/hlas';
import { efektivniHlas } from '@shared/protokol';
import { api, ApiChyba } from '../../../api';
import { upravaZarizeni } from '../../../lib/upravaZarizeni';
import type { PohledZarizeni } from '../../../lib/zarizeni';
import { useLive } from '../../../hooks/useLive';
import { useRole } from '../../../hooks/useRole';
import { Badge, Banner, Button, Card, Field, Select, Slider, Switch, useToast } from '../../../ui';

interface HlasZalozkaProps {
  pohled: PohledZarizeni;
  settings: Settings;
  upravaHlasu: ReturnType<typeof useUpravaHlasu>;
}

type HlasDraft = Pick<Device, 'hlas_vlastni' | 'VOICE_ID' | 'VOICE_SPEED'>;

function stejnyHlas(a: HlasDraft, b: HlasDraft) {
  return a.hlas_vlastni === b.hlas_vlastni && a.VOICE_ID === b.VOICE_ID && a.VOICE_SPEED === b.VOICE_SPEED;
}

function rychlostText(rychlost: number): string {
  return `${rychlost.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;
}

/** Obě záložky upravují stejný hlas. Přepnutí záložky nesmí zahodit rozpracovanou změnu. */
export function useUpravaHlasu(pohled: PohledZarizeni, open: boolean, blokovano: boolean) {
  const { device, navstevaId = null } = pohled;
  const toast = useToast();
  const [draft, setDraft] = useState<{ pred: Device; hodnoty: HlasDraft } | null>(null);
  const [ukladam, setUkladam] = useState(false);
  const [chyba, setChyba] = useState('');
  const zapis = useRef<symbol>();
  useLayoutEffect(() => {
    if (!open) {
      zapis.current = undefined;
      setUkladam(false);
      setDraft(null);
      setChyba('');
    }
  }, [open]);

  const formular: HlasDraft = draft?.hodnoty ?? {
    hlas_vlastni: device.hlas_vlastni,
    VOICE_ID: device.VOICE_ID,
    VOICE_SPEED: device.VOICE_SPEED,
  };
  const zmeneno = !!draft && !stejnyHlas(formular, device);
  const konflikt = !!draft && (draft.pred.mac !== device.mac || !stejnyHlas(draft.pred, device));
  useEffect(() => {
    if (draft && !zmeneno) setDraft(null);
  }, [draft, zmeneno]);
  function upravit(hodnoty: HlasDraft) {
    setChyba('');
    const pred = draft?.pred ?? device;
    setDraft(stejnyHlas(hodnoty, device) || (!hodnoty.hlas_vlastni && !device.hlas_vlastni)
      ? null : { pred, hodnoty });
  }

  function zahodit() {
    setChyba('');
    setDraft(null);
  }

  async function ulozit() {
    if (!open || zapis.current || !draft || !zmeneno || ukladam || konflikt || blokovano) return;
    const pokus = Symbol();
    zapis.current = pokus;
    setUkladam(true);
    setChyba('');
    // Rychlost a výběr hlasu tvoří jeden celek. Při vypnutí zachováme uložené hodnoty.
    const zmena = formular.hlas_vlastni ? formular : {
      hlas_vlastni: false, VOICE_ID: draft.pred.VOICE_ID, VOICE_SPEED: draft.pred.VOICE_SPEED,
    };
    try {
      await api.ulozit(device.id, upravaZarizeni(draft.pred, zmena, navstevaId));
      if (zapis.current !== pokus) return;
      setDraft(null);
      toast.show({ tone: 'ok', text: `Hlas medvídka ${device.nazev} je uložený.` });
    } catch (e) {
      if (zapis.current === pokus) setChyba(e instanceof ApiChyba ? e.message : 'Hlas se nepodařilo uložit.');
    } finally {
      if (zapis.current === pokus) {
        zapis.current = undefined;
        setUkladam(false);
      }
    }
  }

  return { formular, zmeneno, konflikt, ukladam, chyba, upravit, ulozit, zahodit };
}

/** Hlas medvídka. Sestra může hlas vyzkoušet jen na zařízení ze svého oddělení; měnit ho smí správce. */
export function HlasZalozka({ pohled, settings, upravaHlasu }: HlasZalozkaProps) {
  const { device, navstevaId = null, spojeni } = pohled;
  const blokovano = useLive().spojeni !== 'pripojeno' || !!spojeni?.nepotvrzeno;
  const lzeZkusit = !blokovano && spojeni?.pripojeno && spojeni.stav === 'klid' && !spojeni.v_rozhovoru;
  const { spravce } = useRole();
  const toast = useToast();
  const [seznam, setSeznam] = useState<SeznamHlasu | null>(null);
  const [nazevZEndpointu, setNazevZEndpointu] = useState<string | null>(null);
  const [chybaSeznamu, setChybaSeznamu] = useState('');
  const [zkousim, setZkousim] = useState(false);
  const [chybaZkousky, setChybaZkousky] = useState('');
  const { formular, zmeneno, konflikt, ukladam, chyba, upravit, ulozit, zahodit } = upravaHlasu;

  useEffect(() => {
    if (!spravce) return;
    let stale = false;
    void api.hlasy().then((result) => {
      if (!stale) setSeznam(result);
    }).catch((e: unknown) => {
      if (!stale) setChybaSeznamu(e instanceof ApiChyba ? e.message : 'Seznam hlasů se nepodařilo načíst.');
    });
    return () => { stale = true; };
  }, [spravce]);

  const hlas = efektivniHlas(device, settings);
  useEffect(() => {
    let aktualni = true;
    void api.hlasStav(device.id).then((stav) => {
      if (aktualni) setNazevZEndpointu(stav.hlasNazev ?? null);
    }).catch(() => {
      if (aktualni) setNazevZEndpointu(null);
    });
    return () => { aktualni = false; };
  }, [device.id, hlas.hlas]);
  const hlasSeznamu = seznam?.hlasy.find((item) => item.voice_id === hlas.hlas);
  const hlasZLegacySeznamu = settings.hlasy.find((item) => item.id === hlas.hlas)?.nazev;
  const nazevHlasu = hlasSeznamu?.jmeno ?? nazevZEndpointu ?? hlasZLegacySeznamu ?? hlas.hlas;
  const moznostiHlasu = useMemo(() => {
    const options = seznam?.hlasy.map((item) => ({ value: item.voice_id, label: item.jmeno })) ?? [];
    if (formular.VOICE_ID && !options.some((item) => item.value === formular.VOICE_ID)) {
      options.unshift({ value: formular.VOICE_ID, label: `Aktuální hlas (${formular.VOICE_ID})` });
    }
    return options;
  }, [seznam, formular.VOICE_ID]);

  async function zkusit() {
    if (zkousim) return;
    setZkousim(true);
    setChybaZkousky('');
    try {
      const result = await api.zkusitHlas(device.id, navstevaId);
      toast.show({ tone: result.ok ? 'ok' : 'warn', text: result.ok ? 'Medvídek potvrdil přijetí zkušební věty.' : (result.zprava || 'Příkaz se nepodařilo potvrdit.') });
    } catch (e) {
      setChybaZkousky(e instanceof ApiChyba ? e.message : 'Hlas se na medvídkovi nepodařilo vyzkoušet.');
    } finally {
      setZkousim(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card as="section" padding="lg" aria-labelledby="hlas-medvidka-title" className="flex flex-col gap-4">
        <div>
          <h4 id="hlas-medvidka-title" className="text-base font-semibold">Aktuální hlas</h4>
          <p className="mt-1 text-text-muted">
            {device.hlas_vlastni ? `Vlastní hlas medvídka: ${nazevHlasu}` : `Hlas oddělení: ${nazevHlasu}`}
            <span className="ml-2 num">{rychlostText(hlas.rychlost_hlasu)}</span>
          </p>
        </div>

        {spravce ? (
          <fieldset disabled={ukladam || blokovano} className="flex flex-col gap-4 border-t border-border pt-4">
            <Field label="Vlastní hlas pro tohoto medvídka" help="Vypnutím se použije hlas nastavený pro oddělení.">
              <Switch
                checked={formular.hlas_vlastni}
                onChange={(value) => upravit({ ...formular, hlas_vlastni: value })}
              />
            </Field>
            {formular.hlas_vlastni ? (
              <>
                {!seznam?.klic && seznam ? (
                  <Banner tone="warn" title="Chybí klíč ElevenLabs">V obecném nastavení v části „Klíče a hesla“ doplňte klíč ElevenLabs.</Banner>
                ) : null}
                {chybaSeznamu ? <Banner tone="danger">{chybaSeznamu}</Banner> : null}
                <Field label="Hlas medvídka">
                  <Select
                    value={formular.VOICE_ID}
                    options={moznostiHlasu}
                    onChange={(value) => upravit({ ...formular, VOICE_ID: value })}
                    disabled={!seznam?.klic || moznostiHlasu.length === 0}
                  />
                </Field>
                <Field
                  label="Rychlost řeči"
                  action={<output className="num font-medium">{rychlostText(formular.VOICE_SPEED)}</output>}
                >
                  <Slider
                    value={formular.VOICE_SPEED}
                    onChange={(value) => upravit({ ...formular, VOICE_SPEED: value })}
                    min={0.7}
                    max={1.2}
                    step={0.05}
                    ariaLabel="Rychlost řeči"
                    valueText={rychlostText(formular.VOICE_SPEED)}
                  />
                </Field>
              </>
            ) : null}
            {chyba ? <Banner tone="danger">{chyba}</Banner> : null}
            {konflikt && zmeneno && !ukladam ? (
              <Banner tone="warn">Hlas se mezitím změnil. Před další úpravou načtěte aktuální nastavení.</Banner>
            ) : null}
            {zmeneno ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" icon={<Save className="h-4 w-4" />} loading={ukladam} disabled={konflikt} onClick={() => void ulozit()}>Uložit hlas</Button>
                <Button disabled={ukladam} onClick={zahodit}>
                  {konflikt ? 'Načíst aktuální nastavení' : 'Zahodit'}
                </Button>
              </div>
            ) : null}
          </fieldset>
        ) : (
          <p className="text-sm text-text-muted">Vlastní hlas může nastavit správce.</p>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button variant="primary" icon={<Play className="h-4 w-4" />} loading={zkousim} disabled={!lzeZkusit} onClick={() => void zkusit()}>
            Zkusit na medvídkovi
          </Button>
          {chybaZkousky && <p role="alert" className="text-danger-ink">{chybaZkousky}</p>}
          {!lzeZkusit ? <p className="text-sm text-text-muted">Hlas vyzkoušejte, až bude medvídek připojený a v klidu.</p> : null}
          {spravce && device.hlas_vlastni ? <Badge tone="accent">Vlastní hlas</Badge> : null}
        </div>
      </Card>
    </div>
  );
}
