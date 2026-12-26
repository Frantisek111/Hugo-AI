import { useEffect, useState } from 'react';
import type { UcinekHuga as Ucinek } from '@shared/iris';
import { PROCEDURY } from '@shared/schema';
import { api, ApiChyba } from '../../api';
import { Banner, Button, Card } from '../../ui';
import { Graf, Legenda, nazevVysetreni, type SkupinaVysetreni } from './Graf';
import { cislo } from './model';

const vRozsahu = (n: number | null) => n != null && Number.isFinite(n) && n >= 0 && n <= 5;

/** Celkový počet musí být přesně součtem skupin, každé vyšetření se započítá jen jednou. */
function uplny(u: Ucinek): boolean {
  if (!u || (u.zdroj !== 'fhir' && u.zdroj !== 'sql') || !Array.isArray(u.podle_vysetreni)
    || !Number.isSafeInteger(u.vyresene_prosby) || u.vyresene_prosby < 0 || !Number.isSafeInteger(u.deti)) return false;
  const druhy = new Set<string>();
  let pocet = 0;
  for (const s of u.podle_vysetreni) {
    if (!s?.vysetreni || !PROCEDURY.some((p) => p === s.vysetreni) || druhy.has(s.vysetreni)
      || !vRozsahu(s.prumer_pred) || !vRozsahu(s.prumer_po) || !Number.isSafeInteger(s.pocet) || s.pocet < 1) return false;
    druhy.add(s.vysetreni);
    pocet += s.pocet;
  }
  return pocet === u.deti;
}

/** Přehled IRIS má vlastní rozsah. Chyby nesmějí ovlivnit místní výsledky ani jejich export. */
export function UcinekHuga() {
  const [u, setU] = useState<Ucinek | null>(null);
  const [chyba, setChyba] = useState('');
  const [pokus, setPokus] = useState(0);
  const [nacitam, setNacitam] = useState(false);
  useEffect(() => {
    const dotaz = new AbortController();
    api.iris.ucinek(dotaz.signal).then((d) => {
      if (dotaz.signal.aborted) return;
      if (uplny(d)) { setU(d); setChyba(''); }
      else setChyba('Počet vyšetření nebo hodnocení na stupnici 0 až 5 nelze ověřit.');
    }, (e) => {
      if (dotaz.signal.aborted) return;
      // Na ostatních odděleních se nemocniční přehled nenabízí.
      setChyba(e instanceof ApiChyba && e.status === 403 ? '' : 'Nepodařilo se načíst úplné výsledky z nemocničního systému.');
    }).finally(() => { if (!dotaz.signal.aborted) setNacitam(false); });
    return () => dotaz.abort();
  }, [pokus]);
  if (chyba) {
    return (
      <Banner tone="warn" title="Přehled z IRIS není dostupný"
        action={<Button loading={nacitam} onClick={() => { setNacitam(true); setPokus((p) => p + 1); }}>Načíst přehled znovu</Button>}>
        {chyba} Výsledky z HUGO Centra můžete dál používat.
      </Banner>
    );
  }
  if (!u?.podle_vysetreni.length) return null;

  const radky: SkupinaVysetreni[] = u.podle_vysetreni.map((s) => ({
    popisek: `${nazevVysetreni(s.vysetreni)} (${s.pocet})`, vysetreni: s.vysetreni,
    pocet: s.pocet, pred: s.prumer_pred, po: s.prumer_po,
  }));
  const vse = u.podle_vysetreni;
  const pocet = vse.reduce((a, s) => a + s.pocet, 0);
  const vazeny = (k: 'prumer_pred' | 'prumer_po') => (pocet ? vse.reduce((a, s) => a + (s[k] ?? 0) * s.pocet, 0) / pocet : null);
  const pred = vazeny('prumer_pred');
  const po = vazeny('prumer_po');

  return (
    <Card as="section" aria-labelledby="ucinek-nadpis" padding="lg" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ucinek-nadpis" className="text-lg">Přehled z IRIS podle druhu vyšetření</h2>
          <p className="mt-1 max-w-prose text-sm text-text-muted">Tento přehled má vlastní rozsah. Filtry nahoře ho nemění a do souboru CSV se nezahrnuje.</p>
        </div>
        <Legenda />
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div><dt className="text-sm text-text-muted">Vyšetření s oběma měřeními</dt><dd className="num text-2xl font-semibold">{u.deti}</dd></div>
        <div><dt className="text-sm text-text-muted">Průměr před</dt><dd className="num text-2xl font-semibold">{cislo(pred)}</dd></div>
        <div><dt className="text-sm text-text-muted">Průměr po</dt><dd className="num text-2xl font-semibold">{cislo(po)}</dd></div>
        <div><dt className="text-sm text-text-muted">Prosby vyřešené v Centru</dt><dd className="num text-2xl font-semibold">{u.vyresene_prosby}</dd></div>
      </dl>
      <Graf radky={radky} />
      <p className="text-sm text-text-muted">InterSystems IRIS for Health ({u.zdroj === 'sql' ? 'FHIR SQL' : 'FHIR R4'}) uvádí průměry za vyšetření s oběma hodnoceními. V závorce je počet vyšetření. Jedno dítě může mít více vyšetření.</p>
    </Card>
  );
}
