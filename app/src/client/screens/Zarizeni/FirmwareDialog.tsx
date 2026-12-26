import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiChyba } from '../../api';
import { useLive } from '../../hooks/useLive';
import { usePohledy } from '../../hooks/usePohledy';
import { datumCas } from '../../lib/format';
import {
  BEZ_SPOJENI, VYPNUTO, ZMENA, cilAktualizace, najitVerzi, platiCile, platnaVerze, zivyPrehled,
  type Verze, type Vyber,
} from '../../lib/firmware';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { useUcet } from '../../ucty/ucet';
import { Banner, Button, Dialog, Field, Select, StatusDot } from '../../ui';

/** Přerušení čekání v prohlížeči nezruší zápis ani příkaz, který už došel na server. */
export function chybaZapisuFirmwaru(e: unknown, akce: 'nahrat' | 'smazat' | 'odeslat'): string {
  if (e instanceof ApiChyba && e.status >= 400 && e.status < 500 && e.status !== 408) return e.message;
  const zacatek = e instanceof ApiChyba && e.status === 408 ? 'Centrum neodpovědělo včas.' : 'Výsledek není známý.';
  if (akce === 'odeslat') {
    return zacatek + ' Příkaz mohl dorazit. Před dalším pokusem ověřte připojení medvídka a verzi jeho firmwaru.';
  }
  const stav = akce === 'nahrat' ? 'Soubor už může být uložený.' : 'Soubor už může být smazaný.';
  return `${zacatek} ${stav} Před dalším pokusem obnovte seznam a ověřte název i otisk souboru.`;
}

/** Stejná oprávnění a čerstvý přehled pro nastavení i pro každé otevření potvrzení. */
export function usePrehledFirmwaru() {
  const { snapshot, spojeni } = useLive();
  const { uzivatel, zamceno } = useUcet();
  const spravce = uzivatel?.role === 'spravce' && !uzivatel.musi_zmenit_heslo && !zamceno && !snapshot?.zamceno;
  const zive = zivyPrehled(snapshot, spojeni === 'pripojeno', spravce);
  const [prehled, setPrehled] = useState<Awaited<ReturnType<typeof api.firmwarePrehled>> | null>(null);
  const [chyba, setChyba] = useState('');
  const [pokus, setPokus] = useState(0);
  function obnovit() {
    setPrehled(null);
    setChyba('');
    setPokus((p) => p + 1);
  }
  useEffect(() => {
    setPrehled(null);
    setChyba('');
    if (!zive) return;
    let plati = true;
    api.firmwarePrehled().then((data) => {
      if (!plati) return;
      if (typeof data?.povoleno !== 'boolean' || !Array.isArray(data.soubory)
        || data.soubory.some((s) => !s || typeof s.soubor !== 'string' || typeof s.nahrano !== 'string' || !Number.isSafeInteger(s.velikost))) {
        setChyba('Centrum neposlalo přehled firmwaru. Ověřte verzi serveru.');
      } else setPrehled(data);
    }, (e: unknown) => {
      if (plati) setChyba(e instanceof ApiChyba ? e.message : 'Seznam firmwaru se nepodařilo načíst.');
    });
    return () => { plati = false; };
  }, [zive, pokus]);
  return { spravce, zive, prehled: zive ? prehled : null, chyba, obnovit };
}

export function Otisk({ verze, podrobnosti = true }: { verze: Verze; podrobnosti?: boolean }) {
  return (
    <div className="min-w-0 rounded bg-surface-2 p-3 [overflow-wrap:anywhere]">
      {podrobnosti && (
        <div className="mb-2">
          <p className="font-medium">{verze.soubor}</p>
          <p className="text-sm text-text-muted num">{verze.velikost.toLocaleString('cs-CZ')} B · {datumCas(verze.nahrano)}</p>
        </div>
      )}
      <p className="text-sm">Otisk SHA-256</p>
      <code className="block select-all break-all text-sm">{verze.sha256}</code>
    </div>
  );
}

