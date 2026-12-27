import { useEffect, useRef, useState } from 'react';
import { QrCode } from 'lucide-react';
import { kodProCteni, type PozvankaRodice } from '@shared/rodic';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../../api';
import { diteSVekem } from '../../components/vydat/model';
import { useCekarna } from '../../hooks/useCekajiciNavstevy';
import { useLive } from '../../hooks/useLive';
import { Button, Dialog, type ButtonVariant } from '../../ui';
import { usePredaniKodu } from '../../ui/predaniKodu';
import { vysetreniText } from './model';

const formatVyprsi = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' });

/** Platnost kódu, který rodič ještě může použít; jinak null. */
export function platnyKodDo(rodic: Navsteva['rodic'], ted: number = Date.now()): string | null {
  const platnaDo = rodic?.vyprsi;
  return rodic?.pozvan && platnaDo && Date.parse(platnaDo) > ted ? platnaDo : null;
}

export interface PozvatRodiceProps {
  navsteva: Navsteva;
  variant?: ButtonVariant;
  className?: string;
  ukazatPlatnost?: boolean;
}

/** Kód nemá přežít změnu návštěvy ani v panelu, který zůstává u stejného medvídka. */
export function PozvatRodice(props: PozvatRodiceProps) {
  return <Pozvanka key={props.navsteva.id} {...props} />;
}

type Zamer = 'obnovit' | 'odebrat';

