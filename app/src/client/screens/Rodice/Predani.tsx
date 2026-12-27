import { useState } from 'react';
import type { CilZapujcky, UcetRodiceSestra, Zapujcka } from '@shared/domov';
import { api } from '../../api';
import { usePohledy } from '../../hooks/usePohledy';
import { Button, Dialog, Field, Select, TextInput, useToast } from '../../ui';
import { Kontrola } from './Kontrola';
import { ceskyDen, popisUctu, pristupRodicu, proRodinu, stejnaRodina } from './model';
import { type OknoDomova, useZapis } from './useDomov';

/** Identita účtu i původní zápůjčky se předává z řádku, ne z poslední aktualizace na pozadí. */
export function Predani({ ucet, zapujcka, stav, overeno, obnovit, zavrit, kontrola }: OknoDomova & {
  ucet: UcetRodiceSestra;
  zapujcka?: Zapujcka;
}) {
  const { pohledy } = usePohledy();
  const volni = proRodinu(pohledy, ucet.oddeleni, stav);
  const [cil, setCil] = useState<CilZapujcky & { id: string }>();
  const id = cil?.id ?? '';
  const [den, setDen] = useState(stav.vychoziDo);
  const [prevzato, setPrevzato] = useState(false);
  const toast = useToast();
  const { provest, chyba, nejiste, ukladam } = useZapis(obnovit);
  const ucetTed = stav.ucty.find((u) => u.id === ucet.id);
  const pujceny = ucet.zarizeni ? stav.zapujcky[ucet.zarizeni] : undefined;
  const aktualni = pohledy.find((p) => p.device.id === id)?.device;
  const jinyCil = cil && (aktualni?.mac !== cil.mac || aktualni.oddeleni !== cil.oddeleni);
  const vybrany = !jinyCil && volni.find((p) => p.device.id === id);
  const nesouhlasi = !stejnaRodina(ucet, ucetTed) || ucetTed?.revize !== ucet.revize
    || (zapujcka && (pujceny?.od !== zapujcka.od || pujceny.ucet !== ucet.id || pujceny.do !== zapujcka.do));

  if (nejiste) return <Kontrola text={nejiste} kontrola={kontrola} />;
  if (!ukladam && nesouhlasi) return <Kontrola zmena kontrola={kontrola}
    text="Účet nebo zápůjčka se mezitím změnily. Zkontrolujte aktuální údaje v přehledu." />;
  if (!ukladam && jinyCil) return <Kontrola zmena kontrola={kontrola}
    text="Párování nebo oddělení se mezitím změnilo. Zkontrolujte medvídka a vyberte ho znovu." />;
  const duvod = !overeno ? 'Stav se nepodařilo ověřit. Počkejte na obnovení spojení s Centrem.'
    : zapujcka ? !pujceny?.online ? 'Připojte medvídka k Centru. Bez potvrzení o smazání paměti zůstane zapůjčený.'
      : !pujceny.pripraven ? 'Počkejte, až bude medvídek v klidu.' : ''
    : !pristupRodicu(stav.pristup) ? 'Přístup pro rodiče není dostupný. Počkejte na obnovení spojení.'
    : !ucetTed?.pripojen ? 'Rodič musí nejdřív aktivovat telefon.'
    : ucetTed.zamceno_do ? 'Telefon je dočasně zamčený. Počkejte, až se rodič znovu přihlásí.'
    : !volni.length ? 'Na tomto oddělení není žádný volný medvídek v klidu.'
    : id && !vybrany ? 'Vybraný medvídek už není dostupný. Vyberte jiného.' : '';
  const chybaDne = !den || den < stav.dnes || den.length !== 10 ? 'Zadejte dnešní nebo pozdější datum.' : '';
  const povoleno = !duvod && (zapujcka ? prevzato : vybrany && !chybaDne);

  function hotovo() {
    toast.show({ tone: 'ok', text: zapujcka ? 'Medvídek je zpátky na oddělení.' : 'Zápůjčka je potvrzená. Před předáním ověřte spojení na telefonu rodiče.' });
    zavrit();
    obnovit();
  }

  function potvrdit() {
    if (!povoleno || ukladam) return;
    if (zapujcka && ucet.zarizeni) {
      const zarizeni = ucet.zarizeni;
      void provest((signal) => api.domov.vratit(zarizeni, zapujcka, signal), hotovo);
    } else if (cil && vybrany && !ucet.zarizeni) {
      void provest((signal) => api.domov.pujcit(cil, ucet, den, signal), hotovo);
    }
  }

  return (
    <Dialog open title={zapujcka ? 'Vrácení medvídka' : 'Půjčit medvídka domů'}
      description={popisUctu(ucet, stav)} onClose={() => { if (!ukladam) zavrit(); }}
      footer={<>
        <Button onClick={zavrit} autoFocus disabled={ukladam}>Zrušit</Button>
        <Button variant="primary" loading={ukladam} disabled={!povoleno} onClick={potvrdit}>
          {zapujcka ? 'Potvrdit vrácení' : 'Potvrdit zápůjčku'}
        </Button>
      </>}>
      {zapujcka ? (
        <div className="flex flex-col gap-3 [overflow-wrap:anywhere]">
          <div>
            <p className="font-semibold">{zapujcka.nazev}</p>
            <p className="text-text-muted">Termín vrácení {ceskyDen(zapujcka.den)}</p>
          </div>
          <p>Centrum vymaže paměť medvídka a ukončí jeho ovládání z telefonu. Zprávy zůstanou v účtu rodiče.</p>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-accent" checked={prevzato}
              disabled={ukladam || Boolean(nesouhlasi)} onChange={(e) => setPrevzato(e.target.checked)} />
            Mám medvídka zpět na oddělení.
          </label>
        </div>
      ) : (
        <>
          <Field label="Medvídek">
            <Select value={vybrany ? id : ''} disabled={ukladam || !volni.length || Boolean(nesouhlasi)}
              options={volni.map(({ device: d }) => ({ value: d.id, label: [d.nazev, d.umisteni, d.id].filter(Boolean).join(' · ') }))}
              placeholder="Vyberte medvídka" onChange={(volba) => {
                const d = volni.find((p) => p.device.id === volba)?.device;
                setCil(d && { id: d.id, mac: d.mac, oddeleni: d.oddeleni });
              }} />
          </Field>
          <Field label="Vrátit do" error={chybaDne}>
            <TextInput className="min-w-0" type="date" lang="cs" min={stav.dnes} value={den} disabled={ukladam} onChange={(e) => setDen(e.target.value)} />
          </Field>
          {vybrany && <p className="font-medium [overflow-wrap:anywhere]">
            {vybrany.device.nazev} · {id}{!chybaDne && <> · vrátit do <time dateTime={den}>{ceskyDen(den)}</time></>}
          </p>}
          <p className="text-sm text-text-muted">Počkejte na potvrzení zápůjčky. I po uplynutí termínu bude potřeba medvídka vrátit na oddělení.</p>
        </>
      )}
      {ukladam ? <p role="status">Čekáme, až medvídek potvrdí smazání paměti…</p>
        : (duvod || chyba) && <p role="alert" className="text-danger-ink">{duvod || chyba}</p>}
    </Dialog>
  );
}
