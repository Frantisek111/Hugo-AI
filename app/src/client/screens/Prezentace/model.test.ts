import { describe, expect, it } from 'vitest';
import type { UlozenaUdalost, Upozorneni } from '@shared/udalosti';
import { kartaUpozorneni, NEDAVNE_MS, novaPrivolani, stavMedvidka, vetyPrepisu } from './model';

const TED = Date.parse('2026-11-28T11:00:00Z');
const cas = (minutPred: number) => new Date(TED - minutPred * 60_000).toISOString();

let seq = 0;
function replika(kdo: 'dite' | 'hugo' | 'system' | 'sestra', text: string, minutPred: number, extra: { preklad?: string; preklad_dite?: string } = {}): UlozenaUdalost {
  seq += 1;
  return {
    typ: 'replika', kdo, text, seq, boot: 1, uptime_ms: seq, ts: 0, id: `1-${seq}`, zarizeni: 'hugo-01',
    cas: cas(minutPred), prijato: cas(minutPred), ...extra,
  };
}

function upoz(id: string, patch: Partial<Upozorneni> = {}): Upozorneni {
  return {
    id, zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'pokoj 12', cas: cas(1), uroven: 'dulezite', popis: 'strach',
    citace: '', zdroj: 'medvidek', stav: 'nove', volat: true, eskalovano: false, ponechat: false, ...patch,
  };
}

describe('vetyPrepisu', () => {
  it('přiřadí preklad Hugovi a preklad_dite poslední dětské větě před ním', () => {
    const v = vetyPrepisu(
      [
        replika('dite', 'Я боюся', 3),
        replika('system', 'vnitřní', 3),
        replika('hugo', 'Я з тобою', 2, { preklad: 'Jsem s tebou', preklad_dite: 'Bojím se' }),
      ],
      null,
      TED,
    );
    expect(v.map((x) => [x.kdo, x.preklad])).toEqual([['dite', 'Bojím se'], ['hugo', 'Jsem s tebou']]);
  });

  it('preklad_dite bez dětské věty nic nepřepíše a použije se jen jednou', () => {
    const v = vetyPrepisu(
      [replika('hugo', 'a', 4, { preklad_dite: 'x' }), replika('dite', 'b', 3), replika('hugo', 'c', 2, { preklad_dite: 'první' }), replika('hugo', 'd', 1, { preklad_dite: 'druhý' })],
      null,
      TED,
    );
    expect(v.map((x) => x.preklad)).toEqual([undefined, 'první', undefined, undefined]);
  });

  it('u vydaného dítěte nepustí rozhovor z doby před návštěvou', () => {
    const v = vetyPrepisu([replika('dite', 'předchozí dítě', 30), replika('dite', 'tohle dítě', 5)], { zacatek: cas(10), dite_jmeno: 'Ema' }, TED);
    expect(v.map((x) => x.text)).toEqual(['tohle dítě']);
  });

  it('bez vydaného dítěte ukáže jen nedávné věty, i když návštěva „bez vydání“ začala později', () => {
    const stare = replika('dite', 'včera', NEDAVNE_MS / 60_000 + 5);
    const nove = replika('hugo', 'ahoj', 6);
    expect(vetyPrepisu([stare, nove], { zacatek: cas(1), dite_jmeno: '' }, TED).map((x) => x.text)).toEqual(['ahoj']);
  });

  it('vrací jen posledních 8 vět', () => {
    const l = Array.from({ length: 12 }, (_, i) => replika('dite', `v${i}`, 12 - i));
    const v = vetyPrepisu(l, null, TED);
    expect(v).toHaveLength(8);
    expect(v[0].text).toBe('v4');
    expect(v[7].text).toBe('v11');
  });
});

describe('novaPrivolani', () => {
  it('při prvním pohledu nebliká, potom jen u nového čekajícího přivolání', () => {
    const prvni = novaPrivolani([upoz('a')], null);
    expect(prvni.nova).toEqual([]);
    const druhy = novaPrivolani([upoz('a'), upoz('b'), upoz('ticha', { volat: false })], prvni.videne);
    expect(druhy.nova.map((u) => u.id)).toEqual(['b']);
    expect(novaPrivolani([upoz('b')], druhy.videne).nova).toEqual([]);
  });
});

