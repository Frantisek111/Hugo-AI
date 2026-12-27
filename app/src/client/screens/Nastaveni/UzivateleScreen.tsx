import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, Pencil, Search, UserCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { NovyUzivatel, Pin, ROLE, ROLE_POPIS, UpravaUzivatele, type RoleUctu, type SpravovanyUcet, type UcetSHeslem } from '@shared/ucty';
import { api, ApiChyba } from '../../api';
import { SpravceBrana } from '../../components/SpravceBrana';
import { useLive } from '../../hooks/useLive';
import { datumCas } from '../../lib/format';
import { chybyPoli } from '../../ucty/prvky';
import { usePriSkryti } from '../../ucty/heslo';
import { useUcet } from '../../ucty/ucet';
import { Badge, Banner, Button, ConfirmDialog, Dialog, EmptyState, Field, SkeletonRows, Select, StatusDot, Table, TextInput, seraditRadky, useToast, type Column, type SortState } from '../../ui';
import { DocasneHesloDialog } from './DocasneHesloDialog';

/* ------------------------------------------------------------------ dialog přidat / upravit */

type Vysledek = SpravovanyUcet | UcetSHeslem;
type Zapsat = (operace: (signal: AbortSignal) => Promise<Vysledek>) => void;

interface UzivatelDialogProps {
  uzivatel: SpravovanyUcet | null;
  oddeleni: string[];
  busy: boolean;
  onClose: () => void;
  zapsat: Zapsat;
}

function UzivatelDialog({ uzivatel, oddeleni, busy, onClose, zapsat }: UzivatelDialogProps) {
  const [jmeno, setJmeno] = useState(uzivatel?.jmeno ?? '');
  const [cislo, setCislo] = useState(uzivatel?.osobni_cislo ?? '');
  const [role, setRole] = useState<RoleUctu>(uzivatel?.role ?? 'sestra');
  const [vybrana, setVybrana] = useState<string[]>(uzivatel?.oddeleni ?? []);
  const [pin, setPin] = useState('');
  const [chyby, setChyby] = useState<Record<string, string>>({});
  const nove = uzivatel == null;

  function prepnout(o: string) {
    setVybrana((v) => (v.includes(o) ? v.filter((x) => x !== o) : [...v, o]));
  }

  function ulozit() {
    if (busy) return;
    const odd = role === 'spravce' ? [] : vybrana;
    if (nove) {
      const v = NovyUzivatel.safeParse({ jmeno, osobni_cislo: cislo, role, oddeleni: odd, pin: pin || undefined });
      if (!v.success) return setChyby(chybyPoli(v.error.issues));
      setChyby({});
      setPin('');
      zapsat((signal) => api.uzivatele.pridat(v.data, signal));
    } else {
      const v = UpravaUzivatele.safeParse({ jmeno, role, oddeleni: odd });
      if (!v.success) return setChyby(chybyPoli(v.error.issues));
      if (role === 'sestra' && odd.length === 0) return setChyby({ oddeleni: 'Vyberte aspoň jedno oddělení.' });
      setChyby({});
      zapsat((signal) => api.uzivatele.upravit(uzivatel, v.data, signal));
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={nove ? 'Přidat uživatele' : 'Upravit uživatele'}
      description={nove ? 'Po vytvoření účtu můžete uživateli osobně předat dočasné heslo.' : `Osobní číslo ${uzivatel.osobni_cislo} se nemění.`}
      size="md"
      footer={
        <>
          <Button onClick={onClose}>{busy ? 'Zavřít' : 'Zrušit'}</Button>
          <Button variant="primary" loading={busy} onClick={ulozit}>{nove ? 'Vytvořit uživatele' : 'Uložit'}</Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); ulozit(); }}>
        <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
          <Field label="Jméno a příjmení" error={chyby.jmeno}>
            <TextInput value={jmeno} onChange={(e) => setJmeno(e.target.value)} maxLength={80} autoFocus autoComplete="off" />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Osobní číslo" help={nove ? 'Pod ním se uživatel přihlašuje.' : undefined} error={chyby.osobni_cislo}>
              <TextInput value={cislo} onChange={(e) => setCislo(e.target.value)} disabled={!nove} spellCheck={false} autoComplete="off" />
            </Field>
            <Field label="Role">
              <Select value={role} onChange={(v) => setRole(v as RoleUctu)} options={ROLE.map((r) => ({ value: r, label: ROLE_POPIS[r] }))} />
            </Field>
          </div>

          {role === 'sestra' ? (
            <fieldset className="flex min-w-0 flex-col gap-1.5">
              <legend className="font-medium">Oddělení</legend>
              <p className="text-sm text-text-muted">Vyberte jedno nebo více oddělení. Sestra vidí jejich medvídky a přivolání. Naléhavá přivolání po zesílení vidí všechna oddělení.</p>
              {oddeleni.length === 0 ? (
                <p className="text-warn-ink">Nejdřív přidejte oddělení v Nastavení → Obecné → Oddělení.</p>
              ) : (
                <div className="mt-1 grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                  {oddeleni.map((o) => (
                    <label key={o} className="flex min-h-9 min-w-0 cursor-pointer items-center gap-3 [overflow-wrap:anywhere] coarse:min-h-11">
                      <input type="checkbox" checked={vybrana.includes(o)} onChange={() => prepnout(o)} className="h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
                      {o}
                    </label>
                  ))}
                </div>
              )}
              {chyby.oddeleni ? <p role="alert" className="text-sm font-medium text-danger-ink">{chyby.oddeleni}</p> : null}
            </fieldset>
          ) : (
            <p className="text-text-muted">Správce vidí všechna oddělení.</p>
          )}

          {nove ? (
            <Field label="PIN pro rychlé odemknutí (nepovinné)" help="Čtyři číslice. Uživatel si ho může nastavit nebo změnit i sám." error={chyby.pin ?? (pin && !Pin.safeParse(pin).success ? 'PIN jsou 4 číslice' : undefined)}>
              <TextInput type="password" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" autoComplete="new-password" className="w-32" />
            </Field>
          ) : null}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </fieldset>
        {busy ? <p role="status" className="mt-3 text-text-muted">Ukládám změnu. Zavřením okna zápis nezrušíte.</p> : null}
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ stránka */

