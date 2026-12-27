import { Fragment, useLayoutEffect, useState, type ReactNode } from 'react';
import { LogIn, ShieldCheck } from 'lucide-react';
import { DLOUHE_HESLO, PrihlasovaciCislo, PrvniSpravce, prilisDlouheHeslo } from '@shared/ucty';
import { useLive } from '../hooks/useLive';
import { Banner, Button, Field, SkeletonRows, TextInput } from '../ui';
import { usePriSkryti } from './heslo';
import { HesloPole, Stranka, chybaHesla, chybyPoli, useChybnePole } from './prvky';
import { snapshotRekl, textChyby, ucet, useObnoveniUctu, useUcet } from './ucet';
import { ZamekObrazovky } from './ZamekObrazovky';
import { ZmenaHeslaForm } from './ZmenaHesla';

/** První spuštění: v databázi není žádný uživatel, takže se vytvoří první správce. Žádné výchozí heslo. */
function PrvniSpravceObrazovka() {
  const [jmeno, setJmeno] = useState('');
  const [cislo, setCislo] = useState('');
  const [heslo, setHeslo] = useState('');
  const [heslo2, setHeslo2] = useState('');
  usePriSkryti(() => { setJmeno(''); setCislo(''); });
  const [chyby, setChyby] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const { formular, zameritChybu, odmitnuti } = useChybnePole();

  function opravit(pole: string) {
    if (chyby[pole]) setChyby((c) => ({ ...c, [pole]: '' }));
  }

  async function odeslat() {
    if (busy) return;
    const v = PrvniSpravce.safeParse({ jmeno, osobni_cislo: cislo, heslo, heslo2 });
    if (!v.success) {
      const chybyVstupu = chybyPoli(v.error.issues);
      if (heslo2 !== heslo && prilisDlouheHeslo(heslo2)) chybyVstupu.heslo2 = DLOUHE_HESLO;
      setChyby(chybyVstupu);
      zameritChybu();
      return;
    }
    setChyby({});
    setHeslo('');
    setHeslo2('');
    setBusy(true);
    try {
      await ucet.prvniSpravce(v.data);
    } catch (e) {
      setChyby({ server: textChyby(e, 'Správce se nepodařilo vytvořit. Zkuste to znovu.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stranka
      titulek="Vytvořit prvního správce"
      popis="Aplikace zatím nemá žádné uživatele. Správce vytváří účty sester, páruje medvídky a spravuje nastavení. Heslo si bezpečně uložte. Centrum ho znovu nezobrazí."
      siroka
    >
      <form
        ref={formular}
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void odeslat();
        }}
      >
        <Field label="Jméno a příjmení" error={chyby.jmeno}>
          <TextInput disabled={busy} value={jmeno} onChange={(e) => { setJmeno(e.target.value); opravit('jmeno'); }} autoComplete="name" autoFocus />
        </Field>
        <Field label="Osobní číslo" help="Pod ním se budete přihlašovat." error={chyby.osobni_cislo}>
          <TextInput disabled={busy} value={cislo} onChange={(e) => { setCislo(e.target.value); opravit('osobni_cislo'); }} autoComplete="username" autoCapitalize="none" spellCheck={false} />
        </Field>
        <HesloPole odmitnuti={odmitnuti} disabled={busy} label="Heslo" help="Aspoň 8 znaků." value={heslo} onChange={(v) => { setHeslo(v); opravit('heslo'); }} autoComplete="new-password" error={chyby.heslo} />
        <HesloPole odmitnuti={odmitnuti} disabled={busy} label="Heslo znovu" value={heslo2} onChange={(v) => { setHeslo2(v); opravit('heslo2'); }} autoComplete="new-password" error={chyby.heslo2} />
        {chyby.server ? <p role="alert" className="font-medium text-danger-ink">{chyby.server}</p> : null}
        <div>
          <Button type="submit" variant="primary" size="lg" loading={busy} icon={<ShieldCheck className="h-4 w-4" />}>Vytvořit správce a přihlásit</Button>
        </div>
      </form>
    </Stranka>
  );
}

/** Přihlášení osobním číslem a heslem. Po 5 špatných pokusech server 5 minut nepustí (429). */
function PrihlaseniObrazovka() {
  const { oznameni } = useUcet();
  const [cislo, setCislo] = useState('');
  usePriSkryti(() => setCislo(''));
  const [chybaCisla, setChybaCisla] = useState<string>();
  const [heslo, setHeslo] = useState('');
  const [chybaPoleHesla, setChybaPoleHesla] = useState<string>();
  const [chyba, setChyba] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const { formular, zameritChybu, odmitnuti } = useChybnePole();

  async function odeslat() {
    if (busy) return;
    const vstup = PrihlasovaciCislo.safeParse(cislo);
    const chybaVstupu = chybaHesla(heslo);
    if (!vstup.success || chybaVstupu) {
      setChybaCisla(vstup.success ? undefined : vstup.error.issues[0].message);
      setChybaPoleHesla(vstup.success || heslo ? chybaVstupu : undefined);
      setChyba(undefined);
      zameritChybu();
      return;
    }
    setChyba(undefined);
    setBusy(true);
    setHeslo('');
    try {
      await ucet.prihlasit(vstup.data, heslo);
    } catch (e) {
      setChyba(textChyby(e, 'Přihlášení se nepodařilo. Zkuste to znovu.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stranka titulek="Přihlášení" popis="Přihlaste se osobním číslem a heslem. Při odchodu obrazovku zamkněte. Po 15 minutách nečinnosti se zamkne automaticky.">
      {oznameni ? <Banner tone="warn" title={oznameni} /> : null}
      <form
        ref={formular}
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void odeslat();
        }}
      >
        <Field label="Osobní číslo" error={chybaCisla}>
          <TextInput disabled={busy} value={cislo} onChange={(e) => { setCislo(e.target.value); setChybaCisla(undefined); }}
            autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
        </Field>
        <HesloPole odmitnuti={odmitnuti} disabled={busy} label="Heslo" value={heslo} error={chybaPoleHesla}
          onChange={(v) => { setHeslo(v); setChybaPoleHesla(undefined); }} autoComplete="current-password" />
        {chyba ? <p role="alert" className="font-medium text-danger-ink">{chyba}</p> : null}
        <div>
          <Button type="submit" variant="primary" size="lg" loading={busy} icon={<LogIn className="h-4 w-4" />}>Přihlásit</Button>
        </div>
      </form>
    </Stranka>
  );
}

/** Po dočasném heslu (nový účet, reset) je změna hesla povinná; do té doby server odmítá všechno ostatní. */
function PovinnaZmenaHesla() {
  const { uzivatel } = useUcet();
  return (
    <Stranka titulek="Nastavte si vlastní heslo" popis={`Účet ${uzivatel?.jmeno ?? ''}. Zadejte dočasné heslo a zvolte si nové heslo.`}>
      <ZmenaHeslaForm starePopisek="Dočasné heslo" potvrzeni="Uložit heslo a pokračovat" />
      <div>
        <Button variant="ghost" onClick={() => void ucet.odhlasit()}>Odhlásit</Button>
      </div>
    </Stranka>
  );
}

function Nacitani({ nedostupny }: { nedostupny: boolean }) {
  const { zkousim, znovu } = useObnoveniUctu(nedostupny);
  if (!nedostupny) return <Stranka titulek="Ověřuji přihlášení…"><SkeletonRows rows={3} columns={1} /></Stranka>;
  return (
    <Stranka titulek="Centrum neodpovídá" popis="Zkontrolujte připojení k síti a ověřte, zda HUGO Centrum běží. Spojení zkoušíme obnovit automaticky.">
      <Banner tone="warn">Přivolání se tady nemusí zobrazit. Použijte náhradní postup oddělení.</Banner>
      <Button variant="primary" size="lg" loading={zkousim} onClick={znovu}>Zkusit znovu</Button>
    </Stranka>
  );
}

/** Zámek zamčené relace se musí objevit i tehdy, když to stav účtu ještě neví, ale snapshot už ano. */
function HlidacZamku() {
  const { snapshot } = useLive();
  const zamceno = snapshot?.zamceno;
  useLayoutEffect(() => snapshotRekl(zamceno), [zamceno]);
  return null;
}

/**
 * Brána celé aplikace: nic z ní se neukáže bez přihlášení.
 *   první spuštění → průvodce správcem → přihlášení → povinná změna hesla → aplikace (a při 15 min nečinnosti zámek).
 * Přivolání sestry (PrivolaniOverlay) žije uvnitř, takže zvoní i nad zámkem obrazovky.
 */
export function UcetBrana({ children }: { children: ReactNode }) {
  const u = useUcet();
  if (!u.nacteno || u.nedostupny) return <Nacitani nedostupny={u.nedostupny} />;
  if (u.prvniSpusteni) return <PrvniSpravceObrazovka />;
  if (!u.uzivatel) return <PrihlaseniObrazovka />;
  if (u.uzivatel.musi_zmenit_heslo) return u.zamceno
    ? <ZamekObrazovky key={u.revizePohledu} /> : <PovinnaZmenaHesla key={u.revizePohledu} />;
  // Přepnutí uživatele neprojde přes přihlašovací stránku. Zahoďme i rozpracované formuláře a přepisy.
  return (
    <Fragment key={JSON.stringify([u.revizePohledu, u.uzivatel.id, u.uzivatel.role, u.uzivatel.oddeleni])}>
      <HlidacZamku />
      {children}
      {u.zamceno ? <ZamekObrazovky /> : null}
    </Fragment>
  );
}
