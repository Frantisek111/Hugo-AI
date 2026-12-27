import { rmSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { Snapshot } from '../../shared/schema.js';
import type { UzivatelVerejny } from '../../shared/ucty.js';
import { testovaciFaze2, testovaciZarizeni } from '../events/testovaci-jadro.js';
import { revizePameti } from './pamet.js';
import { snapshotProPohled } from './pohled.js';
import { vidiUpozorneni } from './pristup.js';

it('revize paměti závisí na medvídkovi, párování, oddělení, návštěvě a pořadí faktů', () => {
  const d = testovaciZarizeni('hugo-01', { pamet: ['První', 'Druhý'] });
  const revize = revizePameti(d, null);
  expect(revize).toMatch(/^[a-f0-9]{64}$/);
  expect(revizePameti({ ...d, stav: 'online', poznamka: 'Oprava', umisteni: 'Jinde' }, null)).toBe(revize);
  expect(revizePameti(d, '00000000-0000-4000-8000-000000000001')).not.toBe(revize);
  for (const zmena of [
    { id: 'hugo-02' }, { mac: '02:00:00:00:00:71' }, { oddeleni: 'EKG' },
    { pamet: ['Druhý', 'První'] }, { pamet: ['První', 'Druhý', 'Třetí'] },
  ]) expect(revizePameti({ ...d, ...zmena }, null)).not.toBe(revize);
});

it('revize znovu spočítá jen pro viditelnou neprázdnou paměť a po zamčení je skryje', () => {
  const t = testovaciFaze2();
  try {
    const d = testovaciZarizeni('hugo-01', { pamet: ['První'] });
    const prazdny = testovaciZarizeni('hugo-02');
    const cizi = testovaciZarizeni('hugo-03', { pamet: ['Jiný fakt'], oddeleni: 'EKG' });
    const navsteva = t.f2.navstevy.vydat({
      zarizeni: d.id, nazev_zarizeni: d.nazev, oddeleni: d.oddeleni, umisteni: d.umisteni, jazyk: d.jazyk,
      dite_jmeno: d.CHILD_NAME, dite_vek: d.CHILD_AGE, vysetreni: d.PROCEDURE,
    });
    const s: Snapshot = {
      ...t.f2.hooks.snapshot(), zarizeni: [d, prazdny, cizi], nastaveni: t.nastaveni, chybySouboru: [], demo: false, cas: '',
      revize_pameti: { [d.id]: 'stará', [prazdny.id]: 'prázdná', [cizi.id]: 'cizí', jiny: 'neznámá' },
    };
    const sestra: UzivatelVerejny = {
      id: 'sestra', jmeno: 'Sestra', osobni_cislo: 't1', role: 'sestra', oddeleni: [d.oddeleni], aktivni: true,
      ma_pin: false, musi_zmenit_heslo: false, vytvoreno: '', posledni_prihlaseni: null,
    };
    const spravce = { ...sestra, role: 'spravce' as const, oddeleni: [] };
    const proSestru = { [d.id]: revizePameti(d, navsteva.id) };
    expect(snapshotProPohled(s, { uzivatel: sestra, zamceno: false }).revize_pameti).toEqual(proSestru);
    expect(snapshotProPohled(s, { uzivatel: spravce, zamceno: false }).revize_pameti)
      .toEqual({ ...proSestru, [cizi.id]: revizePameti(cizi, null) });
    for (const uzivatel of [sestra, spravce]) {
      const zamek = snapshotProPohled(s, { uzivatel, zamceno: true });
      expect(zamek.revize_pameti).toEqual({});
      expect(zamek.zarizeni.every((device) => !device.pamet.length)).toBe(true);
    }
    expect(s.revize_pameti?.[d.id]).toBe('stará');
  } finally { rmSync(t.dir, { recursive: true, force: true }); }
});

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
