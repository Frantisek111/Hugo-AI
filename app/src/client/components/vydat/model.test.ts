import { describe, expect, it } from 'vitest';
import type { PacientFhir } from '@shared/iris';
import { KONTEXT_MAX } from '@shared/iris';
import type { Navsteva } from '@shared/vysetreni';
import {
  casNavstevy, chybyKroku, filtrovatDeti, klicZdroje, krokPlatny, pacientIris, novyFormular, polozkyDeti, prvniNeplatnyKrok, rekapitulace, teloVydani, textKroku,
  textVydat, zastupnyProfil, zNavstevy, zNoveho, zPacienta, type Formular,
} from './model';

const pacient = (z: Partial<PacientFhir> = {}): PacientFhir => ({
  id: 'pat-1', jmeno: 'Tomáš', vek: 6, narozeni: null, jazyk: 'uk', vysetreni_dnes: 'ekg', vracejici: true, ...z,
});

const navsteva = (z: Partial<Navsteva> = {}): Navsteva => ({
  id: '6f1c0d8e-0000-4000-8000-000000000001', zarizeni: '', nazev_zarizeni: '', oddeleni: 'Odběry', umisteni: '',
  vysetreni: 'uzv', jazyk: 'sk', dite_jmeno: 'Ema', dite_vek: '5', zacatek: '', konec: null, faze_aktualni: null,
  casova_osa: [], strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false, stav: 'ceka', ...z,
});

const zaklad = (z: Partial<Formular> = {}): Formular => ({ ...novyFormular('hugo-01', 'odber', 'pokoj 3'), ...z });
const ok = { maMedvidka: true, cekajici: [] as Navsteva[] };

describe('Vydat: kroky', () => {
  it('„Krok 1 ze 3“ a tlačítko podle „Začít hned“', () => {
    expect(textKroku(1)).toBe('Krok 1 ze 3');
    expect(textKroku(3)).toBe('Krok 3 ze 3');
    expect(textVydat(true)).toBe('Vydat a začít');
    expect(textVydat(false)).toBe('Vydat medvídka');
  });

  it('nový formulář: použije nastavenou výchozí volbu včetně možnosti bez vyšetření', () => {
    expect(novyFormular('a', 'ekg', '').vysetreni).toBe('ekg');
    expect(novyFormular('a', '', '').vysetreni).toBe('');
    expect(novyFormular('a', undefined, 'x')).toMatchObject({ vysetreni: '', zdroj: { typ: 'nove' }, jazyk: 'cs', zacit: true, umisteni: 'x' });
  });
});

describe('Vydat: platnost kroků', () => {
  it('při výběru jiného dítěte zapomene profil i citlivý režim', () => {
    const minule = zaklad({ pas: true, profil: 'Předchozí dítě', profilSchvalen: true });
    for (const dalsi of [zNoveho(minule, ''), zNavstevy(minule, navsteva()), zPacienta(minule, pacient())]) {
      expect(dalsi).toMatchObject({ pas: false, profil: '', profilSchvalen: false });
    }
  });

  it('krok 1 chce medvídka a jméno; věk 0–18 nebo prázdný', () => {
    expect(chybyKroku(1, zaklad(), { ...ok, maMedvidka: false })).toEqual({ medvidek: 'Vyberte medvídka.', jmeno: 'Zadejte křestní jméno dítěte.' });
    expect(krokPlatny(1, zaklad({ jmeno: 'Ema' }), ok)).toBe(true);
    expect(krokPlatny(1, zaklad({ jmeno: 'Ema', vek: '6' }), ok)).toBe(true);
    expect(krokPlatny(1, zaklad({ jmeno: '   ' }), ok)).toBe(false);
    expect(chybyKroku(1, zaklad({ jmeno: 'x'.repeat(41) }), ok).jmeno).toBe('Nejvýše 40 znaků.');
    for (const vek of ['19', '-1', 'šest', '6.5', '100']) {
      expect(chybyKroku(1, zaklad({ jmeno: 'Ema', vek }), ok).vek, vek).toBe('Věk zadejte číslem 0 až 18, nebo nechte prázdné.');
    }
  });

  it('čekající návštěva musí být z oddělení vybraného medvídka', () => {
    const n = navsteva();
    const f = zNavstevy(zaklad(), n);
    expect(krokPlatny(1, f, { maMedvidka: true, cekajici: [n] })).toBe(true);
    expect(chybyKroku(1, f, ok).navsteva).toBe('Vyberte návštěvu ze stejného oddělení jako medvídek.');
  });

  it('krok 2 je vždy platný, krok 3 hlídá délku profilu', () => {
    expect(krokPlatny(2, zaklad(), ok)).toBe(true);
    expect(krokPlatny(3, zaklad({ profil: 'x'.repeat(KONTEXT_MAX) }), ok)).toBe(true);
    expect(chybyKroku(3, zaklad({ profil: 'x'.repeat(KONTEXT_MAX + 1) }), ok).profil).toMatch(/nejvýše 2500/);
  });

  it('první neplatný krok před odesláním', () => {
    expect(prvniNeplatnyKrok(zaklad(), ok)).toBe(1);
    expect(prvniNeplatnyKrok(zaklad({ jmeno: 'Ema', profil: 'x'.repeat(KONTEXT_MAX + 1) }), ok)).toBe(3);
    expect(prvniNeplatnyKrok(zaklad({ jmeno: 'Ema' }), ok)).toBeNull();
  });
});

