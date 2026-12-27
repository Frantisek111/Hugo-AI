import { useEffect, useId, useRef, useState } from 'react';
import { QrCode } from 'lucide-react';
import type { AktivaceRodice, UcetRodiceSestra } from '@shared/domov';
import { kodProCteni } from '@shared/rodic';
import { api } from '../../api';
import { Button, Dialog, Field, Select, TextInput, useToast } from '../../ui';
import { popisUctu, pristupRodicu } from './model';
import { useZapis, type OknoDomova } from './useDomov';

const datum = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' });
const vyprsi = (doKdy: string) => datum.format(new Date(doKdy));

export function NovyUcet({ oddeleni, vytvoreno, stav, overeno, obnovit, zavrit }: OknoDomova & {
  oddeleni: string[];
  vytvoreno: (u: UcetRodiceSestra) => void;
}) {
  const id = useId();
  const [jmeno, setJmeno] = useState('');
  const [dite, setDite] = useState('');
  const [vyber, setVyber] = useState(oddeleni.length === 1 ? oddeleni[0] : '');
  const [overit, setOverit] = useState(false);
  const [shoda, setShoda] = useState(false);
  const { ukladam, chyba, provest } = useZapis(obnovit);
  const dostupne = overeno && pristupRodicu(stav.pristup);
  const platne = oddeleni.includes(vyber);
  const stejne = stav.ucty.some((u) => u.oddeleni === vyber && u.jmeno.localeCompare(jmeno.trim(), 'cs', { sensitivity: 'accent' }) === 0
    && u.dite.localeCompare(dite.trim(), 'cs', { sensitivity: 'accent' }) === 0);
  return (
    <Dialog open title="Nový účet rodiče" description="Účet slouží k zápůjčkám domů. Pro každé dítě založte vlastní účet."
      onClose={() => { if (!ukladam) zavrit(); }}
      footer={<>
        <Button onClick={zavrit} disabled={ukladam}>Zrušit</Button>
        <Button type="submit" form={id} loading={ukladam} disabled={!dostupne || (stejne && !shoda)} variant="primary">Vytvořit účet</Button>
      </>}>
      <form className="flex flex-col gap-4" autoComplete="off" noValidate id={id} onSubmit={(e) => {
        e.preventDefault();
        setOverit(true);
        if (!dostupne || !platne || !jmeno.trim() || !dite.trim() || (stejne && !shoda)) return;
        void provest((signal) => api.domov.vytvorit({ jmeno: jmeno.trim(), dite: dite.trim(), oddeleni: vyber }, signal), vytvoreno);
      }}>
        <Field label="Jméno a příjmení rodiče" error={overit && !jmeno.trim() ? 'Zadejte jméno rodiče.' : undefined}>
          <TextInput autoFocus required autoComplete="off" maxLength={60} value={jmeno} onChange={(e) => { setShoda(false); setJmeno(e.target.value); }} disabled={ukladam} />
        </Field>
        <Field label="Křestní jméno dítěte" error={overit && !dite.trim() ? 'Zadejte křestní jméno dítěte.' : undefined}>
          <TextInput required autoComplete="off" maxLength={40} value={dite} onChange={(e) => { setShoda(false); setDite(e.target.value); }} disabled={ukladam} />
        </Field>
        <Field label="Oddělení" error={(overit || vyber) && !platne ? 'Vyberte oddělení.' : undefined}>
          <Select value={platne ? vyber : ''} onChange={(o) => { setShoda(false); setVyber(o); }} options={oddeleni.map((o) => ({ value: o, label: o }))}
            placeholder="Vyberte oddělení" disabled={ukladam || (platne && oddeleni.length === 1)} />
        </Field>
        {stejne && <div>
          <p role="alert">Na tomto oddělení už je účet se stejnými jmény. Nejdřív ho zkontrolujte v přehledu.</p>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-accent" checked={shoda}
              onChange={(e) => setShoda(e.target.checked)} disabled={ukladam} /> Jde o jinou rodinu.
          </label>
        </div>}
        {!dostupne && <p role="alert">Přístup pro rodiče není dostupný. Počkejte na obnovení spojení.</p>}
        {chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
      </form>
    </Dialog>
  );
}

function KodTelefonu({ data }: { data: AktivaceRodice }) {
  const [qr, setQr] = useState<string>();
  useEffect(() => {
    let ceka = true;
    void import('qrcode').then(({ default: QRCode }) =>
      QRCode.toString(JSON.stringify(data.qr), { type: 'svg', margin: 4 }),
    ).then((svg) => {
      if (ceka) setQr('data:image/svg+xml,' + encodeURIComponent(svg));
    }).catch(() => { if (ceka) setQr(''); });
    return () => { ceka = false; };
  }, [data]);

  return (
    <div className="flex flex-col gap-3">
      <p>V aplikaci Nebojím se rodič otevře „Můj Hugo“. V části „Hugo domů“ načte aktivační kód. Před volbou šestimístného PINu porovnejte adresu s telefonem.</p>
      {qr && <img className="mx-auto w-48 max-w-full" alt="Aktivační QR kód pro telefon rodiče" src={qr} />}
      {qr === '' && <p role="alert">QR kód se nepodařilo zobrazit. Kód lze zadat ručně.</p>}
      <div className="text-center">
        <p className="num text-2xl font-semibold tracking-wider" aria-label="Aktivační kód">{kodProCteni(data.kod)}</p>
        <p className="mt-2 text-sm text-text-muted">Adresa centra</p>
        <p className="font-medium [overflow-wrap:anywhere]" dir="ltr">{data.qr.url}</p>
      </div>
      <p className="text-sm text-text-muted">Platí jednou do {vyprsi(data.vyprsi)}. Po zavření okna už tento kód neuvidíte.</p>
    </div>
  );
}

type Akce = 'novy' | 'odhlasit' | 'smazat';

export function SpravaUctu({ ucet, potvrdit, stav, overeno, obnovit, zavrit }: OknoDomova & {
  ucet: UcetRodiceSestra;
  potvrdit: (u: UcetRodiceSestra) => void;
}) {
  const [kod, setKod] = useState<AktivaceRodice>();
  const [akce, setAkce] = useState<Akce>();
  const { chyba, ukladam, provest } = useZapis(obnovit);
  const toast = useToast();
  const zpet = useRef<HTMLButtonElement>(null);
  const ted = stav.ucty.find((u) => u.id === ucet.id);
  const zmena = ted?.revize !== (kod?.revize ?? ucet.revize);
  const aktivni = Boolean(ucet.pripojen || ucet.aktivace_do);
  const dostupne = overeno && pristupRodicu(stav.pristup);
  const platny = kod && !zmena && dostupne && ted?.aktivace_do === kod.vyprsi;
  const novyKod = ucet.pripojen ? 'Nový telefon' : ucet.aktivace_do ? 'Nový kód' : 'Vystavit kód';
  const odhlasit = ucet.pripojen ? 'Odhlásit telefon' : 'Zrušit kód';

  useEffect(() => {
    if (!kod || platny) return;
    if (ted?.pripojen && dostupne && !ted.zamceno_do) {
      toast.show({ tone: 'ok', text: 'Účet má aktivní telefon. Ověřte ho s rodičem.' });
    }
    zavrit();
  }, [kod, platny, ted?.pripojen, ted?.zamceno_do, dostupne, toast, zavrit]);
  useEffect(() => {
    if (akce || platny || zmena) zpet.current?.focus();
  }, [akce, platny, zmena]);
  useEffect(() => {
    // Kód nesmí přežít odchod od sdíleného počítače ani zůstat v historii stránky.
    const skryt = () => { if (document.hidden) zavrit(); };
    document.addEventListener('visibilitychange', skryt);
    window.addEventListener('pagehide', zavrit);
    const lhuta = kod && window.setTimeout(zavrit, Math.min(300_000, Math.max(0, Date.parse(kod.vyprsi) - Date.now())));
    return () => {
      if (lhuta) clearTimeout(lhuta);
      document.removeEventListener('visibilitychange', skryt);
      window.removeEventListener('pagehide', zavrit);
    };
  }, [kod, zavrit]);

  function provestAkci(co: Akce) {
    if (!overeno || zmena || ukladam) return;
    if (co === 'novy') {
      if (!dostupne) return;
      void provest((signal) => api.domov.aktivace(ucet, signal), (data) => {
        potvrdit({ ...ucet, revize: data.revize, pripojen: false, aktivace_do: data.vyprsi });
        setAkce(undefined);
        if (document.hidden) zavrit();
        else setKod(data);
      });
    } else {
      const zapis = co === 'smazat' ? api.domov.smazat : api.domov.odhlasit;
      void provest((signal) => zapis(ucet, signal), () => {
        toast.show({ tone: 'ok', text: co === 'smazat' ? 'Účet rodiče je smazaný.' : ucet.pripojen ? 'Telefon je odhlášený.' : 'Kód už neplatí.' });
        zavrit();
        obnovit();
      });
    }
  }

  const zprava = akce === 'smazat' ? 'Účet včetně zpráv rodiny se trvale smaže. Telefon ztratí přístup.'
    : akce === 'novy' ? ucet.pripojen ? 'Původní telefon ihned ztratí přístup. Nový telefon musí rodič aktivovat kódem.' : 'Původní kód přestane fungovat.'
    : ucet.pripojen ? 'Rodič ztratí přístup k účtu a zprávám, dokud telefon znovu neaktivuje.' : 'Vystaveným kódem už nepůjde telefon aktivovat.';
  const nazev = akce === 'smazat' ? 'Smazat účet' : akce === 'novy' ? 'Vystavit nový kód' : odhlasit;
  const zpetDoMenu = () => { if (akce && !zmena) setAkce(undefined); else zavrit(); };
  return (
    <Dialog open title={platny ? 'Aktivační kód' : akce && !zmena ? nazev + '?' : 'Účet rodiče'}
      description={popisUctu(ucet, stav)}
      onClose={() => { if (!ukladam) zpetDoMenu(); }}
      footer={<>
        <Button ref={zpet} disabled={ukladam} onClick={zpetDoMenu}>{akce && !zmena ? 'Zrušit' : 'Zavřít'}</Button>
        {akce && !zmena && <Button variant={akce === 'novy' ? 'primary' : 'danger'} loading={ukladam}
          disabled={!overeno || (akce === 'novy' && !dostupne)} onClick={() => provestAkci(akce)}>{nazev}</Button>}
      </>}>
      {zmena ? <p role="status">{kod ? 'Ověřuji stav telefonu…' : 'Účet se mezitím změnil. Zkontrolujte aktuální údaje v přehledu.'}</p>
        : platny ? <KodTelefonu data={kod} />
        : akce ? <p>{zprava}{ucet.zarizeni && ' Zápůjčka tím neskončí.'}</p>
        : <>
          <p>{ted?.zamceno_do ? 'Telefon je po chybném PINu zamčený do ' + vyprsi(ted.zamceno_do) + '.'
            : ucet.pripojen ? 'Telefon rodiče je aktivní.' : ucet.aktivace_do ? 'Rodič může použít vydaný kód do ' + vyprsi(ucet.aktivace_do) + '.' : 'Po ověření totožnosti ukažte kód jen rodiči dítěte.'}</p>
          <div className="flex flex-wrap gap-3">
            <Button icon={<QrCode className="h-4 w-4" aria-hidden />} variant={aktivni ? 'secondary' : 'primary'}
              loading={ukladam} disabled={!dostupne} onClick={() => aktivni ? setAkce('novy') : provestAkci('novy')}>{novyKod}</Button>
            {aktivni && <Button disabled={!overeno || ukladam} onClick={() => setAkce('odhlasit')}>{odhlasit}</Button>}
          </div>
          <div className="border-t border-border pt-3">
            {ucet.zarizeni ? <p className="text-text-muted">Účet lze smazat až po vrácení medvídka.</p>
              : <Button variant="ghost" className="text-danger-ink" disabled={!overeno || ukladam} onClick={() => setAkce('smazat')}>Smazat účet</Button>}
          </div>
        </>}
      {!dostupne && !zmena && <p role="alert">Vystavení kódu není momentálně dostupné.</p>}
      {chyba && <p className="text-danger-ink" role="alert">{chyba}</p>}
    </Dialog>
  );
}
