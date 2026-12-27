import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ROLE_POPIS, type UcetSHeslem } from '@shared/ucty';
import { api } from '../../api';
import { Button, Dialog } from '../../ui';

const DOBA_ZOBRAZENI = 120_000;
const SKONCILO = 'Okno pro předání hesla se zavřelo. Pokud jste heslo nepředali, ověřte totožnost uživatele a vystavte nové.';

interface Props {
  vysledek: UcetSHeslem;
  onClose: (zprava?: string) => void;
}

/** Limit od přijetí odpovědi se týká pouze zobrazení. Platnost hesla spravuje Centrum. */
export function DocasneHesloDialog({ vysledek, onClose }: Props) {
  const { uzivatel: u } = vysledek;
  const [konec] = useState(() => Date.now() + DOBA_ZOBRAZENI);
  const [stav, setStav] = useState<'skryto' | 'overuji' | 'zobrazeno'>('skryto');
  const overeni = useRef<AbortController | null>(null);
  const hotovo = useRef<HTMLButtonElement>(null);

  const zavrit = useCallback((zprava?: string) => {
    overeni.current?.abort();
    onClose(zprava);
  }, [onClose]);

  useLayoutEffect(() => {
    const skryt = () => zavrit(SKONCILO);
    const casovac = window.setTimeout(skryt, Math.max(0, konec - Date.now()));
    window.addEventListener('blur', skryt);
    return () => {
      clearTimeout(casovac);
      window.removeEventListener('blur', skryt);
      overeni.current?.abort();
    };
  }, [konec, zavrit]);

  async function zobrazit() {
    if (overeni.current) return;
    if (document.hidden || Date.now() >= konec) return zavrit(SKONCILO);
    const rizeni = new AbortController();
    overeni.current = rizeni;
    setStav('overuji');
    try {
      const seznam = await api.uzivatele.seznam(rizeni.signal);
      if (rizeni.signal.aborted) return;
      if (document.hidden || Date.now() >= konec) return zavrit(SKONCILO);
      const nyni = seznam.find((r) => r.id === u.id);
      if (!nyni?.aktivni || !nyni.musi_zmenit_heslo || nyni.revize_uctu !== u.revize_uctu ||
        nyni.osobni_cislo !== u.osobni_cislo || nyni.jmeno !== u.jmeno || nyni.role !== u.role) {
        return zavrit('Účet se mezitím změnil. Heslo nelze zobrazit. Zkontrolujte uživatele v seznamu.');
      }
      setStav('zobrazeno');
      hotovo.current?.focus();
    } catch {
      if (!rizeni.signal.aborted) zavrit('Příjemce hesla se nepodařilo ověřit. Zkontrolujte účet a podle potřeby vystavte nové heslo.');
    }
  }

  const videt = stav === 'zobrazeno';
  return (
    <Dialog
      open
      onClose={() => zavrit()}
      title="Dočasné heslo"
      description={videt ? 'Předejte heslo osobně. Při prvním přihlášení si uživatel zvolí vlastní.' : 'Před zobrazením hesla ověřte jméno a osobní číslo příjemce.'}
      size="sm"
      className="print:hidden"
      footer={(
        <>
          <Button autoFocus ref={hotovo} onClick={() => zavrit()}>{videt ? 'Hotovo' : 'Zavřít'}</Button>
          {!videt ? (
            <Button variant="primary" loading={stav === 'overuji'} onClick={() => void zobrazit()}>
              {stav === 'overuji' ? 'Ověřuji účet…' : 'Zobrazit heslo'}
            </Button>
          ) : null}
        </>
      )}
    >
      <div className="min-w-0 border-y border-border py-3 [overflow-wrap:anywhere]">
        <p className="text-lg font-medium">{u.jmeno}</p>
        <p>Osobní číslo <strong className="num">{u.osobni_cislo}</strong> · {ROLE_POPIS[u.role]}</p>
      </div>
      {videt ? (
        <code aria-label="Dočasné heslo" className="rounded border border-border-strong bg-surface-2 px-2 py-3 text-center font-mono text-xl tracking-wider [overflow-wrap:anywhere]">
          {vysledek.docasne_heslo}
        </code>
      ) : null}
      <p className="text-sm text-text-muted">
        Okno se zavře po dvou minutách nebo při přepnutí do jiného okna. Potom už heslo nezobrazíte.
      </p>
    </Dialog>
  );
}
