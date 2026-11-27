import { describe, expect, it } from 'vitest';
import { FRONTA, FrontaUdalosti } from './fronta';
import type { UdalostiDavka } from './udalosti';

function setup(statusy: number[]) {
  let t = 0;
  const hodiny = { uptime: () => t, epoch: () => 0 };
  const odeslane: UdalostiDavka[] = [];
  let i = 0;
  const f = new FrontaUdalosti(42, hodiny, async (d) => { odeslane.push(d); return statusy[Math.min(i++, statusy.length - 1)]; });
  return { f, odeslane, posun: (ms: number) => { t += ms; } };
}
const replika = (text: string) => ({ typ: 'replika' as const, kdo: 'dite' as const, text });

describe('FrontaUdalosti', () => {
  it('doplní seq/boot/uptime a pošle dávku; po 200 je fronta prázdná', async () => {
    const { f, odeslane } = setup([200]);
    f.pridat(replika('ahoj'));
    f.pridat(replika('jak'));
    expect(await f.krok()).toBe(true);
    expect(f.pocet).toBe(0);
    expect(odeslane[0].udalosti.map((u) => u.seq)).toEqual([0, 1]);
    expect(odeslane[0].udalosti[0]).toMatchObject({ boot: 42, uptime_ms: 0, ts: 0 });
  });
  it('dávky po 10', async () => {
    const { f, odeslane } = setup([200]);
    for (let i = 0; i < 25; i++) f.pridat(replika(`v${i}`));
    while (f.pocet) await f.krok();
    expect(odeslane.map((d) => d.udalosti.length)).toEqual([10, 10, 5]);
  });
  it('při výpadku zůstane fronta a odklad roste 2 → 4 → 8 … s, max 60 s', async () => {
    let t = 0;
    const f = new FrontaUdalosti(1, { uptime: () => t, epoch: () => 0 }, async () => 0);
    f.pridat(replika('a'));
    const cekani: number[] = [];
    for (let k = 0; k < 8; k++) {
      await f.krok();
      cekani.push(f.pristiPokus - t);
      t = f.pristiPokus;
    }
    expect(f.pocet).toBe(1);
    expect(cekani).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  });
  it('po úspěchu se odklad vrátí na 2 s', async () => {
    let t = 0;
    const statusy = [0, 0, 200, 0];
    let i = 0;
    const f = new FrontaUdalosti(1, { uptime: () => t, epoch: () => 0 }, async () => statusy[i++]);
    f.pridat(replika('a'));
    await f.krok(); t = f.pristiPokus; await f.krok(); t = f.pristiPokus;
    expect(await f.krok()).toBe(true);
    f.pridat(replika('b'));
    await f.krok();
    expect(f.pristiPokus - t).toBe(2000);
  });
  it('naléhavé upozornění: opakuje se každé 2 s, dokud server nepotvrdí', async () => {
    const { f, odeslane, posun } = setup([500, 0, 503, 200]);
    f.pridat({ typ: 'upozorneni', uroven: 'nalehave', popis: 'bije ho', citace: 'táta mě bije' });
    await f.krok();                 // 500
    expect(f.pocet).toBe(1);
    posun(1999); expect(await f.krok()).toBe(false); expect(odeslane.length).toBe(1);
    posun(1); await f.krok();       // 0 (síť)
    posun(2000); await f.krok();    // 503
    posun(2000); expect(await f.krok()).toBe(true);
    expect(odeslane.length).toBe(4);
    expect(f.pocet).toBe(0);
  });
  it('naléhavé probudí odesílání i uprostřed dlouhého odkladu', async () => {
    const { f, odeslane, posun } = setup([0, 0, 0, 200]);
    f.pridat(replika('a'));
    await f.krok(); posun(2000); await f.krok(); posun(4000); await f.krok(); // odklad teď 16 s
    posun(10);
    f.pridat({ typ: 'upozorneni', uroven: 'dulezite', popis: 'pláče', citace: 'bojím se' });
    expect(await f.krok()).toBe(true);
    expect(odeslane.at(-1)!.udalosti.map((u) => u.typ)).toEqual(['replika', 'upozorneni']);
  });
  it('plná fronta zahodí nejstarší', () => {
    const { f } = setup([0]);
    for (let i = 0; i < FRONTA.KAPACITA + 5; i++) f.pridat(replika(`v${i}`));
    expect(f.pocet).toBe(FRONTA.KAPACITA);
    expect(f.zahozeno).toBe(5);
  });
  it('heartbeat se nepřidá, když ve frontě čeká víc než 20 událostí', () => {
    const { f } = setup([0]);
    for (let i = 0; i < 21; i++) f.pridat(replika(`v${i}`));
    expect(f.pridat({ typ: 'stav', stav: 'idle', rssi: -50, free_ram: 1, fw: 'x', hlasitost: 50, uptime_s: 1 })).toBe(false);
  });
});
