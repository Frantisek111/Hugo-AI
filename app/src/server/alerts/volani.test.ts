import { describe, expect, it } from 'vitest';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';

const S = 1000;
const znacka = (uroven: 'info' | 'dulezite' | 'nalehave', citace: string, volat?: boolean, ted = START) =>
  udalost({ typ: 'upozorneni', uroven, popis: `popis ${uroven}`, citace, ...(volat === undefined ? {} : { volat }) }, ted);

describe('FÁZE 4: přivolání sestry (volat)', () => {
  it('volat chybí: naléhavé volá, důležité je jen poznámka; oddělení se uloží', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'pomoc'), znacka('dulezite', 'bojím se', undefined, START + 5 * 60_000 * 3)));
    const vse = t.f2.upozorneni.vse();
    expect(vse.find((u) => u.uroven === 'nalehave')?.volat).toBe(true);
    expect(vse.find((u) => u.uroven === 'dulezite')?.volat).toBe(false);
    expect(vse.every((u) => typeof u.oddeleni === 'string')).toBe(true);
  });

  it('volat:true u důležitého → volání; Jdu tam → jde, druhé kliknutí nepřepíše; pak Vyřešeno s poznámkou', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'chci za maminkou', true)));
    const { id, volat } = t.f2.upozorneni.vse()[0];
    expect(volat).toBe(true);
    t.hodiny.ted += 18 * S;
    const r = t.f2.upozorneni.jdu(id, 'Novotná')!;
    expect(r.reakce_s).toBe(18);
    expect(r.u).toMatchObject({ stav: 'jde', jde_kdo: 'Novotná', jde_cas: new Date(START + 18 * S).toISOString() });
    expect(t.f2.upozorneni.jdu(id, 'Jiná')!.u.jde_kdo).toBe('Novotná');
    t.hodiny.ted += 120 * S;
    const v = t.f2.upozorneni.vyreseno(id, 'Novotná', '  maminka přišla ')!;
    expect(v.u).toMatchObject({ stav: 'vyreseno', vyreseno_kdo: 'Novotná', poznamka: 'maminka přišla' });
    expect(v.reakce_s).toBe(138);
  });

  it('eskalace: naléhavé po 20 s, důležité po 60 s, jen bez Jdu tam; tichá poznámka nikdy', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'ubližuje mi', true)));
    t.f2.prijmout('hugo-02', davka(znacka('dulezite', 'bolí mě to', true)));
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'mám strach z jehly', false)));
    t.hodiny.ted += 21 * S;
    await t.f2.eskalovat();
    const po21 = Object.fromEntries(t.f2.upozorneni.vse().map((u) => [u.citace, Boolean(u.eskalovano_cas)]));
    expect(po21).toEqual({ 'ubližuje mi': true, 'bolí mě to': false, 'mám strach z jehly': false });
    t.hodiny.ted += 40 * S;
    await t.f2.eskalovat();
    const po61 = Object.fromEntries(t.f2.upozorneni.vse().map((u) => [u.citace, Boolean(u.eskalovano_cas)]));
    expect(po61).toEqual({ 'ubližuje mi': true, 'bolí mě to': true, 'mám strach z jehly': false });
  });

  it('Jdu tam včas eskalaci zastaví', async () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'nemůžu dýchat', true)));
    const { id } = t.f2.upozorneni.vse()[0];
    t.hodiny.ted += 10 * S;
    t.f2.upozorneni.jdu(id, 'Novotná');
    t.hodiny.ted += 60 * S;
    await t.f2.eskalovat();
    expect(t.f2.upozorneni.vse()[0].eskalovano_cas).toBeUndefined();
  });

  it('z tiché poznámky se stane volání, když medvídek později zavolá (ohlásí se jako nové)', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'bojím se jehly', false)));
    t.f2.prijmout('hugo-01', davka(znacka('dulezite', 'bojím se jehly', true, START + 5 * S)));
    const vse = t.f2.upozorneni.vse();
    expect(vse).toHaveLength(1);
    expect(vse[0]).toMatchObject({ volat: true, stav: 'nove' });
    expect(t.sse.filter((s) => s.event === 'upozorneni').map((s) => s.data.akce)).toEqual(['nove', 'nove']);
  });

  it('retence: nevyřízené naléhavé (nove i jde) se nesmaže, vyřešené ano', () => {
    const t = testovaciFaze2();
    t.f2.prijmout('hugo-01', davka(znacka('nalehave', 'a', true), znacka('nalehave', 'b', true, START + 11 * 60_000)));
    const [u1, u2] = t.f2.upozorneni.vse();
    t.f2.upozorneni.jdu(u1.id, 'X');
    t.f2.upozorneni.vyreseno(u2.id, 'X');
    const smazano = t.f2.upozorneni.smazat(() => true);
    expect(smazano).toBe(1);
    expect(t.f2.upozorneni.vse().map((u) => u.id)).toEqual([u1.id]);
  });
});