describe('Vydat: předvyplnění', () => {
  it('dítě z IRIS: jméno, věk, jazyk, dnešní vyšetření; profil se načte znovu', () => {
    const f = zPacienta(zaklad({ profil: 'starý' }), pacient());
    expect(f).toMatchObject({ zdroj: { typ: 'iris', id: 'pat-1' }, jmeno: 'Tomáš', vek: '6', jazyk: 'uk', vysetreni: 'ekg', profil: '' });
  });

  it('ukáže datum narození ve výběru a potvrzení, nikdy je neposílá do návštěvy ani medvídkovi', () => {
    const p = pacient({ vek: 1, narozeni: '2025-03-16' });
    const f = zPacienta(zaklad(), p);
    expect(polozkyDeti([], [p])[0].doplnek).toContain('nar. 16. 3. 2025');
    expect(rekapitulace(f)).toContain('Tomáš, 1 rok, nar. 16. 3. 2025');
    expect(JSON.stringify(teloVydani(f))).not.toMatch(/narozeni|2025|16\. 3\./);
    expect(rekapitulace(zNoveho(f, 'ekg'))).not.toContain('2025');
  });

  it('dítě z IRIS bez objednávky nepřevezme vyšetření předchozího dítěte', () => {
    const f = zPacienta(zaklad({ vysetreni: 'uzv' }), pacient({ vek: null, jazyk: 'de', vysetreni_dnes: '' }));
    expect(f).toMatchObject({ vek: '', jazyk: 'cs', vysetreni: '' });
  });

  it('čekající návštěva: údaje z návštěvy, i bez vyšetření', () => {
    expect(zNavstevy(zaklad(), navsteva())).toMatchObject({ zdroj: { typ: 'navsteva' }, jmeno: 'Ema', vek: '5', jazyk: 'sk', vysetreni: 'uzv' });
    expect(zNavstevy(zaklad({ vysetreni: 'ekg' }), navsteva({ vysetreni: '' })).vysetreni).toBe('');
  });

  it('zpět na nové dítě vyčistí jméno, věk a profil, místnost a medvídek zůstanou', () => {
    const f = zNoveho(zPacienta(zaklad({ profil: 'p' }), pacient()), 'ekg');
    expect(f).toMatchObject({ zdroj: { typ: 'nove' }, jmeno: '', vek: '', jazyk: 'cs', vysetreni: 'ekg', profil: '', medvidek: 'hugo-01', umisteni: 'pokoj 3' });
  });
});

