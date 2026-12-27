import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { api, ApiChyba, type SouborCsv } from '../api';
import { revizePohledu } from '../ucty/pohled';
import { useUcet } from '../ucty/ucet';
import { Banner, Button, Dialog } from '../ui';

interface StazeniCsvProps {
  url: string;
  soubor: SouborCsv;
  titulek: string;
  popis: string;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}

/** Nové přihlášení nebo jiný výběr vyžaduje nové potvrzení, i když se pak vrátíme zpět. */
export function StazeniCsv(props: StazeniCsvProps) {
  const { revizePohledu: pohled, zamceno } = useUcet();
  const disabled = !!props.disabled || zamceno || !pohled;
  const klic = JSON.stringify([props.url, props.soubor, pohled, disabled]);
  return <Potvrzeni key={klic} {...props} pohled={pohled} disabled={disabled} />;
}

function Potvrzeni({ url, soubor, titulek, popis, children, className, disabled, pohled }: StazeniCsvProps & { pohled?: string }) {
  const [otevreno, setOtevreno] = useState(false);
  const [stahuji, setStahuji] = useState(false);
  const [chyba, setChyba] = useState('');
  const pozadavek = useRef<AbortController | null>(null);

  const zavrit = useCallback(() => {
    pozadavek.current?.abort();
    pozadavek.current = null;
    setOtevreno(false);
    setStahuji(false);
    setChyba('');
  }, []);

  useLayoutEffect(() => {
    if (!otevreno) return;
    const priSkryti = () => { if (document.hidden) zavrit(); };
    document.addEventListener('visibilitychange', priSkryti);
    window.addEventListener('pagehide', zavrit);
    return () => {
      pozadavek.current?.abort();
      pozadavek.current = null;
      document.removeEventListener('visibilitychange', priSkryti);
      window.removeEventListener('pagehide', zavrit);
    };
  }, [otevreno, zavrit]);

  async function stahnout() {
    if (pozadavek.current || !otevreno || disabled || document.hidden || !pohled || pohled !== revizePohledu()) return;
    const rizeni = new AbortController();
    pozadavek.current = rizeni;
    setStahuji(true);
    setChyba('');
    const lhuta = window.setTimeout(() => {
      if (pozadavek.current !== rizeni) return;
      pozadavek.current = null;
      rizeni.abort();
      setStahuji(false);
      setChyba('Centrum nestihlo připravit soubor. Zkontrolujte připojení a zkuste to znovu.');
    }, 15_000);
    rizeni.signal.addEventListener('abort', () => window.clearTimeout(lhuta), { once: true });
    try {
      const data = await api.stahnoutCsv(url, soubor, rizeni.signal);
      if (pozadavek.current !== rizeni || rizeni.signal.aborted || document.hidden || pohled !== revizePohledu()) return;
      const odkaz = document.createElement('a');
      odkaz.download = soubor;
      const adresa = URL.createObjectURL(data);
      window.setTimeout(() => URL.revokeObjectURL(adresa), 1000);
      odkaz.href = adresa;
      odkaz.click();
      zavrit();
    } catch (e) {
      if (pozadavek.current !== rizeni || rizeni.signal.aborted) return;
      setChyba(e instanceof ApiChyba && e.status === 403
        ? 'K tomuto souboru nemáte přístup.' : 'Centrum nemohlo připravit soubor. Zkuste to znovu.');
    } finally {
      window.clearTimeout(lhuta);
      if (pozadavek.current === rizeni) {
        pozadavek.current = null;
        setStahuji(false);
      }
    }
  }

  return (
    <>
      <Button className={className} disabled={disabled} icon={<Download className="h-4 w-4" aria-hidden />}
        aria-haspopup="dialog" onClick={() => setOtevreno(true)}>
        Stáhnout CSV
      </Button>
      <Dialog
        open={otevreno} onClose={zavrit} title={titulek} description={popis}
        footer={
          <>
            <Button onClick={zavrit}>Zrušit</Button>
            <Button variant="primary" loading={stahuji} onClick={stahnout}>Potvrdit a stáhnout</Button>
          </>
        }
      >
        {children}
        {chyba && <Banner tone="danger">{chyba}</Banner>}
      </Dialog>
    </>
  );
}