describe('kartaUpozorneni', () => {
  it.each([{ domov: true }, { predchozi: true }])('starší hlášení ukáže samostatně a nepatří do historie další návštěvy (%#)', (puvod) => {
    const doma = upoz('d', { ...puvod, uroven: 'nalehave' });
    const aktualni = upoz('a', { uroven: 'nalehave' });
    expect(kartaUpozorneni([doma, aktualni], [doma, aktualni], 'hugo-01', null)).toMatchObject({ typ: 'vola', u: aktualni });
    expect(kartaUpozorneni([], [], 'hugo-01', null, [{ ...doma, prosba: true }])).toEqual({ typ: 'nic' });
    const jine = upoz('j', { zarizeni: 'hugo-02', uroven: 'nalehave' });
    expect(kartaUpozorneni([jine, doma], [jine, doma], 'hugo-01', null)).toMatchObject({ typ: 'vola', u: jine });
    expect(kartaUpozorneni([doma], [doma], 'hugo-01', cas(0))).toMatchObject({ typ: 'vola', u: doma });
    expect(kartaUpozorneni([{ ...doma, stav: 'jde' }], [], 'hugo-01', null)).toEqual({ typ: 'nic' });
    expect(kartaUpozorneni([{ ...doma, stav: 'vyreseno' }], [], 'hugo-01', null)).toEqual({ typ: 'nic' });
  });

  it('čekající přivolání vybraného medvídka má přednost, cizí nezapadne', () => {
    const cizi = upoz('c', { zarizeni: 'hugo-02' });
    const moje = upoz('m');
    expect(kartaUpozorneni([cizi, moje], [cizi, moje], 'hugo-01', null)).toEqual({ typ: 'vola', u: moje, dalsich: 1 });
    expect(kartaUpozorneni([cizi], [cizi], 'hugo-01', null)).toMatchObject({ typ: 'vola', u: { id: 'c' }, dalsich: 0 });
  });

  it('ukáže, že někdo jde, jinak poslední upozornění od začátku návštěvy, jinak nic', () => {
    const jde = upoz('j', { stav: 'jde', jde_kdo: 'Novotná' });
    const pozn = upoz('p', { volat: false, cas: cas(0.5) });
    expect(kartaUpozorneni([jde, pozn], [], 'hugo-01', null).typ).toBe('jde');
    expect(kartaUpozorneni([pozn], [], 'hugo-01', null)).toMatchObject({ typ: 'posledni', u: { id: 'p' } });
    expect(kartaUpozorneni([upoz('stare', { stav: 'vyreseno', cas: cas(60) })], [], 'hugo-01', cas(10))).toEqual({ typ: 'nic' });
    expect(kartaUpozorneni([upoz('x', { zarizeni: 'hugo-02', stav: 'jde' })], [], 'hugo-01', null)).toEqual({ typ: 'nic' });
  });
});

describe('stavMedvidka', () => {
  const spojeni = { pripojeno: true, stav: 'klid', v_rozhovoru: false };

  it('slovy popíše stav z firmwaru', () => {
    expect(stavMedvidka(null)).toEqual({ text: 'Odpojený', tone: 'offline' });
    expect(stavMedvidka({ ...spojeni, pripojeno: false })).toEqual({ text: 'Odpojený', tone: 'offline' });
    expect(stavMedvidka({ ...spojeni, stav: 'start' })).toEqual({ text: 'Spouští se', tone: 'offline' });
    expect(stavMedvidka({ ...spojeni, stav: 'wifi' })).toEqual({ text: 'Připojuje se k Wi-Fi', tone: 'offline' });
    expect(stavMedvidka({ ...spojeni, stav: 'mluví', v_rozhovoru: true })).toEqual({ text: 'Mluví', tone: 'ok' });
    expect(stavMedvidka({ ...spojeni, stav: 'chyba' })).toEqual({ text: 'Chyba', tone: 'danger' });
  });

  it('klid vyžaduje výslovné hlášení mimo rozhovor a žádný čekající příkaz', () => {
    expect(stavMedvidka(spojeni)).toEqual({ text: 'V klidu', tone: 'ok' });
    expect(stavMedvidka({ ...spojeni, v_rozhovoru: true }).text).toBe('V rozhovoru');
    for (const stav of [null, 'něco nového', 'constructor']) {
      expect(stavMedvidka({ ...spojeni, stav })).toEqual({ text: 'Připojený', tone: 'offline' });
    }
    for (const pripojeno of [true, false]) {
      expect(stavMedvidka({ ...spojeni, pripojeno, nepotvrzeno: 'vratit' }))
        .toEqual({ text: 'Čeká na potvrzení smazání', tone: 'warn' });
    }
  });
});
