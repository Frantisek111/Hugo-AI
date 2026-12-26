import { KROK_POPIS, krokyPro } from '@shared/protokol';
import type { Navsteva } from '@shared/vysetreni';

/** Stejná příprava před vydáním i v živém detailu. Každý krok se počítá jen jednou. */
export function Priprava({ navsteva }: { navsteva: Navsteva }) {
  const kroky = krokyPro(navsteva.vysetreni);
  const priprava = new Map(navsteva.priprava?.map((p) => [p.krok, p.jak]));
  const hotove = kroky.filter((k) => priprava.has(k));
  const plan = navsteva.plan;
  if (navsteva.anonymizovano || (!hotove.length && !plan?.text)) return null;

  return (
    <section className="karta priprava" aria-label="Příprava dítěte">
      {plan?.text ? (
        <>
          <h2>Statečný plán <small>{plan.zdroj === 'domov' ? 'Z domova' : 'Od Huga'}</small></h2>
          <p>{plan.text}</p>
        </>
      ) : null}
      {hotove.length ? (
        <details>
          <summary>Připravené kroky <span className="num">{hotove.length} z {kroky.length}</span></summary>
          <ul>
            {hotove.map((k) => <li key={k}>{KROK_POPIS[k]} <span>{priprava.get(k) === 'zkouska' ? 'Nanečisto' : 'Vysvětleno'}</span></li>)}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
