import { rmSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { Snapshot } from '../../shared/schema.js';
import type { UzivatelVerejny } from '../../shared/ucty.js';
import { testovaciFaze2 } from '../events/testovaci-jadro.js';
import { snapshotProPohled } from './pohled.js';
import { vidiUpozorneni } from './pristup.js';

it('dřívější zpráva bez oddělení nepřevezme přístup nového oddělení', () => {
  const sestra = { role: 'sestra' as const, oddeleni: ['Odběry'] };
  const zprava = { predchozi: true };
  expect(vidiUpozorneni(sestra, zprava, 'Odběry')).toBe(false);
  expect(vidiUpozorneni(sestra, { ...zprava, oddeleni: 'Odběry' }, 'ORL')).toBe(true);
  expect(vidiUpozorneni(sestra, { ...zprava, oddeleni: 'ORL' }, 'Odběry')).toBe(false);
  expect(vidiUpozorneni(sestra, { ...zprava, eskalovano_cas: new Date().toISOString() }, 'ORL')).toBe(true);
});

it('ani zamčený správce nedostane plán, FHIR, PAS, diagnostiku či zprávu dítěte', () => {
  const t = testovaciFaze2();
  try {
    const d = t.zarizeni.get('hugo-01')!;
    const tajne = 'soukromý údaj';
    const s = {
      zarizeni: [{ ...d, pas: true, CHILD_NAME: tajne, poznamka: tajne, pamet: [tajne] }],
      nastaveni: { ...t.nastaveni, wifi_profily: [{ nazev: tajne, ssid: tajne }] },
      chybySouboru: [{ zprava: tajne }], demo: false, cas: '', pinNastaven: false,
      navstevy: { [d.id]: { plan: { text: tajne }, fhir_patient: tajne, priprava: [{ krok: tajne }], fhir_stav: { chyba: tajne } } },
      spojeni: { [d.id]: { posledni_chyba: { zprava: tajne }, ota_revize: 'potvrzení', nepotvrzeno: 'ota' } }, zive: { [d.id]: { chyba: tajne } },
      upozorneni: [{ zarizeni: d.id, umisteni: d.umisteni, uroven: 'nalehave', popis: tajne, citace: tajne, kratce: tajne, prosba: true, vzkaz: tajne }],
    } as unknown as Snapshot;
    const uzivatel = { role: 'spravce', oddeleni: [] } as unknown as UzivatelVerejny;
    const zamek = snapshotProPohled(s, { uzivatel, zamceno: true });
    expect(JSON.stringify(zamek)).not.toContain(tajne);
    const hlaseni = { ...s, upozorneni: s.upozorneni.map((u) => ({ ...u, prosba: false })) };
    expect(JSON.stringify(snapshotProPohled(hlaseni, { uzivatel, zamceno: true }))).not.toContain(tajne);
    expect(zamek.zarizeni[0].pas).toBe(false);
    expect(zamek.spojeni).toEqual({});
    const sestra = { ...uzivatel, role: 'sestra' as const, oddeleni: [d.oddeleni] };
    const bezSpravy = snapshotProPohled(s, { uzivatel: sestra, zamceno: false }).spojeni?.[d.id];
    expect(bezSpravy?.nepotvrzeno).toBe('ota');
    expect(bezSpravy).not.toHaveProperty('ota_revize');
    expect(snapshotProPohled(s, { uzivatel, zamceno: false }).spojeni?.[d.id].ota_revize).toBe('potvrzení');
    expect(zamek.upozorneni).toMatchObject([{ umisteni: d.umisteni, uroven: 'nalehave', citace: '' }]);
    expect(snapshotProPohled(s, { uzivatel, zamceno: false }).navstevy?.[d.id].fhir_patient).toBe(tajne);
  } finally { rmSync(t.dir, { recursive: true, force: true }); }
});