/** Původní cíl držíme i při změně props. Nové spojení neznamená souhlas s aktualizací. */
export function FirmwareDialog({ pohled, onClose }: { pohled: PohledZarizeni | null; onClose: () => void }) {
  const otevreno = useRef(false);
  useLayoutEffect(() => {
    if (!pohled && otevreno.current) onClose();
    otevreno.current = !!pohled;
  }, [pohled, onClose]);
  if (!pohled) return null;
  return <Jednotlive pohled={pohled} onClose={onClose} />;
}

function Jednotlive({ pohled, onClose }: { pohled: PohledZarizeni; onClose: () => void }) {
  const [cil] = useState(() => cilAktualizace(pohled));
  if (!cil) return (
    <Dialog open title="Aktualizace není dostupná" description={ZMENA} onClose={onClose}
      footer={<Button autoFocus onClick={onClose}>Zavřít</Button>} />
  );
  return <KontrolaFirmwaru vyber={{ druh: 'jeden', soubor: null, cile: [cil] }} onClose={onClose} />;
}

interface KontrolaProps {
  vyber: Vyber;
  onClose: () => void;
  poSmazani?: () => void;
}

/** Jedno potvrzení je jediný pokus. Při ztrátě spojení nebo změně cíle už v něm nelze pokračovat. */
export function KontrolaFirmwaru({ vyber, onClose, poSmazani }: KontrolaProps) {
  const { spravce, zive, prehled, chyba } = usePrehledFirmwaru();
  const { vse, pohledy } = usePohledy();
  const [volba, setVolba] = useState(vyber.soubor);
  const [zastaveno, setZastaveno] = useState('');
  const [busy, setBusy] = useState(false);
  const [prijato, setPrijato] = useState(0);
  const [odeslano, setOdeslano] = useState(0);
  const zaviraciTlacitko = useRef<HTMLButtonElement>(null);
  const pokus = useRef({ otevreno: true, zahajen: false, stop: false, odeslano: 0 });
  const soubory = prehled?.soubory ?? [];
  const verze = najitVerzi(soubory, volba);
  const mazani = vyber.druh === 'smazat';
  const hotovo = !mazani && prijato === vyber.cile.length;
  const duvod = !zive ? BEZ_SPOJENI : chyba || (prehled && !prehled.povoleno ? VYPNUTO
    : prehled && volba && !verze ? 'Vybraný soubor se změnil nebo už není dostupný. Obnovte seznam a ověřte otisk.' : '');
  const problem = zastaveno || duvod;

  useLayoutEffect(() => {
    const stav = pokus.current;
    stav.otevreno = true;
    return () => { stav.otevreno = false; };
  }, []);

  useLayoutEffect(() => {
    const stav = pokus.current;
    if (stav.stop || hotovo || zastaveno) return;
    if (!duvod && platiCile(vyber, vyber.druh === 'davka' ? pohledy : vse, stav.odeslano)) return;
    stav.stop = true;
    setZastaveno(duvod || ZMENA);
  }, [duvod, hotovo, zastaveno, pohledy, vse, vyber]);

  useLayoutEffect(() => {
    if (!busy && (problem || hotovo)) zaviraciTlacitko.current?.focus();
  }, [busy, problem, hotovo]);

  async function potvrdit() {
    const stav = pokus.current;
    if (!stav.otevreno || stav.zahajen || stav.stop || duvod || !prehled?.povoleno || !verze) return;
    stav.zahajen = true;
    setBusy(true);
    const { soubor, sha256 } = verze;
    try {
      if (mazani) {
        const odpoved = await api.firmwareSmazat(soubor, sha256);
        if (!stav.otevreno) return;
        if (odpoved?.ok !== true) setZastaveno(chybaZapisuFirmwaru(null, 'smazat'));
        else poSmazani?.();
        return;
      }
      for (const cil of vyber.cile) {
        if (!stav.otevreno || stav.stop) return;
        const { id, mac, ota_revize } = cil;
        // Událost „čeká na nové připojení“ může dorazit dříve než odpověď na tento příkaz.
        stav.odeslano += 1;
        setOdeslano(stav.odeslano);
        const v = await api.aktualizovat(id, { soubor, sha256, mac, ota_revize });
        if (!stav.otevreno) return;
        if (v?.ok !== true || v.odlozeno) {
          setZastaveno(`Příjem příkazu se nepodařilo potvrdit. Zkontrolujte stav medvídka „${cil.nazev}“.`);
          return;
        }
        setPrijato(stav.odeslano);
      }
    } catch (e) {
      if (stav.otevreno) {
        const zprava = chybaZapisuFirmwaru(e, mazani ? 'smazat' : 'odeslat');
        setZastaveno((duvod) => duvod ? `${duvod} ${zprava}` : zprava);
      }
    } finally {
      if (stav.otevreno) setBusy(false);
    }
  }

  if (!spravce) return null;
  const zavrit = () => { if (!busy || problem) onClose(); };
  const pouzeZavrit = !!problem || hotovo || (!!prehled && !soubory.some(platnaVerze));
  return (
    <Dialog
      open onClose={zavrit} className="min-w-0 [overflow-wrap:anywhere]"
      title={mazani ? 'Smazat soubor z Centra?' : 'Kontrola před aktualizací'}
      description={problem || hotovo ? undefined : mazani
        ? 'Soubor už nebude k dispozici. Firmware v medvídcích zůstane beze změny.'
        : 'Porovnejte otisk s důvěryhodným zdrojem a ověřte adresu každého medvídka. Při aktualizaci se medvídek restartuje.'}
      footer={
        <>
          <Button ref={zaviraciTlacitko} autoFocus onClick={zavrit} disabled={busy && !problem}>{pouzeZavrit ? 'Zavřít' : 'Zrušit'}</Button>
          {!pouzeZavrit && (
            <Button variant={mazani ? 'danger' : 'primary'} loading={busy} disabled={!verze} onClick={() => void potvrdit()}>
              {mazani ? 'Smazat soubor' : 'Odeslat příkaz'}
            </Button>
          )}
        </>
      }
    >
      {problem && <Banner tone="warn">{problem}</Banner>}
      {!problem && !prehled && <p role="status">Načítám přehled firmwaru…</p>}
      {prehled?.povoleno && !problem && !vyber.soubor && !hotovo && (
        soubory.length ? (
          <Field label="Nahraný soubor" help={soubory.every(platnaVerze) ? undefined : 'Soubor bez platného otisku SHA-256 nelze použít.'}>
            <Select value={volba?.soubor ?? ''} disabled={busy} placeholder="Vyberte soubor .bin"
              onChange={(v) => setVolba(soubory.filter(platnaVerze).find((s) => s.soubor === v) ?? null)}
              options={soubory.map((s) => ({ value: s.soubor, label: s.soubor, disabled: !platnaVerze(s) }))} />
          </Field>
        ) : <p>Nahrajte soubor .bin v <Link to="/nastaveni#s-firmware-ota" className="text-accent-ink underline">nastavení firmwaru</Link>.</p>
      )}
      {volba && <Otisk verze={volba} />}
      {!mazani && (
        <ul aria-label="Vybraní medvídci" className="divide-y divide-border">
          {vyber.cile.map((cil, i) => (
            <li key={cil.id} className="py-2">
              <p className="font-medium">{cil.nazev}</p>
              <p>{[cil.oddeleni, cil.umisteni].filter(Boolean).join(' · ')}</p>
              <p className="text-sm text-text-muted num">MAC {cil.mac} · Firmware {cil.fw || '—'}</p>
              {i < prijato ? <StatusDot tone="info" text="Příkaz přijat" />
                : odeslano > 0 && <StatusDot tone="warn" text={i >= odeslano ? 'Neodesláno' : busy ? 'Čeká na potvrzení' : 'Příjem nepotvrzen'} />}
            </li>
          ))}
        </ul>
      )}
      {busy && <p role="status">{mazani ? 'Mažu soubor…' : `Čekám na potvrzení příkazu (${odeslano}/${vyber.cile.length})…`}</p>}
      {prijato > 0 && !busy && (
        <Banner title={`Potvrzené příkazy (${prijato}/${vyber.cile.length})`}>
          Instalaci ověřte po novém připojení podle verze firmwaru v medvídkovi.
        </Banner>
      )}
    </Dialog>
  );
}