describe('Vydat: tělo požadavku (stejné jako dřív)', () => {
  it('nové dítě: jen základní pole, prázdná místnost a profil se neposílají', () => {
    expect(teloVydani(zaklad({ jmeno: ' Ema ', vek: ' 6 ', umisteni: '  ' }))).toEqual({
      jmeno: 'Ema', vek: '6', vysetreni: 'odber', umisteni: undefined, zacit: true, jazyk: 'cs', pas: false,
    });
  });

  it('dítě z IRIS: fhir_patient a schválený profil jako kontext', () => {
    const f = { ...zPacienta(zaklad(), pacient()), profil: '  Tomáš má rád vlaky.  ', profilSchvalen: true, zacit: false };
    expect(teloVydani(f)).toEqual({
      jmeno: 'Tomáš', vek: '6', vysetreni: 'ekg', umisteni: 'pokoj 3', zacit: false, jazyk: 'uk', pas: false, fhir_patient: 'pat-1', kontext: 'Tomáš má rád vlaky.',
    });
  });

  it('odlišuje dva výběry téhož dítěte a do vydání nepředá datum narození', () => {
    const p = pacient({ fhir_vyber: 'bca13f95-58d7-476c-a2c5-2727e9ef12ea', narozeni: '2020-03-07' });
    const f = zPacienta(zaklad(), p);
    const vyber = polozkyDeti([], [p])[0];
    expect(vyber.klic).toBe(klicZdroje(f.zdroj));
    const znovu = zPacienta(f, { ...p, fhir_vyber: '7c55a72d-c7b2-48c1-8c37-c533ee5634f1' });
    expect(klicZdroje(znovu.zdroj)).not.toBe(vyber.klic);
    expect(teloVydani(f)).toMatchObject({ fhir_patient: p.id, fhir_vyber: p.fhir_vyber });
    expect(teloVydani(f)).not.toHaveProperty('narozeni');
    expect(teloVydani(zNavstevy(f, navsteva({ fhir_patient: p.id })))).not.toHaveProperty('fhir_vyber');
    expect(teloVydani(zNoveho(f, ''))).not.toHaveProperty('fhir_vyber');
  });

  it('čekající návštěva: id návštěvy, bez fhir_patient', () => {
    const t = teloVydani(zNavstevy(zaklad(), navsteva()));
    expect(t.navsteva).toBe('6f1c0d8e-0000-4000-8000-000000000001');
    expect(t).not.toHaveProperty('fhir_patient');
    expect(t).not.toHaveProperty('kontext');
  });

  it('návrh z nemocničního systému vyžaduje kontrolu i pro čekající návštěvu', () => {
    for (const zaloha of [zPacienta(zaklad(), pacient()), zNavstevy(zaklad(), navsteva({ fhir_patient: 'pat-1' }))]) {
      expect(krokPlatny(3, zaloha, ok)).toBe(true);
      const navrh = { ...zaloha, profil: 'Návrh' };
      expect(krokPlatny(3, navrh, ok)).toBe(false);
      expect(teloVydani(navrh)).not.toHaveProperty('kontext');
      expect(krokPlatny(3, { ...navrh, profilSchvalen: true }, ok)).toBe(true);
    }
  });

  it('čekající návštěva s dítětem z IRIS: profil z nemocnice a fhir_patient jako u výběru z IRIS', () => {
    const f = zNavstevy(zaklad(), navsteva({ fhir_patient: '2665' }));
    expect(pacientIris(f.zdroj)).toBe('2665');
    expect(klicZdroje(f.zdroj)).toBe('navsteva:6f1c0d8e-0000-4000-8000-000000000001');
    expect(teloVydani(f)).toMatchObject({ navsteva: '6f1c0d8e-0000-4000-8000-000000000001', fhir_patient: '2665' });
    expect(pacientIris({ typ: 'nove' })).toBeUndefined();
    expect(pacientIris({ typ: 'iris', id: '65' })).toBe('65');
  });
});

