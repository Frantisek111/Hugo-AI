import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { CekajiciMedvidek } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';
import { usePohledy } from '../hooks/usePohledy';
import { useUcet } from '../ucty/ucet';
import {
  cilParovani, duvodParovani, overitVyber, overitZadost, puvodniZaznam, stejnePripojeni, zadostParovani, ziveParovani,
  type CilParovani,
} from '../lib/parovani';
import { Banner, Button, Dialog, Field, Select, TextInput, useToast } from '../ui';

export interface ParovaniDialogProps {
  open: boolean;
  onClose: () => void;
  medvidek: CekajiciMedvidek | null;
}

type Udaje = Pick<CilParovani, 'nazev' | 'oddeleni' | 'umisteni'>;
type Chyby = Partial<Record<keyof Udaje | 'server', string>>;
const hodnoty = (cil: CilParovani | null, oddeleni: string[]): Udaje => ({
  nazev: cil?.nazev ?? '', oddeleni: cil && oddeleni.includes(cil.oddeleni) ? cil.oddeleni : '', umisteni: cil?.umisteni ?? '',
});

/** Stejné okno se otevírá ze seznamu v Nastavení i z upozornění na Přehledu. */
export function ParovaniDialog({ open, onClose, medvidek }: ParovaniDialogProps) {
  const { uzivatel, zamceno } = useUcet();
  if (!open || !medvidek || zamceno) return null;
  if (uzivatel?.role !== 'spravce' || uzivatel.musi_zmenit_heslo) {
    return (
      <Dialog open onClose={onClose} title="Spárovat medvídka" footer={<Button onClick={onClose}>Zavřít</Button>}>
        <p>Spárovat medvídka může jen přihlášený správce.</p>
      </Dialog>
    );
  }
  return <Zadost medvidek={medvidek} onClose={onClose} spravce={uzivatel.id} />;
}

