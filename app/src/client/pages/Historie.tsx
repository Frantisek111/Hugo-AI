import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, History, RefreshCw } from 'lucide-react';
import type { HistoryEntry } from '@shared/schema';
import { fieldByKey } from '@shared/fields';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';
import { Banner, Button, Card, EmptyState, PageHeader, Select } from '../ui';
import { datumCas, denKlic, dlouheDatum, jenCas } from '../lib/format';

function nazevPole(pole: string): string {
  return fieldByKey(pole)?.stitek ?? pole;
}

function Hodnota({ text }: { text: string }) {
  if (text === '') return <span className="italic text-text-muted">prázdné</span>;
  return <span className="break-words font-semibold">{text}</span>;
}

export default function Historie() {
  const { snapshot } = useLive();
  const [filtr, setFiltr] = useState('');
  const [zaznamy, setZaznamy] = useState<HistoryEntry[] | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [nacitam, setNacitam] = useState(false);

  const nacist = useCallback(async () => {
    setNacitam(true);
    try {
      setZaznamy(await api.historie(filtr || undefined));
      setChyba(null);
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Historii se nepodařilo načíst.');
    } finally {
      setNacitam(false);
    }
  }, [filtr]);

  useEffect(() => {
    void nacist();
  }, [nacist]);

  // Živě: když se změní zařízení nebo nastavení (z UI nebo ručně v souboru), historie se po chvíli načte znovu.
  // Pole, která se mění průběžně sama (stav, aktivita, baterie, poslední aktivita), se nepočítají, ať se seznam neobnovuje zbytečně.
  const podpis = useMemo(() => {
    if (!snapshot) return '';
    const bezDema = snapshot.zarizeni.map(({ stav: _s, aktivita: _a, baterie: _b, posledni_aktivita: _p, ...ostatni }) => ostatni);
    return JSON.stringify([bezDema, snapshot.nastaveni]);
  }, [snapshot]);
  useEffect(() => {
    if (!podpis) return;
    const t = window.setTimeout(() => void nacist(), 600);
    return () => window.clearTimeout(t);
  }, [podpis, nacist]);

  // Po návratu na kartu prohlížeče se historie obnoví, aby byly vidět změny z jiných obrazovek.
  useEffect(() => {
    const onFocus = () => void nacist();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [nacist]);

  const nazvyZarizeni = useMemo(() => new Map((snapshot?.zarizeni ?? []).map((d) => [d.id, d.nazev])), [snapshot?.zarizeni]);

  const moznosti = [
    ...(snapshot?.zarizeni ?? []).map((d) => ({ value: d.id, label: `${d.nazev} (${d.id})` })),
    { value: 'nastaveni', label: 'Globální nastavení' },
  ];

  const dny = useMemo(() => {
    const out: { klic: string; iso: string; polozky: HistoryEntry[] }[] = [];
    for (const z of zaznamy ?? []) {
      const k = denKlic(z.cas);
      const posledni = out[out.length - 1];
      if (posledni && posledni.klic === k) posledni.polozky.push(z);
      else out.push({ klic: k, iso: z.cas, polozky: [z] });
    }
    return out;
  }, [zaznamy]);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Historie změn"
        description="Každá změna provedená v aplikaci: kdy, u kterého medvídka a co se změnilo. Hesla a klíče se nikdy nezobrazují."
        actions={
          <Button icon={<RefreshCw className={nacitam ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />} onClick={() => void nacist()}>
            Obnovit
          </Button>
        }
      />

      <div className="max-w-md">
        <Select ariaLabel="Zobrazit změny jen u" value={filtr} onChange={setFiltr} options={moznosti} placeholder="Všechna zařízení" />
      </div>

      {chyba ? <Banner tone="danger" title="Historie se nenačetla">{chyba}</Banner> : null}

      {zaznamy == null && !chyba ? (
        <p role="status" className="text-text-muted">Načítám historii…</p>
      ) : zaznamy && zaznamy.length === 0 ? (
        <EmptyState
          icon={<History className="h-6 w-6" />}
          title="Zatím žádné změny"
          text={filtr ? 'U tohoto zařízení zatím nikdo nic neměnil.' : 'Jakmile něco upravíte v aplikaci, objeví se to tady.'}
          action={filtr ? <Button onClick={() => setFiltr('')}>Zobrazit všechna zařízení</Button> : undefined}
        />
      ) : (
        <div className="flex flex-col gap-8">
          {dny.map((den) => (
            <section key={den.klic} aria-labelledby={`den-${den.klic}`} className="flex flex-col gap-3">
              <h2 id={`den-${den.klic}`} className="text-lg first-letter:uppercase">{dlouheDatum(den.iso)}</h2>
              <Card as="ol" padding="none" className="divide-y divide-border">
                {den.polozky.map((z, i) => (
                  <li key={`${z.cas}-${i}`} className="flex flex-wrap items-baseline gap-x-5 gap-y-1 px-5 py-3.5">
                    <time dateTime={z.cas} title={datumCas(z.cas)} className="w-20 shrink-0 text-sm tabular-nums text-text-muted">
                      {jenCas(z.cas)}
                    </time>
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="text-sm text-text-muted">
                        {z.zarizeni === 'nastaveni' ? 'Globální nastavení' : (nazvyZarizeni.get(z.zarizeni) ?? z.zarizeni)}
                      </p>
                      <p>
                        <span className="font-semibold">{nazevPole(z.pole)}</span>
                      </p>
                    </div>
                    <p className="flex min-w-0 basis-72 flex-wrap items-center gap-2">
                      <Hodnota text={z.stara} />
                      <ArrowRight className="h-4 w-4 shrink-0 text-text-muted" aria-label="změněno na" role="img" />
                      <Hodnota text={z.nova} />
                    </p>
                  </li>
                ))}
              </Card>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