type Volba = { druh: 'upravit'; u: SpravovanyUcet | null }
  | { druh: 'reset' | 'deaktivovat' | 'aktivovat'; u: SpravovanyUcet };

const POTVRZENI = {
  reset: {
    title: 'Vystavit dočasné heslo',
    popis: 'Původní heslo i PIN přestanou platit. Uživatel se odhlásí ze všech zařízení. Nové heslo předejte osobně.',
    potvrdit: 'Vystavit dočasné heslo',
    provest: api.uzivatele.resetHesla,
  },
  deaktivovat: {
    title: 'Deaktivovat uživatele',
    popis: 'Uživatel se odhlásí ze všech zařízení a nebude se moct přihlásit. Záznamy o jeho činnosti zůstanou v historii.',
    potvrdit: 'Deaktivovat',
    provest: api.uzivatele.deaktivovat,
  },
  aktivovat: {
    title: 'Znovu aktivovat uživatele',
    popis: 'Uživatel se bude moct znovu přihlásit pod původním osobním číslem. Ověřte jeho roli a oddělení.',
    potvrdit: 'Aktivovat',
    provest: api.uzivatele.aktivovat,
  },
};

const popisOsoby = (u: SpravovanyUcet) => `${u.jmeno} (${u.osobni_cislo})`;

function popisPristupu(u: SpravovanyUcet) {
  const rozsah = u.role === 'spravce' ? 'všechna oddělení' : u.oddeleni.join(', ');
  return `${popisOsoby(u)} · ${ROLE_POPIS[u.role]} · ${rozsah}`;
}

