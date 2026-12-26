import { useEffect, useState } from 'react';
import type { UcinekHuga as Ucinek } from '@shared/iris';
import { api } from '../../api';
import { Card } from '../../ui';
import { Graf, Legenda, nazevVysetreni, type SkupinaVysetreni } from './Graf';
import { cislo } from './model';

/**
 * „Účinek Huga“ z nemocničního systému: průměrný strach před a po podle druhu vyšetření (FHIR Observation, spárované
 * podle Encounter). Bez IRIS se sekce neukáže vůbec.
 */
export function UcinekHuga() {
  const [u, setU] = useState<Ucinek | null>(null);
  useEffect(() => {
    let ziva = true;
    api.iris.ucinek().then((d) => { if (ziva) setU(d); }, () => { if (ziva) setU(null); });
    return () => { ziva = false; };
  }, []);
  if (!u || u.podle_vysetreni.length === 0) return null;

  const radky: SkupinaVysetreni[] = u.podle_vysetreni.map((s) => ({
    popisek: `${nazevVysetreni(s.vysetreni)} (${s.pocet})`, vysetreni: s.vysetreni,
    pocet: s.pocet, pred: s.prumer_pred, po: s.prumer_po,
  }));
  const vse = u.podle_vysetreni.filter((s) => s.prumer_pred != null && s.prumer_po != null);
  const pocet = vse.reduce((a, s) => a + s.pocet, 0);
  const vazeny = (k: 'prumer_pred' | 'prumer_po') => (pocet ? vse.reduce((a, s) => a + (s[k] ?? 0) * s.pocet, 0) / pocet : null);
  const pred = vazeny('prumer_pred');
  const po = vazeny('prumer_po');

  return (
    <Card as="section" aria-labelledby="ucinek-nadpis" padding="lg" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ucinek-nadpis" className="text-lg">Strach podle druhu vyšetření</h2>
          <p className="text-sm text-text-muted">Přehled vychází z dostupných údajů v InterSystems IRIS for Health ({u.zdroj === 'sql' ? 'FHIR SQL' : 'FHIR R4'}). Filtry nahoře se na něj nevztahují.</p>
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
      <p className="text-center text-sm text-text-muted">V závorce je počet vyšetření. Sloupce ukazují průměrnou míru strachu na stupnici od 0 do 5.</p>
    </Card>
  );
}
