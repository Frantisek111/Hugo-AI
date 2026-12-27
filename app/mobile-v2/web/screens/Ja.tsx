/** Já: účet, PIN pro rychlé odemknutí, vzhled, oznámení, zvuk, centrum a odhlášení. */
import { useEffect, useId, useState } from 'react';
import { Bell, ChevronRight, KeyRound, Lock, LogOut, Monitor, Moon, Server, Sun, Volume2 } from 'lucide-react';
import { CHYBNY_PIN, DLOUHE_HESLO, Pin, ROLE_POPIS, prilisDlouheHeslo } from '@shared/ucty';
import { BEZ_ZVUKU, pipnout, stavZvuku, zapnoutZvuk } from '@client/alerts/zvuk';
import { usePriSkryti } from '@client/ucty/heslo';
import { textChyby, ucet, useUcet } from '@client/ucty/ucet';
import { nativni, type StavOznameni } from '../lib/native';
import { nastavitTema, useTema, type VolbaTematu } from '../lib/stav';
import { List, Pole, Tlacitko, useOznam } from '../ui/prvky';
import { useChybaPole } from './Brana';

const TEMATA: { value: VolbaTematu; label: string; ikona: JSX.Element }[] = [
  { value: 'system', label: 'Podle telefonu', ikona: <Monitor aria-hidden /> },
  { value: 'light', label: 'Světlý', ikona: <Sun aria-hidden /> },
  { value: 'dark', label: 'Tmavý, na noční službu', ikona: <Moon aria-hidden /> },
];

const OZNAMENI_TEXT: Record<StavOznameni, string> = {
  povoleno: 'Povolená v nastavení telefonu',
  zakazano: 'Vypnutá. Přivolání na pozadí nepřijdou, zapněte je.',
  'kanal-vypnut': 'Přivolání sestry má v Androidu vypnutý kanál. Zapněte ho.',
  neznamo: '',
};