describe('Vydat: seznam dětí a profil', () => {
  const ted = new Date('2026-11-29T07:00:00Z');
  const dnes1030 = '2026-11-29T09:30:00Z';
  const zitra0905 = '2026-11-30T08:05:00Z';
  const polozky = polozkyDeti(
    [navsteva(), navsteva({ id: 'n-2', dite_jmeno: 'Tomáš', dite_vek: '6', vysetreni: '', jazyk: 'cs', planovano: dnes1030 })],
    [pacient(), pacient({ id: 'pat-2', jmeno: 'Žofie', vek: null, jazyk: 'cs', vysetreni_dnes: undefined, vracejici: false })],
    ted,
  );

  it('nejdřív čekající návštěvy, pak děti z nemocnice, s krátkým doplňkem odděleným pomlčkou', () => {
    expect(polozky.map((p) => [p.klic, p.jmeno, p.vek, p.doplnek, p.puvod])).toEqual([
      ['navsteva:6f1c0d8e-0000-4000-8000-000000000001', 'Ema', '5', 'ultrazvuk – slovenština', 'Čekající návštěva'],
      ['navsteva:n-2', 'Tomáš', '6', 'bez vyšetření – 10:30', 'Čekající návštěva'],
      ['iris:pat-1', 'Tomáš', '6', 'EKG – ukrajinština – vrací se', 'Z nemocnice'],
      ['iris:pat-2', 'Žofie', '', '', 'Z nemocnice'],
    ]);
  });

  it('plánovaný čas návštěvy: dnes jen čas, jiný den i datum', () => {
    expect(casNavstevy(dnes1030, ted)).toBe('10:30');
    expect(casNavstevy(zitra0905, ted)).toBe('30. 11. 09:05');
    expect(casNavstevy('2026-12-31T23:05:00Z', ted)).toBe('1. 1. 2027 00:05');
    expect(casNavstevy(null, ted)).toBe('');
    expect(casNavstevy('nesmysl', ted)).toBe('');
    const [, druha] = polozkyDeti([navsteva(), navsteva({ id: 'n-3', planovano: zitra0905 })], [], ted);
    expect(druha.doplnek).toBe('ultrazvuk – slovenština – 30. 11. 09:05');
  });

  it('oba výskyty 02:30 odliší i při zobrazení z jiného dne', () => {
    const dnes = new Date('2026-10-24T22:00:00Z');
    expect(casNavstevy('2026-10-25T00:30:00Z', dnes)).toBe('02:30 (letní čas)');
    expect(casNavstevy('2026-10-25T01:30:00Z', dnes)).toBe('02:30 (zimní čas)');
    expect(casNavstevy('2026-10-25T02:30:00+01:00', ted)).toBe('25. 10. 02:30 (zimní čas)');
    expect(casNavstevy('2026-10-25T02:30:00Z', dnes)).toBe('03:30');
    expect(casNavstevy('2026-10-25T02:30:00', dnes)).toBe('');
  });

  it('hledání bez diakritiky; vybrané dítě zůstane vidět', () => {
    expect(filtrovatDeti(polozky, 'tomas').map((p) => p.klic)).toEqual(['navsteva:n-2', 'iris:pat-1']);
    expect(filtrovatDeti(polozky, 'ZOF').map((p) => p.jmeno)).toEqual(['Žofie']);
    expect(filtrovatDeti(polozky, '').length).toBe(4);
    expect(filtrovatDeti(polozky, 'tomas', 'iris:pat-2').map((p) => p.klic)).toEqual(['navsteva:n-2', 'iris:pat-1', 'iris:pat-2']);
    expect(klicZdroje({ typ: 'nove' })).toBe('nove');
    expect(klicZdroje({ typ: 'iris', id: 'pat-2' })).toBe('iris:pat-2');
  });

  it('rekapitulace před vydáním', () => {
    expect(rekapitulace(zaklad({ jmeno: 'Ema', vek: '6' }))).toBe('Ema, 6 let, odběr krve, čeština');
    expect(rekapitulace(zaklad({ jmeno: 'Petr', vysetreni: '', jazyk: 'auto' }))).toBe('Petr, bez vyšetření, jazyk pozná Hugo');
  });

  it('zástupný text profilu podle jména, věku a vyšetření', () => {
    expect(zastupnyProfil('Ema', '6', 'odber')).toBe('Ema (6 let) jde na odběr krve. Co dítě baví, čeho se bojí a co mu pomáhá. Bez diagnóz, léků a výsledků.');
    expect(zastupnyProfil('', '', '')).toMatch(/^Dítě dnes nemá vyšetření\./);
    expect(zastupnyProfil('Petr', '', 'ekg')).toMatch(/^Petr jde na EKG\./);
  });
});
