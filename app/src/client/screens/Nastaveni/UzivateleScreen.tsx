import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, Pencil, Search, UserCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { NovyUzivatel, Pin, ROLE, ROLE_POPIS, UpravaUzivatele, type RoleUctu, type UzivatelVerejny } from '@shared/ucty';
import { api, ApiChyba } from '../../api';
import { SpravceBrana } from '../../components/SpravceBrana';
import { useLive } from '../../hooks/useLive';
import { datumCas } from '../../lib/format';
import { chybyPoli } from '../../ucty/prvky';
import { useUcet } from '../../ucty/ucet';
import { Badge, Banner, Button, ConfirmDialog, Dialog, EmptyState, Field, SkeletonRows, Select, StatusDot, Table, TextInput, seraditRadky, useToast, type Column, type SortState } from '../../ui';
import { DocasneHesloDialog } from './DocasneHesloDialog';

/* ------------------------------------------------------------------ dialog přidat / upravit */

interface UzivatelDialogProps {
  /** null = nový uživatel */
  uzivatel: UzivatelVerejny | null;
  open: boolean;
  oddeleni: string[];
  onClose: () => void;
  onUlozeno: (u: UzivatelVerejny, docasneHeslo?: string) => void;
}

function UzivatelDialog({ uzivatel, open, oddeleni, onClose, onUlozeno }: UzivatelDialogProps) {
  const [jmeno, setJmeno] = useState('');
  const [cislo, setCislo] = useState('');
  const [role, setRole] = useState<RoleUctu>('sestra');
  const [vybrana, setVybrana] = useState<string[]>([]);
  const [pin, setPin] = useState('');
  const [chyby, setChyby] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const nove = uzivatel == null;

  useEffect(() => {
    if (!open) return;
    setJmeno(uzivatel?.jmeno ?? '');
    setCislo(uzivatel?.osobni_cislo ?? '');
    setRole(uzivatel?.role ?? 'sestra');
    setVybrana(uzivatel?.oddeleni ?? []);
    setPin('');
    setChyby({});
  }, [open, uzivatel]);

  function prepnout(o: string) {
    setVybrana((v) => (v.includes(o) ? v.filter((x) => x !== o) : [...v, o]));
  }

  async function ulozit() {
    // správce vidí všechna oddělení, proto se mu seznam neukládá
    const odd = role === 'spravce' ? [] : vybrana;
    setBusy(true);
    try {
      if (nove) {
        const v = NovyUzivatel.safeParse({ jmeno, osobni_cislo: cislo, role, oddeleni: odd, pin: pin || undefined });
        if (!v.success) {
          setChyby(chybyPoli(v.error.issues));
          return;
        }
        setChyby({});
        const r = await api.uzivatele.pridat(v.data);
        onUlozeno(r.uzivatel, r.docasne_heslo);
      } else {
        const v = UpravaUzivatele.safeParse({ jmeno, role, oddeleni: odd });
        if (!v.success) {
          setChyby(chybyPoli(v.error.issues));
          return;
        }
        if (role === 'sestra' && odd.length === 0) {
          setChyby({ oddeleni: 'Sestra musí mít aspoň jedno oddělení' });
          return;
        }
        setChyby({});
        onUlozeno(await api.uzivatele.upravit(uzivatel.id, v.data));
      }
    } catch (e) {
      setChyby({ server: e instanceof ApiChyba ? e.message : 'Uložení se nepodařilo. Zkuste to znovu.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={nove ? 'Přidat uživatele' : 'Upravit uživatele'}
      description={nove ? 'Aplikace vytvoří dočasné heslo a ukáže ho jednou. Při prvním přihlášení si ho uživatel změní.' : uzivatel ? `Osobní číslo ${uzivatel.osobni_cislo} se nemění.` : undefined}
      size="md"
      footer={
        <>
          <Button onClick={onClose}>Zrušit</Button>
          <Button variant="primary" loading={busy} onClick={() => void ulozit()}>{nove ? 'Vytvořit uživatele' : 'Uložit'}</Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void ulozit();
        }}
      >
        <Field label="Jméno a příjmení" error={chyby.jmeno}>
          <TextInput value={jmeno} onChange={(e) => setJmeno(e.target.value)} maxLength={80} autoFocus autoComplete="off" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Osobní číslo" help={nove ? 'Pod ním se uživatel přihlašuje.' : undefined} error={chyby.osobni_cislo}>
            <TextInput value={cislo} onChange={(e) => setCislo(e.target.value)} maxLength={30} disabled={!nove} spellCheck={false} autoComplete="off" />
          </Field>
          <Field label="Role">
            <Select value={role} onChange={(v) => setRole(v as RoleUctu)} options={ROLE.map((r) => ({ value: r, label: ROLE_POPIS[r] }))} />
          </Field>
        </div>

        {role === 'sestra' ? (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="font-medium">Oddělení</legend>
            <p className="text-sm text-text-muted">Vyberte jedno nebo více oddělení. Sestra vidí jejich medvídky a přivolání. Naléhavá přivolání po zesílení vidí všechna oddělení.</p>
            {oddeleni.length === 0 ? (
              <p className="text-warn-ink">Nejdřív přidejte oddělení v Nastavení → Obecné → Oddělení.</p>
            ) : (
              <div className="mt-1 grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                {oddeleni.map((o) => (
                  <label key={o} className="flex min-h-9 cursor-pointer items-center gap-3 coarse:min-h-11">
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
            <TextInput type="password" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="new-password" className="w-32" />
          </Field>
        ) : null}
        {chyby.server ? <p role="alert" className="font-medium text-danger-ink">{chyby.server}</p> : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ stránka */

type Akce = { druh: 'reset' | 'deaktivovat'; u: UzivatelVerejny };

function UzivateleSeznam() {
  const toast = useToast();
  const { uzivatel: ja } = useUcet();
  const { snapshot } = useLive();
  const oddeleni = snapshot?.nastaveni.oddeleni ?? [];
  const [seznam, setSeznam] = useState<UzivatelVerejny[] | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [hledat, setHledat] = useState('');
  const [filtrOdd, setFiltrOdd] = useState('');
  const [sort, setSort] = useState<SortState | null>({ id: 'jmeno', dir: 'asc' });
  const [dialog, setDialog] = useState<{ u: UzivatelVerejny | null } | null>(null);
  const [akce, setAkce] = useState<Akce | null>(null);
  const [busy, setBusy] = useState(false);
  const [heslo, setHeslo] = useState<{ heslo: string; jmeno: string } | null>(null);

  const nacist = useCallback(async () => {
    try {
      setSeznam(await api.uzivatele.seznam());
      setChyba(null);
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Uživatele se nepodařilo načíst.');
    }
  }, []);
  useEffect(() => {
    void nacist();
  }, [nacist]);

  const aktivniSpravci = (seznam ?? []).filter((u) => u.aktivni && u.role === 'spravce').length;
  // poslední aktivní správce se nesmí deaktivovat ani degradovat (server to hlídá také)
  const posledniSpravce = (u: UzivatelVerejny) => u.aktivni && u.role === 'spravce' && aktivniSpravci <= 1;

  const viditelni = useMemo(() => {
    const q = hledat.trim().toLocaleLowerCase('cs');
    return (seznam ?? []).filter(
      (u) =>
        (!q || u.jmeno.toLocaleLowerCase('cs').includes(q) || u.osobni_cislo.toLocaleLowerCase('cs').includes(q)) &&
        (!filtrOdd || u.role === 'spravce' || u.oddeleni.includes(filtrOdd)),
    );
  }, [seznam, hledat, filtrOdd]);

  const sloupce: Column<UzivatelVerejny>[] = [
    {
      id: 'jmeno',
      header: 'Jméno',
      sort: (a, b) => a.jmeno.localeCompare(b.jmeno, 'cs'),
      cell: (u) => (
        <>
          <span className="font-medium">{u.jmeno}</span>
          {u.id === ja?.id ? <span className="ml-2 text-text-muted">(vy)</span> : null}
          {u.musi_zmenit_heslo ? <span className="mt-0.5 block text-sm text-warn-ink">Čeká na změnu dočasného hesla</span> : null}
        </>
      ),
    },
    { id: 'cislo', header: 'Osobní číslo', sort: (a, b) => a.osobni_cislo.localeCompare(b.osobni_cislo, 'cs', { numeric: true }), cell: (u) => <span className="num">{u.osobni_cislo}</span> },
    { id: 'role', header: 'Role', sort: (a, b) => a.role.localeCompare(b.role), cell: (u) => <Badge tone={u.role === 'spravce' ? 'accent' : 'neutral'}>{ROLE_POPIS[u.role]}</Badge> },
    { id: 'oddeleni', header: 'Oddělení', hideBelow: 'lg', cell: (u) => (u.role === 'spravce' ? <span className="text-text-muted">všechna</span> : u.oddeleni.join(', ') || '—') },
    { id: 'stav', header: 'Stav', sort: (a, b) => Number(b.aktivni) - Number(a.aktivni), cell: (u) => <StatusDot tone={u.aktivni ? 'ok' : 'offline'} text={u.aktivni ? 'Aktivní' : 'Deaktivovaný'} /> },
    {
      id: 'prihlaseni',
      header: 'Poslední přihlášení',
      hideBelow: 'md',
      sort: (a, b) => (a.posledni_prihlaseni ?? '').localeCompare(b.posledni_prihlaseni ?? ''),
      cell: (u) => (u.posledni_prihlaseni ? <time className="num" dateTime={u.posledni_prihlaseni}>{datumCas(u.posledni_prihlaseni)}</time> : <span className="text-text-muted">nikdy</span>),
    },
    {
      id: 'akce',
      header: 'Akce',
      cell: (u) => (
        <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setDialog({ u })} aria-label={`Upravit: ${u.jmeno}`}>Upravit</Button>
          {u.aktivni ? (
            <>
              {/* vlastní heslo správce mění sám v menu; server reset sebe sama odmítá (409) */}
              {u.id !== ja?.id ? <Button icon={<KeyRound className="h-4 w-4" />} onClick={() => setAkce({ druh: 'reset', u })} aria-label={`Vystavit dočasné heslo: ${u.jmeno}`}>Vystavit dočasné heslo</Button> : null}
              <Button
                variant="ghost"
                icon={<UserMinus className="h-4 w-4" />}
                disabled={posledniSpravce(u)}
                title={posledniSpravce(u) ? 'Poslední aktivní správce se nedá deaktivovat.' : undefined}
                onClick={() => setAkce({ druh: 'deaktivovat', u })}
                aria-label={`Deaktivovat: ${u.jmeno}`}
              >
                Deaktivovat
              </Button>
            </>
          ) : (
            <Button icon={<UserCheck className="h-4 w-4" />} onClick={() => void aktivovat(u)} aria-label={`Znovu aktivovat: ${u.jmeno}`}>Aktivovat</Button>
          )}
        </div>
      ),
    },
  ];

  async function aktivovat(u: UzivatelVerejny) {
    try {
      await api.uzivatele.aktivovat(u.id);
      toast.show({ tone: 'ok', text: `${u.jmeno} je znovu aktivní.` });
      void nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Uživatele se nepodařilo aktivovat.' });
    }
  }

  async function provestAkci() {
    if (!akce) return;
    setBusy(true);
    try {
      if (akce.druh === 'reset') {
        const r = await api.uzivatele.resetHesla(akce.u.id);
        setHeslo({ heslo: r.docasne_heslo, jmeno: akce.u.jmeno });
      } else {
        await api.uzivatele.deaktivovat(akce.u.id);
        toast.show({ tone: 'ok', text: `${akce.u.jmeno} je deaktivovaný a okamžitě odhlášený.` });
      }
      setAkce(null);
      void nacist();
    } catch (e) {
      toast.show({ tone: 'danger', text: e instanceof ApiChyba ? e.message : 'Akci se nepodařilo provést.', durationMs: 10000 });
      setAkce(null);
    } finally {
      setBusy(false);
    }
  }

  function ulozeno(u: UzivatelVerejny, docasne?: string) {
    setDialog(null);
    void nacist();
    if (docasne) setHeslo({ heslo: docasne, jmeno: u.jmeno });
    else toast.show({ tone: 'ok', text: `Změny uživatele ${u.jmeno} jsou uložené.` });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[14rem] flex-1">
          <TextInput type="search" aria-label="Hledat uživatele" placeholder="Hledat podle jména nebo osobního čísla" value={hledat} onChange={(e) => setHledat(e.target.value)} icon={<Search className="h-4 w-4" />} />
        </div>
        <div className="w-56 max-w-full">
          <Select ariaLabel="Filtrovat podle oddělení" value={filtrOdd} onChange={setFiltrOdd} options={oddeleni.map((o) => ({ value: o, label: o }))} placeholder="Všechna oddělení" />
        </div>
        <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setDialog({ u: null })}>Přidat uživatele</Button>
      </div>

      {chyba ? (
        <Banner tone="danger" title="Seznam se nenačetl" action={<Button onClick={() => void nacist()}>Zkusit znovu</Button>}>{chyba}</Banner>
      ) : !seznam ? (
        <SkeletonRows rows={4} columns={5} />
      ) : viditelni.length === 0 ? (
        <EmptyState icon={<Users className="h-5 w-5" />} title="Nikdo neodpovídá hledání" action={<Button onClick={() => { setHledat(''); setFiltrOdd(''); }}>Zrušit filtry</Button>} />
      ) : (
        <Table columns={sloupce} rows={seraditRadky(viditelni, sloupce, sort)} rowKey={(u) => u.id} caption="Uživatelé HUGO Centra" sort={sort} onSortChange={setSort} className="max-h-none" />
      )}

      <UzivatelDialog open={dialog != null} uzivatel={dialog?.u ?? null} oddeleni={oddeleni} onClose={() => setDialog(null)} onUlozeno={ulozeno} />
      <ConfirmDialog
        open={akce != null}
        danger={akce?.druh === 'deaktivovat'}
        busy={busy}
        title={akce?.druh === 'reset' ? 'Vystavit dočasné heslo' : 'Deaktivovat uživatele'}
        text={
          akce?.druh === 'reset'
            ? `${akce.u.jmeno} dostane nové dočasné heslo a při dalším přihlášení si zvolí vlastní. Staré heslo přestane platit a otevřené relace skončí.`
            : `${akce?.u.jmeno ?? ''} se nebude moct přihlásit a otevřené relace skončí hned. Záznam o uživateli zůstane kvůli historii.`
        }
        confirmLabel={akce?.druh === 'reset' ? 'Vystavit dočasné heslo' : 'Deaktivovat'}
        onConfirm={() => void provestAkci()}
        onCancel={() => setAkce(null)}
      />
      <DocasneHesloDialog heslo={heslo?.heslo ?? null} jmeno={heslo?.jmeno ?? ''} onClose={() => setHeslo(null)} />
    </div>
  );
}

export default function UzivateleScreen() {
  return (
    <SpravceBrana titulek="Uživatele spravuje správce">
      <UzivateleSeznam />
    </SpravceBrana>
  );
}
