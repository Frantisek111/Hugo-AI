import { useEffect, useState } from 'react';
import type { UcinekHuga as Ucinek } from '@shared/iris';
import type { VysledkyRadek } from '@shared/vysetreni';
import { api } from '../../api';
import { Card } from '../../ui';
import { Graf, Legenda, nazevVysetreni } from './Graf';

const cislo = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });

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

  const ted = new Date().toISOString();
  const radky: VysledkyRadek[] = u.podle_vysetreni.map((s) => ({
    navsteva: `ucinek-${s.vysetreni}`, popisek: `${nazevVysetreni(s.vysetreni)} (${s.pocet})`, vysetreni: s.vysetreni,
    oddeleni: '', jazyk: 'cs', cas: ted, pred: s.prumer_pred, po: s.prumer_po, souhrn: null,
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
          <h2 id="ucinek-nadpis" className="text-lg">Účinek Huga podle vyšetření</h2>
          <p className="text-sm text-text-muted">Zdroj: InterSystems IRIS for Health ({u.zdroj === 'sql' ? 'FHIR SQL' : 'FHIR R4'}), všechna oddělení a období.</p>
        </div>
        <Legenda />
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div><dt className="text-sm text-text-muted">Dětí se změřeným strachem</dt><dd className="num text-2xl font-semibold">{u.deti}</dd></div>
        <div><dt className="text-sm text-text-muted">Průměr před</dt><dd className="num text-2xl font-semibold">{pred == null ? '–' : cislo.format(pred)}</dd></div>
        <div><dt className="text-sm text-text-muted">Průměr po</dt><dd className="num text-2xl font-semibold">{po == null ? '–' : cislo.format(po)}</dd></div>
        <div><dt className="text-sm text-text-muted">Vyřešené prosby dětí</dt><dd className="num text-2xl font-semibold">{u.vyresene_prosby}</dd></div>
      </dl>
      <Graf radky={radky} />
      <p className="text-center text-sm text-text-muted">Druh vyšetření (v závorce počet dětí), průměrný strach 0–5 před a po.</p>
    </Card>
  );
}
