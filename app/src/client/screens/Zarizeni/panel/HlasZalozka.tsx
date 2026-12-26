import { useEffect, useMemo, useState } from 'react';
import { Play, Save } from 'lucide-react';
import type { Settings } from '@shared/schema';
import type { SeznamHlasu } from '@shared/hlas';
import { efektivniHlas } from '@shared/protokol';
import { api, ApiChyba } from '../../../api';
import type { PohledZarizeni } from '../../../lib/zarizeni';
import { useLive } from '../../../hooks/useLive';
import { useRole } from '../../../hooks/useRole';
import { Badge, Banner, Button, Card, Field, Select, Slider, Switch, useToast } from '../../../ui';

interface HlasZalozkaProps {
  pohled: PohledZarizeni;
  settings: Settings;
}

interface HlasDraft {
  hlas_vlastni: boolean;
  VOICE_ID: string;
  VOICE_SPEED: number;
}

function rychlostText(rychlost: number): string {
  return `${rychlost.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;
}

/** Hlas medvídka. Sestra může hlas vyzkoušet jen na zařízení ze svého oddělení; měnit ho smí správce. */
export function HlasZalozka({ pohled, settings }: HlasZalozkaProps) {
  const { device, navstevaId = null, spojeni } = pohled;
  const blokovano = useLive().spojeni !== 'pripojeno' || !!spojeni?.nepotvrzeno;
  const lzeZkusit = !blokovano && spojeni?.pripojeno && spojeni.stav === 'klid' && !spojeni.v_rozhovoru;
  const { spravce } = useRole();
  const toast = useToast();
  const [seznam, setSeznam] = useState<SeznamHlasu | null>(null);
  const [nazevZEndpointu, setNazevZEndpointu] = useState<string | null>(null);
  const [chybaSeznamu, setChybaSeznamu] = useState('');
  const [draft, setDraft] = useState<HlasDraft | null>(null);
  const [ukladam, setUkladam] = useState(false);
  const [zkousim, setZkousim] = useState(false);
  const [chyba, setChyba] = useState('');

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
  const formular: HlasDraft = draft ?? {
    hlas_vlastni: device.hlas_vlastni,
    VOICE_ID: device.VOICE_ID,
    VOICE_SPEED: device.VOICE_SPEED,
  };
  const zmeneno = Boolean(draft && (
    draft.hlas_vlastni !== device.hlas_vlastni ||
    draft.VOICE_ID !== device.VOICE_ID ||
    draft.VOICE_SPEED !== device.VOICE_SPEED
  ));
  const moznostiHlasu = useMemo(() => {
    const options = seznam?.hlasy.map((item) => ({ value: item.voice_id, label: item.jmeno })) ?? [];
    if (formular.VOICE_ID && !options.some((item) => item.value === formular.VOICE_ID)) {
      options.unshift({ value: formular.VOICE_ID, label: `Aktuální hlas (${formular.VOICE_ID})` });
    }
    return options;
  }, [seznam, formular.VOICE_ID]);

  async function ulozit() {
    if (!zmeneno || ukladam) return;
    setUkladam(true);
    setChyba('');
    const zmena = formular.hlas_vlastni
      ? { hlas_vlastni: true, VOICE_ID: formular.VOICE_ID, VOICE_SPEED: formular.VOICE_SPEED }
      : { hlas_vlastni: false };
    try {
      await api.ulozit(device.id, zmena, navstevaId);
      setDraft(null);
      toast.show({ tone: 'ok', text: `Hlas medvídka ${device.nazev} je uložený.` });
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Hlas se nepodařilo uložit.');
    } finally {
      setUkladam(false);
    }
  }

  async function zkusit() {
    if (zkousim) return;
    setZkousim(true);
    setChyba('');
    try {
      const result = await api.zkusitHlas(device.id, navstevaId);
      toast.show({ tone: result.ok ? 'ok' : 'warn', text: result.ok ? 'Medvídek přehrál zkušební větu.' : (result.zprava || 'Příkaz se nepodařilo potvrdit.') });
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Hlas se na medvídkovi nepodařilo vyzkoušet.');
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
                onChange={(value) => setDraft({ ...formular, hlas_vlastni: value })}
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
                    onChange={(value) => setDraft({ ...formular, VOICE_ID: value })}
                    disabled={!seznam?.klic || moznostiHlasu.length === 0}
                  />
                </Field>
                <Field
                  label="Rychlost řeči"
                  action={<output className="num font-medium">{rychlostText(formular.VOICE_SPEED)}</output>}
                >
                  <Slider
                    value={formular.VOICE_SPEED}
                    onChange={(value) => setDraft({ ...formular, VOICE_SPEED: value })}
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
            {zmeneno ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" icon={<Save className="h-4 w-4" />} loading={ukladam} onClick={() => void ulozit()}>Uložit hlas</Button>
                <Button disabled={ukladam} onClick={() => setDraft(null)}>Zahodit</Button>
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
          {!lzeZkusit ? <p className="text-sm text-text-muted">Hlas vyzkoušejte, až bude medvídek připojený a v klidu.</p> : null}
          {spravce && device.hlas_vlastni ? <Badge tone="accent">Vlastní hlas</Badge> : null}
        </div>
      </Card>
    </div>
  );
}
