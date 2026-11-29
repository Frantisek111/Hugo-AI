/** „Vydat dítěti“: nejčastější úkon sestry, proto spodní list s velkými volbami a jen nutnými poli. */
import { useEffect, useId, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { JAZYKY, JAZYK_POPIS, type Jazyk } from '@shared/protokol';
import { PROCEDURA_POPIS, PROCEDURY, type Device } from '@shared/schema';
import type { PacientFhir } from '@shared/iris';
import { api, ApiChyba } from '@client/api';
import { useLive } from '@client/hooks/useLive';
import { pohledZarizeni } from '@client/lib/zarizeni';
import { vyhodnotit } from '@client/screens/Zarizeni/model';
import { List, Pole, Prepinac, Tlacitko, Volby, useOznam } from '../ui/prvky';
import { let_ } from '../lib/stav';

type Vysetreni = Device['PROCEDURE'];

const VYSETRENI = PROCEDURY.map((p) => ({ value: p, label: p === '' ? 'Žádné' : PROCEDURA_POPIS[p] }));
const JAZYKY_VOLBY = JAZYKY.map((j) => ({ value: j, label: j === 'auto' ? 'Poznat sám' : JAZYK_POPIS[j] }));

/** Děti z nemocničního systému (IRIS). Bez IRIS je seznam prázdný a list vypadá jako dřív. */
function usePacienti(otevreno: boolean): PacientFhir[] {
  const [pacienti, setPacienti] = useState<PacientFhir[]>([]);
  useEffect(() => {
    if (!otevreno) return;
    let aktivni = true;
    // stav IRIS smí číst jen správce; seznam pacientů je pro sestry a bez IRIS vrátí prázdno nebo chybu
    api.iris
      .pacienti()
      .then((l) => { if (aktivni) setPacienti(Array.isArray(l) ? l : []); })
      .catch(() => { if (aktivni) setPacienti([]); });
    return () => { aktivni = false; };
  }, [otevreno]);
  return pacienti;
}

export function VydatList({ otevreno, zarizeniId, onZavrit }: { otevreno: boolean; zarizeniId: string | null; onZavrit: () => void }) {
  const { snapshot } = useLive();
  const oznam = useOznam();
  const idJ = useId();
  const idV = useId();
  const idM = useId();
  const volni = snapshot ? snapshot.zarizeni.map((d) => pohledZarizeni(d, snapshot)).filter((p) => p.stav === 'online' && !p.vydan) : [];
  const [id, setId] = useState('');
  const [jmeno, setJmeno] = useState('');
  const [vek, setVek] = useState('');
  const [vysetreni, setVysetreni] = useState<Vysetreni>('odber');
  const [umisteni, setUmisteni] = useState('');
  const [jazyk, setJazyk] = useState<Jazyk>('cs');
  const [zacit, setZacit] = useState(true);
  const [pacient, setPacient] = useState('');
  const [chyby, setChyby] = useState<{ jmeno?: string; vek?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);
  const pacienti = usePacienti(otevreno);

  const vybrany = snapshot?.zarizeni.find((d) => d.id === (zarizeniId ?? id));

  useEffect(() => {
    if (!otevreno) return;
    const prvni = zarizeniId ? snapshot?.zarizeni.find((d) => d.id === zarizeniId) : volni[0]?.device;
    setId(prvni?.id ?? '');
    setJmeno('');
    setVek('');
    setVysetreni(prvni?.PROCEDURE || 'odber');
    setUmisteni(prvni?.umisteni ?? '');
    setJazyk('cs');
    setZacit(true);
    setPacient('');
    setChyby({});
    // snapshot se mění s každou zprávou medvídka a nesmí přepsat, co sestra právě píše
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otevreno, zarizeniId]);

  function vybratPacienta(p: PacientFhir | null) {
    setPacient(p?.id ?? '');
    if (!p) return;
    setJmeno(p.jmeno);
    setVek(p.vek != null ? String(p.vek) : '');
    setJazyk(JAZYKY.find((j) => j === p.jazyk) ?? 'cs');
    if (p.vysetreni_dnes && (PROCEDURY as readonly string[]).includes(p.vysetreni_dnes)) setVysetreni(p.vysetreni_dnes as Vysetreni);
  }

  async function odeslat() {
    const e: typeof chyby = {};
    if (!jmeno.trim()) e.jmeno = 'Napište křestní jméno dítěte.';
    else if (jmeno.trim().length > 40) e.jmeno = 'Nejvýše 40 znaků.';
    if (vek.trim() !== '' && !(/^\d{1,2}$/.test(vek.trim()) && Number(vek) <= 18)) e.vek = 'Číslo 0 až 18';
    setChyby(e);
    if (Object.keys(e).length > 0 || !vybrany) return;
    setBusy(true);
    try {
      const r = await api.vydat(vybrany.id, {
        jmeno: jmeno.trim(),
        vek: vek.trim(),
        vysetreni,
        umisteni: umisteni.trim() || undefined,
        zacit,
        jazyk,
        ...(pacient ? { fhir_patient: pacient } : {}),
      });
      const v = vyhodnotit(r, `${vybrany.nazev} je u dítěte: ${jmeno.trim()}.`);
      if (!v.hotovo) {
        setChyby({ server: v.text });
        return;
      }
      oznam({ ton: v.tone, text: v.text });
      onZavrit();
    } catch (err) {
      setChyby({ server: err instanceof ApiChyba ? err.message : 'Medvídka se nepodařilo vydat. Zkuste to znovu.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <List
      otevreno={otevreno}
      onZavrit={onZavrit}
      nadpis={vybrany ? `Vydat dítěti: ${vybrany.nazev}` : 'Vydat dítěti'}
      popis="Medvídek dostane jméno, věk a vyšetření a podle toho dítě uklidní. Předchozí rozhovor zapomene."
      pata={
        <>
          <Tlacitko onClick={onZavrit}>Zrušit</Tlacitko>
          <Tlacitko varianta="primarni" nacita={busy} disabled={!vybrany} ikona={<UserPlus aria-hidden />} onClick={() => void odeslat()}>Vydat</Tlacitko>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); void odeslat(); }} style={{ display: 'contents' }}>
        {!zarizeniId ? (
          volni.length === 0 ? (
            <p className="pruh prosba" role="alert">Žádný medvídek není připojený a volný. Zapněte ho ve Wi-Fi oddělení.</p>
          ) : (
            <Volby nazev="Medvídek" hodnota={id} moznosti={volni.map((p) => ({ value: p.device.id, label: p.device.umisteni ? `${p.device.nazev}, ${p.device.umisteni}` : p.device.nazev }))} onZmena={(v) => { setId(v); setUmisteni(volni.find((p) => p.device.id === v)?.device.umisteni ?? ''); }} />
          )
        ) : null}

        {pacienti.length > 0 ? (
          <div className="pole">
            <span className="pole-nazev">Dítě z nemocnice</span>
            <div className="moznosti">
              <button type="button" aria-pressed={pacient === ''} onClick={() => vybratPacienta(null)}><span>Nové dítě, zadám ručně</span></button>
              {pacienti.map((p) => (
                <button key={p.id} type="button" aria-pressed={pacient === p.id} onClick={() => vybratPacienta(p)}>
                  <span>{p.jmeno}{p.vek != null ? `, ${let_(p.vek)}` : ''}</span>
                </button>
              ))}
            </div>
            <small>Profil pro Huga z nemocničního systému schvalte na počítači. Tady se vydá jen se jménem, věkem a jazykem.</small>
          </div>
        ) : null}

        <div className="dvojice">
          <Pole nazev="Křestní jméno" htmlFor={idJ} chyba={chyby.jmeno}>
            <input id={idJ} className="vstup" value={jmeno} onChange={(e) => setJmeno(e.target.value)} maxLength={40} autoComplete="off" autoCapitalize="words" aria-invalid={Boolean(chyby.jmeno)} />
          </Pole>
          <Pole nazev="Věk" htmlFor={idV} chyba={chyby.vek}>
            <input id={idV} className="vstup" value={vek} onChange={(e) => setVek(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" autoComplete="off" aria-invalid={Boolean(chyby.vek)} />
          </Pole>
        </div>

        <Volby nazev="Vyšetření" hodnota={vysetreni} moznosti={VYSETRENI} onZmena={setVysetreni} />

        <Pole nazev="Místnost" htmlFor={idM}>
          <input id={idM} className="vstup" value={umisteni} onChange={(e) => setUmisteni(e.target.value)} maxLength={80} autoComplete="off" />
        </Pole>

        <Volby nazev="Jazyk dítěte" hodnota={jazyk} moznosti={JAZYKY_VOLBY} onZmena={setJazyk} />
        {jazyk !== 'cs' ? <p className="muted" style={{ fontSize: 'var(--t-s)', marginTop: '-0.5rem' }}>Hugo bude mluvit jazykem dítěte. Přepis uvidíte česky.</p> : null}

        <Prepinac zapnuto={zacit} onZmena={setZacit} popis="Medvídek dítě hned pozdraví.">Začít hned</Prepinac>

        {chyby.server ? <p className="pruh spojeni" role="alert">{chyby.server}</p> : null}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </List>
  );
}