function PinList({ otevreno, onZavrit }: { otevreno: boolean; onZavrit: () => void }) {
  const { uzivatel } = useUcet();
  const oznam = useOznam();
  const idP = useId();
  const idH = useId();
  const [pin, setPin] = useState('');
  const [heslo, setHeslo] = useState('');
  const chyba = useChybaPole();
  const [busy, setBusy] = useState(false);
  function vycistit() { setPin(''); setHeslo(''); chyba.zrusit(); }
  usePriSkryti(vycistit);
  useEffect(() => { vycistit(); }, [otevreno]);

  async function ulozit(novy: string | null) {
    if (busy) return;
    if (novy !== null && !Pin.safeParse(novy).success) return chyba.ohlasit(idP, CHYBNY_PIN);
    if (!heslo) return chyba.ohlasit(idH, 'Pro změnu PINu zadejte své heslo.');
    if (prilisDlouheHeslo(heslo)) return chyba.ohlasit(idH, DLOUHE_HESLO);
    setBusy(true);
    vycistit();
    try {
      await ucet.nastavitPin(novy, heslo);
      oznam({ ton: 'ok', text: novy ? 'PIN je nastavený. Zamčenou aplikaci odemknete čtyřmi číslicemi.' : 'PIN je zrušený.' });
      onZavrit();
    } catch (e) {
      chyba.ohlasit(idH, textChyby(e, 'PIN se nepodařilo uložit.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <List
      otevreno={otevreno}
      onZavrit={onZavrit}
      nadpis="PIN pro odemknutí"
      popis="Po 15 minutách se aplikace zamkne. S PINem ji odemknete rychleji než heslem a stejně potvrdíte i „Jdu tam“."
      pata={
        <>
          {uzivatel?.ma_pin ? <Tlacitko varianta="nebezpecne" nacita={busy} onClick={() => void ulozit(null)}>Zrušit PIN</Tlacitko> : <Tlacitko onClick={onZavrit}>Zavřít</Tlacitko>}
          <Tlacitko varianta="primarni" nacita={busy} onClick={() => void ulozit(pin)}>Uložit PIN</Tlacitko>
        </>
      }
    >
      <Pole nazev="Nový PIN" htmlFor={idP} napoveda="Čtyři číslice." chyba={chyba.pro(idP)}>
        <input id={idP} className="vstup" disabled={busy} type="password" inputMode="numeric" autoComplete="off"
          aria-invalid={!!chyba.pro(idP)} aria-description={chyba.pro(idP)}
          value={pin} onChange={(e) => { setPin(e.target.value); chyba.zrusit(); }} style={{ letterSpacing: '0.5em' }} />
      </Pole>
      <Pole nazev="Vaše heslo" htmlFor={idH} chyba={chyba.pro(idH)}>
        <input id={idH} className="vstup" disabled={busy} type="password" autoComplete="current-password"
          aria-invalid={!!chyba.pro(idH)} aria-description={chyba.pro(idH)}
          value={heslo} onChange={(e) => { setHeslo(e.target.value); chyba.zrusit(); }} />
      </Pole>
    </List>
  );
}

export default function JaScreen() {
  const { uzivatel } = useUcet();
  const tema = useTema();
  const oznam = useOznam();
  const [vzhled, setVzhled] = useState(false);
  const [pin, setPin] = useState(false);
  const [oznameni, setOznameni] = useState<StavOznameni>(nativni.oznameni());
  const android = nativni.dostupne();

  // po návratu z nastavení Androidu stav oznámení obnovit
  useEffect(() => {
    const obnovit = () => { if (document.visibilityState === 'visible') setOznameni(nativni.oznameni()); };
    document.addEventListener('visibilitychange', obnovit);
    return () => document.removeEventListener('visibilitychange', obnovit);
  }, []);

  if (!uzivatel) return null;
  const inicialy = uzivatel.jmeno.split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase();
  const verze = nativni.verze();

  return (
    <>
      <header className="top"><span className="top-title">Já</span></header>
      <main className="screen" id="obsah">
        <div className="ja-hlava">
          <span className="inicialy" aria-hidden>{inicialy}</span>
          <div>
            <b>{uzivatel.jmeno}</b>
            <span className="muted">{ROLE_POPIS[uzivatel.role]}{uzivatel.oddeleni.length ? `, ${uzivatel.oddeleni.join(', ')}` : ', všechna oddělení'}</span>
          </div>
        </div>

        <section className="sekce" aria-label="Zabezpečení">
          <h2>Zabezpečení</h2>
          <div className="seznam">
            <button type="button" className="radek-nastaveni" onClick={() => setPin(true)}>
              <KeyRound aria-hidden />
              <span>PIN pro odemknutí<small>{uzivatel.ma_pin ? 'Nastavený' : 'Nenastavený, odemyká se heslem'}</small></span>
              <ChevronRight className="chevron" aria-hidden />
            </button>
            <button type="button" className="radek-nastaveni" style={{ borderTop: '1px solid var(--rule)' }} onClick={() => void ucet.zamknout().catch(() => undefined)}>
              <Lock aria-hidden />
              <span>Zamknout teď<small>Skryje údaje o dětech. Přivolání zůstanou zapnutá.</small></span>
            </button>
          </div>
        </section>

        <section className="sekce" aria-label="Přivolání">
          <h2>Přivolání</h2>
          <div className="seznam">
            {android ? (
              <button type="button" className="radek-nastaveni" onClick={() => nativni.nastaveniOznameni()}>
                <Bell aria-hidden />
                <span>Oznámení Androidu<small style={oznameni !== 'povoleno' ? { color: 'var(--err-ink)', fontWeight: 600 } : undefined}>{OZNAMENI_TEXT[oznameni] || 'Otevřít nastavení'}</small></span>
                <ChevronRight className="chevron" aria-hidden />
              </button>
            ) : null}
            <button
              type="button"
              className="radek-nastaveni"
              style={android ? { borderTop: '1px solid var(--rule)' } : undefined}
              onClick={() => {
                void zapnoutZvuk();
                window.setTimeout(() => {
                  pipnout();
                  const stav = stavZvuku();
                  oznam({
                    ton: stav === 'pripraven' ? 'ok' : 'danger',
                    text: stav === 'pripraven' ? 'Pokud jste neslyšeli tón, zkontrolujte hlasitost médií.'
                      : stav === 'nepodporovano' ? BEZ_ZVUKU : 'Zvuk se nepodařilo zapnout. Zkuste to znovu.',
                  });
                }, 150);
              }}
            >
              <Volume2 aria-hidden />
              <span>Vyzkoušet zvuk<small>Hlasitost tónu se řídí hlasitostí médií v telefonu.</small></span>
            </button>
          </div>
        </section>

        <section className="sekce" aria-label="Vzhled">
          <h2>Vzhled</h2>
          <div className="seznam">
            <button type="button" className="radek-nastaveni" onClick={() => setVzhled(true)}>
              {TEMATA.find((t) => t.value === tema)?.ikona}
              <span>Vzhled<small>{TEMATA.find((t) => t.value === tema)?.label}</small></span>
              <ChevronRight className="chevron" aria-hidden />
            </button>
          </div>
        </section>

        {android ? (
          <section className="sekce" aria-label="Centrum">
            <h2>Centrum</h2>
            <div className="seznam">
              <button type="button" className="radek-nastaveni" onClick={async () => {
                await ucet.odhlasit();
                nativni.zmenitCentrum();
              }}>
                <Server aria-hidden />
                <span>Odhlásit a obnovit připojení<small>{nativni.adresa()}</small></span>
                <ChevronRight className="chevron" aria-hidden />
              </button>
            </div>
          </section>
        ) : null}

        <div className="seznam">
          <button type="button" className="radek-nastaveni cervene" onClick={() => void ucet.odhlasit()}>
            <LogOut aria-hidden />
            <span>Odhlásit<small>Přivolání pak do telefonu přestanou chodit.</small></span>
          </button>
        </div>

        <p className="verze">HUGO Centrum{verze ? ` ${verze}` : ''}. Správa medvídků, uživatelů a nastavení je jen na počítači HUGO Centra.</p>
      </main>

      <List otevreno={vzhled} onZavrit={() => setVzhled(false)} nadpis="Vzhled">
        <div className="moznosti">
          {TEMATA.map((t) => (
            <button key={t.value} type="button" aria-pressed={t.value === tema} onClick={() => { nastavitTema(t.value); setVzhled(false); }}>
              {t.ikona}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </List>
      <PinList otevreno={pin} onZavrit={() => setPin(false)} />
    </>
  );
}