function UzivateleSeznam() {
  const toast = useToast();
  const { uzivatel: ja } = useUcet();
  const { snapshot } = useLive();
  const oddeleni = snapshot?.nastaveni.oddeleni ?? [];
  const [seznam, setSeznam] = useState<SpravovanyUcet[] | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [hledat, setHledat] = useState('');
  const [filtrOdd, setFiltrOdd] = useState('');
  const [sort, setSort] = useState<SortState | null>({ id: 'jmeno', dir: 'asc' });
  const [volba, setVolba] = useState<Volba | null>(null);
  const [busy, setBusy] = useState(false);
  const [heslo, setHeslo] = useState<UcetSHeslem | null>(null);
  const [upozorneni, setUpozorneni] = useState('');
  const [obnovuji, setObnovuji] = useState(false);
  const spoustec = useRef<HTMLButtonElement | null>(null);
  const hledani = useRef<HTMLInputElement>(null);
  const cteni = useRef<AbortController | null>(null);
  const zapis = useRef<AbortController | null>(null);

  const nacist = useCallback(async () => {
    cteni.current?.abort();
    const rizeni = new AbortController();
    cteni.current = rizeni;
    setObnovuji(true);
    setChyba(null);
    try {
      const ucty = await api.uzivatele.seznam(rizeni.signal);
      if (!rizeni.signal.aborted) setSeznam(ucty);
    } catch (e) {
      if (rizeni.signal.aborted) return;
      setSeznam(null);
      setChyba(e instanceof ApiChyba ? e.message : 'Uživatele se nepodařilo načíst.');
    } finally {
      if (cteni.current === rizeni && !rizeni.signal.aborted) setObnovuji(false);
    }
  }, []);
  useLayoutEffect(() => {
    void nacist();
    return () => {
      cteni.current?.abort();
      zapis.current?.abort();
    };
  }, [nacist]);

  const aktivniSpravci = (seznam ?? []).filter((u) => u.aktivni && u.role === 'spravce').length;
  // poslední aktivní správce se nesmí deaktivovat ani degradovat (server to hlídá také)
  const posledniSpravce = (u: SpravovanyUcet) => u.aktivni && u.role === 'spravce' && aktivniSpravci <= 1;

  const viditelni = useMemo(() => {
    const q = hledat.trim().toLocaleLowerCase('cs');
    return (seznam ?? []).filter(
      (u) =>
        (!q || u.jmeno.toLocaleLowerCase('cs').includes(q) || u.osobni_cislo.toLocaleLowerCase('cs').includes(q)) &&
        (!filtrOdd || u.role === 'spravce' || u.oddeleni.includes(filtrOdd)),
    );
  }, [seznam, hledat, filtrOdd]);

  function otevrit(tlacitko: HTMLButtonElement, nova: Volba) {
    spoustec.current = tlacitko;
    setVolba(nova);
  }

  // Při předání hesla se střídají dvě různá okna, ale pracovník se vrací na stejné tlačítko.
  useLayoutEffect(() => {
    if (volba || heslo || !spoustec.current) return;
    const cil = spoustec.current;
    spoustec.current = null;
    if (document.querySelector('[role="alertdialog"]') || cil.closest('[inert]')) return;
    if (cil.isConnected && !cil.disabled && cil.getClientRects().length) cil.focus();
    else hledani.current?.focus();
  }, [volba, heslo]);

  const akceUctu = (u: SpravovanyUcet) => (
    <div className="flex flex-wrap gap-1.5 [overflow-wrap:anywhere]">
      <Button icon={<Pencil className="h-4 w-4" />} onClick={(e) => otevrit(e.currentTarget, { druh: 'upravit', u })} aria-label={`Upravit: ${popisOsoby(u)}`}>Upravit</Button>
      {u.aktivni ? (
        <>
          {/* vlastní heslo správce mění sám v menu; server reset sebe sama odmítá (409) */}
          {u.id !== ja?.id ? <Button icon={<KeyRound className="h-4 w-4" />} onClick={(e) => otevrit(e.currentTarget, { druh: 'reset', u })} aria-label={`Vystavit dočasné heslo: ${popisOsoby(u)}`}>Vystavit dočasné heslo</Button> : null}
          <Button
            variant="ghost"
            icon={<UserMinus className="h-4 w-4" />}
            disabled={posledniSpravce(u)}
            title={posledniSpravce(u) ? 'Poslední aktivní správce se nedá deaktivovat.' : undefined}
            onClick={(e) => otevrit(e.currentTarget, { druh: 'deaktivovat', u })}
            aria-label={`Deaktivovat: ${popisOsoby(u)}`}
          >
            Deaktivovat
          </Button>
        </>
      ) : (
        <Button icon={<UserCheck className="h-4 w-4" />} onClick={(e) => otevrit(e.currentTarget, { druh: 'aktivovat', u })} aria-label={`Znovu aktivovat: ${popisOsoby(u)}`}>Aktivovat</Button>
      )}
    </div>
  );

  const sloupce: Column<SpravovanyUcet>[] = [
    {
      id: 'jmeno',
      header: 'Jméno',
      sort: (a, b) => a.jmeno.localeCompare(b.jmeno, 'cs'),
      cell: (u) => (
        <>
          <span className="font-medium [overflow-wrap:anywhere]">{u.jmeno}</span>
          {u.id === ja?.id ? <span className="ml-2 text-text-muted">(vy)</span> : null}
          {u.musi_zmenit_heslo ? <span className="mt-0.5 block text-sm text-warn-ink">Čeká na změnu dočasného hesla</span> : null}
          <div className="mt-1 flex flex-col gap-2 [overflow-wrap:anywhere] lg:hidden">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="num">{u.osobni_cislo}</span>
              <StatusDot tone={u.aktivni ? 'ok' : 'offline'} text={u.aktivni ? 'Aktivní' : 'Deaktivovaný'} />
            </div>
            <p className="text-sm text-text-muted">{ROLE_POPIS[u.role]} · {u.role === 'spravce' ? 'všechna oddělení' : u.oddeleni.join(', ')}</p>
            {akceUctu(u)}
          </div>
        </>
      ),
    },
    { id: 'cislo', hideBelow: 'lg', header: 'Osobní číslo', sort: (a, b) => a.osobni_cislo.localeCompare(b.osobni_cislo, 'cs', { numeric: true }), cell: (u) => <span className="num">{u.osobni_cislo}</span> },
    { id: 'role', hideBelow: 'lg', header: 'Role', sort: (a, b) => a.role.localeCompare(b.role), cell: (u) => <Badge tone={u.role === 'spravce' ? 'accent' : 'neutral'}>{ROLE_POPIS[u.role]}</Badge> },
    { id: 'oddeleni', header: 'Oddělení', hideBelow: 'lg', cell: (u) => (u.role === 'spravce' ? <span className="text-text-muted">všechna</span> : u.oddeleni.join(', ') || '—') },
    { id: 'stav', hideBelow: 'lg', header: 'Stav', sort: (a, b) => Number(b.aktivni) - Number(a.aktivni), cell: (u) => <StatusDot tone={u.aktivni ? 'ok' : 'offline'} text={u.aktivni ? 'Aktivní' : 'Deaktivovaný'} /> },
    {
      id: 'prihlaseni',
      header: 'Poslední přihlášení',
      hideBelow: 'lg',
      sort: (a, b) => (a.posledni_prihlaseni ?? '').localeCompare(b.posledni_prihlaseni ?? ''),
      cell: (u) => (u.posledni_prihlaseni ? <time className="num" dateTime={u.posledni_prihlaseni}>{datumCas(u.posledni_prihlaseni)}</time> : <span className="text-text-muted">nikdy</span>),
    },
    { id: 'akce', header: 'Akce', hideBelow: 'lg', cell: akceUctu },
  ];

  function zavrit() {
    setVolba(null);
    if (!zapis.current) return;
    zapis.current.abort();
    zapis.current = null;
    setBusy(false);
    setUpozorneni('Okno jste zavřeli před potvrzením. Centrum už mohlo změnu uložit. Zkontrolujte účet v seznamu.');
    void nacist();
  }

  async function zapsat(operace: (signal: AbortSignal) => Promise<Vysledek>) {
    if (zapis.current || document.hidden) return;
    const rizeni = new AbortController();
    zapis.current = rizeni;
    let predavam = false;
    setBusy(true);
    setUpozorneni('');
    try {
      const vysledek = await operace(rizeni.signal);
      if (rizeni.signal.aborted || document.hidden) return;
      if ('docasne_heslo' in vysledek) {
        // Předání může skončit dřív, než dorazí nový seznam. Nepoužít znovu původní revizi.
        const ucet = vysledek.uzivatel;
        cteni.current?.abort();
        setSeznam((ucty) => ucty?.map((u) => u.id === ucet.id ? ucet : u) ?? null);
        predavam = document.hasFocus();
        if (predavam) setHeslo(vysledek);
        else setUpozorneni('Předání hesla se přerušilo. Ověřte totožnost uživatele a vystavte nové heslo.');
      } else toast.show({ tone: 'ok', text: 'Změna účtu je uložená.' });
    } catch (e) {
      if (!rizeni.signal.aborted) setUpozorneni(e instanceof ApiChyba ? e.message : 'Zkontrolujte stav účtu v seznamu.');
    } finally {
      if (!rizeni.signal.aborted) {
        zapis.current = null;
        setBusy(false);
        setVolba(null);
        if (!predavam) void nacist();
      }
    }
  }

  const zavritHeslo = useCallback((zprava?: string) => {
    setHeslo(null);
    if (zprava) setUpozorneni(zprava);
    void nacist();
  }, [nacist]);
  const akce = volba && volba.druh !== 'upravit' ? volba : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[14rem] flex-1">
          <TextInput ref={hledani} type="search" aria-label="Hledat uživatele" placeholder="Hledat podle jména nebo osobního čísla" value={hledat} onChange={(e) => setHledat(e.target.value)} icon={<Search className="h-4 w-4" />} />
        </div>
        <div className="w-56 max-w-full">
          <Select ariaLabel="Filtrovat podle oddělení" value={filtrOdd} onChange={setFiltrOdd} options={oddeleni.map((o) => ({ value: o, label: o }))} placeholder="Všechna oddělení" />
        </div>
        <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} disabled={!seznam} onClick={(e) => otevrit(e.currentTarget, { druh: 'upravit', u: null })}>Přidat uživatele</Button>
      </div>

      {upozorneni ? (
        <Banner tone="warn" onDismiss={() => setUpozorneni('')}
          action={<Button loading={obnovuji} onClick={() => void nacist()}>Načíst seznam znovu</Button>}>
          {upozorneni}
        </Banner>
      ) : null}
      {chyba ? (
        <Banner tone="danger" title="Seznam se nenačetl" action={<Button onClick={() => void nacist()}>Zkusit znovu</Button>}>{chyba}</Banner>
      ) : !seznam ? (
        <SkeletonRows rows={4} columns={5} />
      ) : viditelni.length === 0 ? (
        <EmptyState icon={<Users className="h-5 w-5" />} title="Nikdo neodpovídá hledání" action={<Button onClick={() => { setHledat(''); setFiltrOdd(''); }}>Zrušit filtry</Button>} />
      ) : (
        <Table columns={sloupce} rows={seraditRadky(viditelni, sloupce, sort)} rowKey={(u) => u.id} caption="Uživatelé HUGO Centra" sort={sort} onSortChange={setSort} className="max-h-none max-lg:[&_table]:table-fixed" />
      )}

      {volba?.druh === 'upravit' ? (
        <UzivatelDialog uzivatel={volba.u} oddeleni={oddeleni} busy={busy} onClose={zavrit} zapsat={zapsat} />
      ) : null}
      {akce ? (
        <ConfirmDialog
          open
          danger={akce.druh !== 'aktivovat'}
          busy={busy}
          title={POTVRZENI[akce.druh].title}
          text={`${popisPristupu(akce.u)}. ${busy ? 'Čekám na potvrzení. Zavřením okna zápis nezrušíte.' : POTVRZENI[akce.druh].popis}`}
          confirmLabel={POTVRZENI[akce.druh].potvrdit}
          cancelLabel={busy ? 'Zavřít' : 'Zrušit'}
          onConfirm={() => void zapsat((signal) => POTVRZENI[akce.druh].provest(akce.u, signal))}
          onCancel={zavrit}
        />
      ) : null}
      {heslo ? <DocasneHesloDialog vysledek={heslo} onClose={zavritHeslo} /> : null}
    </div>
  );
}

export default function UzivateleScreen() {
  const { snapshot, spojeni } = useLive();
  const { zamceno, revizePohledu } = useUcet();
  const [skryto, setSkryto] = useState(() => document.hidden);
  const [otevreni, setOtevreni] = useState(0);
  usePriSkryti(() => {
    setSkryto(true);
    setOtevreni((n) => n + 1);
  });
  useLayoutEffect(() => {
    const navrat = () => { if (!document.hidden) setSkryto(false); };
    document.addEventListener('visibilitychange', navrat);
    window.addEventListener('pageshow', navrat);
    return () => {
      document.removeEventListener('visibilitychange', navrat);
      window.removeEventListener('pageshow', navrat);
    };
  }, []);
  const pristup = revizePohledu && !zamceno && spojeni === 'pripojeno'
    && snapshot && !snapshot.zamceno && snapshot.revize_pohledu === revizePohledu;
  return (
    <SpravceBrana titulek="Uživatele spravuje správce">
      {!skryto && (pristup
        ? <UzivateleSeznam key={revizePohledu + '-' + otevreni} />
        : <Banner tone="warn">Čekám na spojení s Centrem. Po obnovení zkontrolujte stav účtů.</Banner>)}
    </SpravceBrana>
  );
}