function Zadost({ medvidek, onClose, spravce }: { medvidek: CekajiciMedvidek; onClose: () => void; spravce: string }) {
  const { snapshot, spojeni } = useLive();
  const { vse } = usePohledy();
  const toast = useToast();
  const cile = vse.map(cilParovani);
  const oddeleni = snapshot?.nastaveni.oddeleni ?? [];
  const [otevreno] = useState(() => ({ zadost: medvidek, spravce, puvodni: puvodniZaznam(cile, medvidek.mac) ?? null }));
  const { zadost, puvodni } = otevreno;
  const [cil, setCil] = useState<CilParovani | null>(puvodni);
  const [udaje, setUdaje] = useState(() => hodnoty(puvodni, oddeleni));
  const [krok, setKrok] = useState<'udaje' | 'kontrola' | 'odmitnout'>('udaje');
  const [chyby, setChyby] = useState<Chyby>({});
  const [busy, setBusy] = useState(false);
  const [zastaveno, zastavit] = useState('');
  const probiha = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => probiha.current?.abort(), []);
  const zameritChybu = useRef(false);
  const formular = useRef<HTMLFormElement>(null);
  const zpet = useRef<HTMLButtonElement>(null);
  const id = useId();
  const obnova = !!puvodni;
  const vymena = cil?.sparovany && !obnova;
  const cekajici = snapshot?.cekajiciNaParovani ?? [];
  const dostupne = cile.filter((c) => !duvodParovani(c, zadost.mac, cekajici));

  const zmena = !ziveParovani(snapshot, spojeni === 'pripojeno', spravce === otevreno.spravce)
    ? 'Chybí aktuální spojení s Centrem. Po obnovení otevřete žádost znovu.'
    : !stejnePripojeni(zadost, medvidek) ? 'Žádost se změnila. Otevřete ji znovu.'
    : overitZadost(zadost, cekajici)
      || overitVyber(cile, zadost.mac, cil, cekajici)
      || (udaje.oddeleni && !oddeleni.includes(udaje.oddeleni) ? 'Oddělení už není v nabídce. Otevřete žádost znovu.' : '');
  const blokace = zastaveno || zmena;

  // Ani po opětovném připojení nebo návratu stejného stavu neoživí staré potvrzení.
  useLayoutEffect(() => {
    if (zmena) zastavit(zmena);
  }, [zmena]);
  useLayoutEffect(() => {
    if (blokace || krok !== 'udaje') zpet.current?.focus();
    else if (zameritChybu.current && !busy) {
      zameritChybu.current = false;
      formular.current?.querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"][tabindex]')?.focus();
    }
  }, [blokace, krok, chyby, busy]);

  function vybrat(idCile: string) {
    const dalsi = idCile ? dostupne.find((c) => c.id === idCile) : null;
    if (dalsi === undefined) return zastavit('Záznam se mezitím změnil. Otevřete žádost znovu.');
    setCil(dalsi);
    setUdaje(hodnoty(dalsi, oddeleni));
    setChyby({});
  }

  function upravit(pole: keyof Udaje, hodnota: string) {
    setUdaje({ ...udaje, [pole]: hodnota });
    setChyby({ ...chyby, [pole]: undefined, server: undefined });
  }

  function zavrit() {
    if (!probiha.current) onClose();
  }

  async function potvrdit() {
    if (probiha.current || blokace) return;
    if (krok !== 'odmitnout') {
      const chybyPoli: Chyby = {};
      if (!udaje.nazev.trim()) chybyPoli.nazev = 'Zadejte název medvídka.';
      if (!udaje.oddeleni || !oddeleni.includes(udaje.oddeleni)) chybyPoli.oddeleni = 'Vyberte oddělení.';
      if (Object.keys(chybyPoli).length) {
        zameritChybu.current = true;
        return setChyby(chybyPoli);
      }
      if (cil && krok !== 'kontrola') {
        setChyby({});
        setKrok('kontrola');
        return;
      }
    }
    const rizeni = new AbortController();
    probiha.current = rizeni;
    const { signal } = rizeni;
    setBusy(true);
    setChyby({});
    try {
      if (krok === 'odmitnout') {
        await api.odmitnout(zadost.mac, zadost.od, signal);
        if (signal.aborted) return;
        toast.show({ tone: 'neutral', text: 'Centrum nebude žádost z této adresy nabízet 10 minut.' });
      } else {
        const d = await api.sparovat(zadostParovani(zadost, cil, udaje), cile.map((c) => c.id), signal);
        if (signal.aborted) return;
        toast.show(cil?.ceka === 'vratit'
          ? { tone: 'warn', text: 'Párování obnoveno. Před vydáním ověřte potvrzení smazání paměti.' }
          : { tone: 'ok', text: `Párování dokončeno. ${d.nazev} · ${d.oddeleni}.` });
      }
      onClose();
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof ApiChyba && e.status === 400 && e.data.pole && krok !== 'odmitnout'
        && Object.keys(e.data.pole).every((p) => ['nazev', 'oddeleni', 'umisteni'].includes(p))
        && Object.values(e.data.pole).every((v) => typeof v === 'string')) {
        zameritChybu.current = true;
        setKrok('udaje');
        setChyby({ ...e.data.pole, server: e.message });
      } else zastavit(e instanceof ApiChyba ? e.message : 'Požadavek se nezdařil. Zkontrolujte seznam medvídků.');
    } finally {
      probiha.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  const kontrola = krok === 'kontrola';
  const odmitani = krok === 'odmitnout';
  const potvrzeni = obnova ? 'Obnovit párování' : vymena ? 'Nahradit párování' : 'Spárovat medvídka';
  const titulek = odmitani ? 'Odmítnout žádost?' : kontrola ? potvrzeni + '?' : 'Spárovat medvídka';
  const akce = odmitani ? 'Odmítnout žádost' : kontrola ? potvrzeni
    : vymena ? 'Zkontrolovat výměnu' : obnova ? 'Zkontrolovat obnovení' : cil ? 'Zkontrolovat párování' : 'Spárovat';
  return (
    <Dialog
      open onClose={zavrit} title={titulek}
      description={kontrola && !blokace ? undefined : `MAC ${zadost.mac}`}
      footer={blokace && !busy ? <Button ref={zpet} onClick={zavrit}>Zavřít</Button> : (
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          {krok === 'udaje' && (
            <Button className="sm:mr-auto" variant="ghost" disabled={busy} onClick={() => { setChyby({}); setKrok('odmitnout'); }}>
              Odmítnout
            </Button>
          )}
          <Button ref={zpet} disabled={busy} onClick={() => {
            if (krok === 'udaje') zavrit();
            else { setKrok('udaje'); setChyby({}); }
          }}>{krok === 'udaje' ? 'Zrušit' : 'Zpět'}</Button>
          <Button key={krok} form={id} type="submit" variant={odmitani || (kontrola && vymena) ? 'danger' : 'primary'}
            onClick={(e) => { if (krok !== 'udaje' && e.detail > 1) e.preventDefault(); }}
            loading={busy} disabled={!!blokace || (!odmitani && !oddeleni.length)}>{akce}</Button>
        </div>
      )}
    >
      {blokace && !busy ? <Banner tone="warn">{blokace}</Banner> : (
        <form ref={formular} id={id} className="flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]"
          onSubmit={(e) => { e.preventDefault(); void potvrdit(); }}>
          {odmitani ? (
            <p>Centrum tuto žádost skryje na 10 minut. Stávající párování zůstane beze změny.</p>
          ) : kontrola && cil ? (
            <>
              <div className="space-y-1">
                <p className="font-semibold">{cil.nazev} · {cil.id}</p>
                <p>{[cil.oddeleni, cil.umisteni].filter(Boolean).join(', ') || 'Bez oddělení'}</p>
                {vymena && <p className="num">Původní MAC {cil.mac}</p>}
              </div>
              <div className="space-y-1 border-t border-border pt-3">
                <p className="font-medium">Po spárování</p>
                <p>{[udaje.nazev.trim(), udaje.oddeleni, udaje.umisteni.trim()].filter(Boolean).join(', ')}</p>
                <p className="num font-medium">{vymena ? 'Nová MAC' : 'MAC'} {zadost.mac}</p>
              </div>
              <Banner tone={vymena || cil.ceka ? 'warn' : 'info'}>
                {vymena ? 'Původní medvídek ztratí přístup k Centru. Smazání jeho paměti není potvrzené.'
                  : !obnova ? 'Zkontrolujte umístění a porovnejte adresu MAC se štítkem na medvídkovi.'
                  : cil.ceka ? 'Centrum znovu pošle pokyn ke smazání paměti. Před dalším vydáním počkejte na potvrzení.'
                  : 'Obnovíte spojení se stejným medvídkem. Původní přístup přestane platit.'}
              </Banner>
            </>
          ) : (
            <>
              <p className="-mt-3 text-sm text-text-muted">
                Firmware {zadost.fw || '—'} · IP {zadost.ip || '—'}{zadost.rssi ? ` · Signál ${zadost.rssi} dBm` : ''}
              </p>
              {puvodni ? (
                <p className="font-medium">Obnovení pro {puvodni.nazev} ({puvodni.id})</p>
              ) : dostupne.length > 0 && (
                <Field label="Záznam medvídka">
                  <Select zalomit value={cil?.id ?? ''} disabled={busy} onChange={vybrat}
                    options={dostupne.map((c) => ({ value: c.id, label: `${c.nazev} (${c.id})${c.sparovany ? ' – výměna' : ''}` }))}
                    placeholder="Vytvořit nový záznam" />
                </Field>
              )}
              {vymena && <p>Vyměníte medvídka s adresou MAC <span className="num font-medium">{cil.mac}</span>. Před potvrzením obě adresy zkontrolujte.</p>}
              <Field label="Název" error={chyby.nazev}>
                <TextInput value={udaje.nazev} onChange={(e) => upravit('nazev', e.target.value)} maxLength={60}
                  placeholder="Například Medvídek Bruno" disabled={busy} aria-required />
              </Field>
              <Field label="Oddělení" error={chyby.oddeleni}
                help={!oddeleni.length ? 'Nejdřív v Nastavení přidejte oddělení.' : undefined}>
                <Select zalomit value={udaje.oddeleni} onChange={(o) => upravit('oddeleni', o)}
                  options={oddeleni.map((o) => ({ value: o, label: o }))} disabled={busy || !oddeleni.length} placeholder="Vyberte oddělení" />
              </Field>
              <Field label="Místnost (nepovinné)" error={chyby.umisteni}>
                <TextInput value={udaje.umisteni} onChange={(e) => upravit('umisteni', e.target.value)} maxLength={80} disabled={busy} />
              </Field>
              {udaje.oddeleni && !cil?.sparovany && (
                <p className="border-t border-border pt-3">
                  {cil ? `Záznam ${cil.id}` : 'Nový záznam'} · <span className="font-medium">{udaje.oddeleni}</span>
                </p>
              )}
            </>
          )}
          {chyby.server && <p role="alert" tabIndex={-1} className="font-medium text-danger-ink">{chyby.server}</p>}
        </form>
      )}
    </Dialog>
  );
}
