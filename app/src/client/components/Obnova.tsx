import { Component, type ReactNode } from 'react';
import { ucet } from '../ucty/ucet';

interface Props {
  mobil?: boolean;
  celeCentrum?: boolean;
  seZamkem?: boolean;
}

/** Pevná adresa odstraní i starý odkaz na konkrétního medvídka. Nikdy nezobrazujeme text výjimky. */
export function Obnova({ mobil, celeCentrum, seZamkem }: Props) {
  return (
    <section className="hugo-obnova" aria-labelledby="obnova-nadpis">
      <div role="alert">
        <h1 id="obnova-nadpis">{celeCentrum ? 'Centrum se nepodařilo otevřít' : 'Tuto obrazovku se nepodařilo zobrazit'}</h1>
        {celeCentrum && <p>Přivolání se tady nemusí zobrazit. Použijte náhradní postup oddělení.</p>}
        <p>Než poslední změnu zopakujete, ověřte, zda se uložila.</p>
      </div>
      <a href={mobil ? '/mobile-v2/web/' : '/'}>Otevřít Centrum znovu</a>
      {seZamkem && (
        <button type="button" onClick={() => void ucet.zamknout().catch(() => { /* zůstává místně zamčeno */ })}>
          Zamknout obrazovku
        </button>
      )}
    </section>
  );
}

/** Při chybě jedné stránky mohou brána účtu a přivolání nadále fungovat. */
export class HraniceChyb extends Component<{ children: ReactNode; nahrada: ReactNode }, { chyba: boolean }> {
  state = { chyba: false };

  static getDerivedStateFromError() {
    return { chyba: true };
  }

  render() {
    return this.state.chyba ? this.props.nahrada : this.props.children;
  }
}