function Pozvanka({ navsteva, variant, className, ukazatPlatnost }: PozvatRodiceProps) {
  const { spojeni } = useLive();
  const { obnovit, chyba: chybaCekarny, cekajici } = useCekarna();
  // Živý snímek nese vydané návštěvy. U čekajících potřebujeme i úspěšné načtení čekárny.
  const nelzeOverit = navsteva.stav === 'ceka' && (Boolean(chybaCekarny) || !cekajici?.some((n) => n.id === navsteva.id));
  const dostupne = spojeni === 'pripojeno' && !nelzeOverit;
  // undefined = zavřeno, null = žádná platná pozvánka. Otevřený dialog nepřebírá cizí revizi.
  const [revize, setRevize] = useState<string | null>();
  const otevreno = revize !== undefined;
  const [potvrdit, setPotvrdit] = useState<Zamer | null>(null);
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  const [nejiste, setNejiste] = useState('');
  const [predZmenou, setPredZmenou] = useState<string | null>();
  const [oznameni, setOznameni] = useState('');
  const [pozvanka, setPozvanka] = useState<PozvankaRodice | null>(null);
  const [qr, setQr] = useState('');
  const dotaz = useRef<AbortController>();
  const platnost = platnyKodDo(navsteva.rodic);
  const aktualni = platnost ? navsteva.rodic?.revize ?? null : null;
  // U vydaného medvídka může zpráva s novou revizí dorazit až po odpovědi na zápis.
  // Kód nesmí probliknout, dokud se odpověď a živý stav neshodují.
  const cekame = otevreno && predZmenou !== undefined && predZmenou === aktualni && revize !== aktualni;
  const zmena = otevreno && !busy && !cekame && (revize !== aktualni || Boolean(platnost && !aktualni));

  function zavrit() {
    dotaz.current?.abort();
    dotaz.current = undefined;
    setBusy(false);
    setRevize(undefined);
    setPredZmenou(undefined);
    setNejiste('');
    setPotvrdit(null);
    setPozvanka(null);
    setQr('');
  }

  usePredaniKodu(otevreno && !busy, zavrit);

  useEffect(() => {
    if (!otevreno) return;
    const skryt = () => { if (document.hidden) zavrit(); };
    document.addEventListener('visibilitychange', skryt);
    window.addEventListener('pagehide', zavrit);
    return () => {
      dotaz.current?.abort();
      dotaz.current = undefined;
      document.removeEventListener('visibilitychange', skryt);
      window.removeEventListener('pagehide', zavrit);
    };
  }, [otevreno]);

  useEffect(() => {
    if (!otevreno || predZmenou === undefined) return;
    if (!cekame) {
      setPredZmenou(undefined);
      return;
    }
    const casovac = window.setTimeout(() => setPredZmenou(undefined), 8_000);
    return () => window.clearTimeout(casovac);
  }, [otevreno, predZmenou, cekame]);

  useEffect(() => {
    const konec = pozvanka?.vyprsi ?? platnost;
    if (!otevreno || !konec || busy || nejiste) return;
    const zbyva = Math.max(0, Date.parse(konec) - Date.now());
    const casovac = window.setTimeout(() => {
      if (!pozvanka) return zavrit();
      // Po vypršení kódu nesmí rodič uvidět čekárnu za oknem.
      setPozvanka(null);
      setQr('');
      setPotvrdit(null);
      setNejiste('Kód je skrytý. Otočte obrazovku zpět k personálu a okno zavřete.');
    }, pozvanka ? Math.min(300_000, zbyva) : zbyva);
    return () => window.clearTimeout(casovac);
  }, [otevreno, platnost, pozvanka, busy, nejiste]);

  useEffect(() => {
    if (!otevreno || (dostupne && !zmena)) return;
    if (dotaz.current) setNejiste('Spojení se přerušilo. Před předáním kódu zkontrolujte přístup rodiče v přehledu návštěv.');
    dotaz.current?.abort();
    setPredZmenou(undefined);
    dotaz.current = undefined;
    setBusy(false);
    setPotvrdit(null);
    setPozvanka(null);
    setQr('');
    setOznameni('');
    setChyba('');
  }, [otevreno, dostupne, zmena]);

  useEffect(() => {
    if (!pozvanka || zmena || !dostupne || cekame || nejiste) return;
    let aktivni = true;
    void import('qrcode').then(({ default: QRCode }) =>
      QRCode.toString(JSON.stringify(pozvanka.qr), { type: 'svg', margin: 4 }),
    ).then((svg) => {
      if (aktivni) setQr('data:image/svg+xml,' + encodeURIComponent(svg));
    }).catch(() => {
      if (aktivni) setChyba('QR kód se nepodařilo vytvořit. Rodič může zadat kód ručně.');
    });
    return () => { aktivni = false; };
  }, [pozvanka, zmena, dostupne, cekame, nejiste]);

  async function provest(akce: Zamer, puvodni: string | null) {
    if (!dostupne || cekame || nejiste || zmena || document.hidden || dotaz.current || (akce === 'odebrat' && !puvodni)) return;
    const radic = new AbortController();
    dotaz.current = radic;
    setBusy(true);
    setChyba('');
    setOznameni('');
    setQr('');
    setPozvanka(null);
    try {
      if (akce === 'odebrat' && puvodni) {
        await api.navstevy.zneplatnit(navsteva.id, puvodni, radic.signal);
        if (dotaz.current !== radic || radic.signal.aborted || document.hidden) return;
        setPredZmenou(puvodni);
        setRevize(null);
        setOznameni('Přístup rodiče skončil. Původní kód už neplatí.');
        if (navsteva.stav === 'ceka') obnovit();
      } else {
        const data = await api.navstevy.pozvat(navsteva.id, puvodni, radic.signal);
        if (dotaz.current !== radic || radic.signal.aborted || document.hidden) return;
        setPredZmenou(puvodni);
        setRevize(data.revize);
        setPozvanka(data);
        // Opožděná odpověď nesmí přepsat mezitím změněnou pozvánku v čekárně.
        if (navsteva.stav === 'ceka') obnovit();
      }
    } catch (error) {
      if (dotaz.current !== radic || radic.signal.aborted || document.hidden) return;
      if (error instanceof ApiChyba && error.status !== 0) setChyba(error.message);
      else setNejiste(error instanceof ApiChyba ? error.message : 'Změnu se nepodařilo ověřit. Zkontrolujte přístup rodiče v přehledu návštěv.');
      obnovit();
    } finally {
      if (dotaz.current === radic) {
        dotaz.current = undefined;
        setPotvrdit(null);
        setBusy(false);
      }
    }
  }

  function otevrit() {
    setChyba('');
    setOznameni('');
    setRevize(aktualni);
    if (!platnost) void provest('obnovit', null);
    else obnovit();
  }

  const pristup = dostupne && !zmena && !cekame && !nejiste;
  const rozhodnuti = pristup && potvrdit && revize;
  return (
    <>
      <Button variant={variant} className={className} aria-haspopup="dialog" disabled={!dostupne}
        icon={<QrCode className="h-4 w-4" aria-hidden />} onClick={otevrit}>Pozvat rodiče</Button>
      {ukazatPlatnost && platnost && dostupne && <span className="text-sm text-text-muted">
        Kód platí do <time dateTime={platnost} className="num">{formatVyprsi.format(new Date(platnost))}</time>
      </span>}
      <Dialog skrytPozadi open={otevreno} onClose={zavrit} title="Pozvat rodiče" size="sm"
        description={diteSVekem(navsteva.dite_jmeno, navsteva.dite_vek) + ' · ' + vysetreniText(navsteva)}
        footer={rozhodnuti ? <>
          <Button key="ponechat" autoFocus disabled={busy} onClick={() => setPotvrdit(null)}>Ponechat přístup</Button>
          <Button variant="danger" loading={busy} onClick={() => void provest(potvrdit, revize)}>
            {potvrdit === 'odebrat' ? 'Odebrat přístup' : 'Nahradit kód'}
          </Button>
        </> : <>
          <Button key={pristup ? 'zavrit' : 'overit'} autoFocus={!pristup} onClick={zavrit}>Zavřít</Button>
          {pristup && revize && <Button disabled={busy} onClick={() => setPotvrdit('odebrat')}>Zneplatnit</Button>}
          {pristup && <Button variant="primary" loading={busy}
            onClick={() => revize ? setPotvrdit('obnovit') : void provest('obnovit', null)}>
            {revize ? 'Nový kód' : 'Vytvořit kód'}
          </Button>}
        </>}
      >
        {spojeni !== 'pripojeno' ? <p role="alert">Spojení s Centrem se přerušilo. Ověřte přístup po opětovném připojení.</p>
          : nelzeOverit ? <div role="alert" className="flex flex-col items-start gap-2">
            Čekající návštěvu se nepodařilo ověřit. Kód zatím rodičům nepředávejte.
            <Button onClick={obnovit}>Zkusit znovu</Button>
          </div>
          : nejiste ? <p role="alert" className="text-danger-ink">{nejiste}</p>
          : cekame ? <p role="status">Čekám na ověření přístupu v Centru…</p>
          : zmena ? <p role="alert">Přístup rodiče se mezitím změnil. Zavřete okno a znovu otevřete pozvánku.</p>
          : rozhodnuti ? <p role="alert">{potvrdit === 'obnovit'
            ? 'Nový kód odpojí všechny telefony u této návštěvy. Rodičům bude potřeba předat nový kód.'
            : 'Rodiče na všech telefonech ztratí přístup k této návštěvě. Kód přestane platit.'}</p>
          : !busy && <>
            {pozvanka ? <div className="flex flex-col items-center gap-3">
              {qr && <img src={qr} width={216} height={216} alt="QR kód pro připojení rodiče" className="max-w-full" />}
              <p className="num text-3xl font-semibold tracking-wider sm:text-4xl" aria-label={'Kód ' + pozvanka.kod.split('').join(' ')}>
                {kodProCteni(pozvanka.kod)}
              </p>
              <div className="w-full text-center">
                <p className="text-sm text-text-muted">Adresa centra</p>
                <p className="font-medium [overflow-wrap:anywhere]" dir="ltr">{pozvanka.qr.url}</p>
              </div>
              <p className="text-sm">Kód ukažte jen rodiči tohoto dítěte. Za pět minut se skryje. Před připojením porovnejte adresu s telefonem. Rodič uvidí průběh návštěvy bez přepisu rozhovoru.</p>
            </div> : platnost && <p>{navsteva.rodic?.pripojen
              ? 'Rodič už má přístup k návštěvě.' : 'Pozvánka už byla vytvořena.'} Původní kód nelze znovu zobrazit.</p>}
            {platnost && <p className="text-sm text-text-muted">Kód platí nejdéle do <time dateTime={platnost}>{formatVyprsi.format(new Date(platnost))}</time>.</p>}
          </>}
        {busy && <p role="status" className="text-text-muted">Ověřuji přístup…</p>}
        {pristup && oznameni && <p role="status">{oznameni}</p>}
        {pristup && chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
      </Dialog>
    </>
  );
}
