import { describe, expect, it, vi } from 'vitest';
import { PredaniFirmwaru, type PripravenyMedvidek } from './predani.js';

const id = 'hugo-01';
const mac = '24:58:7C:AB:12:34';
const obraz = { soubor: 'verze.bin', sha256: 'b'.repeat(64), md5: 'a'.repeat(32), nahrano: '', velikost: 15 };
const url = 'http://127.0.0.1:3001/ota/verze.bin';

function pripravit() {
  const d = {
    ted: 100_000,
    medvidek: { mac, nazev: 'A', fw: 'A1', oddeleni: 'Odběry', umisteni: 'Pokoj 1' } as PripravenyMedvidek | undefined,
    prijato: true,
    odmitnuto: false,
  };
  const poslat = vi.fn(async (_id: string, _url: string, _md5: string, odmitnuto: () => void) => {
    if (d.odmitnuto) odmitnuto();
    return { ok: d.prijato, zprava: 'interní zpráva' };
  });
  const prenos = new PredaniFirmwaru({ ted: () => d.ted, zmena: vi.fn(), pripraveny: () => d.medvidek, poslat });
  const vybrat = () => ({ mac, ota_revize: prenos.revize(id)! });
  prenos.stav(id);
  const cil = vybrat();
  const spustit = () => prenos.spustit(id, cil, obraz, url);
  return { d, prenos, poslat, cil, vybrat, spustit };
}

describe('schválení aktualizace pro jeden obraz a jedno živé spojení', () => {
  it('běžný stav výběr zachová, ale aktivita, odpojení i nečekaná prodleva ho zruší', () => {
    const { prenos, d, cil, vybrat } = pripravit();
    d.ted += 24_999;
    prenos.stav(id);
    expect(vybrat()).toEqual(cil);
    d.ted += 25_000;
    expect(prenos.revize(id)).toBeUndefined();
    prenos.stav(id);
    expect(vybrat()).not.toEqual(cil);
    for (const zrusit of [() => prenos.zneplatnit(id), () => prenos.odpojit(id), () => { d.ted -= 1; }]) {
      const puvodni = vybrat();
      zrusit();
      expect(prenos.revize(id)).toBeUndefined();
      prenos.stav(id);
      expect(vybrat()).not.toEqual(puvodni);
      expect(() => prenos.overit(id, puvodni)).toThrow(/změnil/);
    }
  });

  it.each([{ nazev: 'B' }, { mac: 'B' }, { fw: 'A2' }, { oddeleni: 'EKG' }, { umisteni: 'Pokoj 2' }, undefined])('před příkazem i při stahování znovu ověří cíl %j', async (zmena) => {
    const { prenos, d, poslat, spustit } = pripravit();
    const pred = d.medvidek!;
    const po = zmena ? { ...pred, ...zmena } : undefined;
    d.medvidek = po;
    await expect(spustit()).rejects.toThrow(/změnil/);
    expect(poslat).not.toHaveBeenCalled();
    d.medvidek = pred;
    await spustit();
    d.medvidek = po;
    expect(prenos.vyzvednout(id, obraz.soubor)).toBeUndefined();
    d.medvidek = pred;
    expect(prenos.vyzvednout(id, obraz.soubor)).toBeUndefined();
  });

  it('rezervuje před odesláním, vydá vybranou verzi jednou a čeká na nové spojení', async () => {
    const { prenos, poslat, spustit } = pripravit();
    const prvni = spustit();
    expect(prenos.revize(id)).toBeUndefined();
    expect(prenos.pouziva(obraz.soubor)).toBe(true);
    await expect(spustit()).rejects.toThrow(/změnil/);
    expect(poslat).toHaveBeenCalledTimes(1);
    expect(poslat).toHaveBeenCalledWith(id, url, obraz.md5, expect.any(Function));
    expect((await prvni).zprava).not.toContain('interní');
    expect(prenos.vyzvednout(id, 'jiny.bin')).toBeUndefined();
    expect(prenos.vyzvednout('hugo-02', obraz.soubor)).toBeUndefined();
    expect(prenos.vyzvednout(id, obraz.soubor)).toBe(obraz.sha256);
    expect(prenos.vyzvednout(id, obraz.soubor)).toBeUndefined();
    prenos.odmitnuto(id);
    prenos.stav(id);
    expect(prenos.probiha(id)).toBe(true);
    prenos.odpojit(id);
    expect(prenos.pouziva(obraz.soubor)).toBe(false);
  });

  it('konec dvouminutového okna platí i při pravidelných hlášeních', async () => {
    const { prenos, d, spustit } = pripravit();
    await spustit();
    for (let n = 0; n < 12; n++) {
      d.ted += 10_000;
      prenos.stav(id);
    }
    expect(prenos.vyzvednout(id, obraz.soubor)).toBeUndefined();
    expect(prenos.probiha(id)).toBe(true);
  });

  it('ztracené potvrzení nepovolí opakované stažení ani další předání', async () => {
    const { prenos, d, spustit } = pripravit();
    d.prijato = false;
    expect((await spustit()).ok).toBe(false);
    expect(prenos.vyzvednout(id, obraz.soubor)).toBeUndefined();
    prenos.stav(id);
    expect(prenos.revize(id)).toBeUndefined();
    expect(prenos.probiha(id)).toBe(true);
  });

  it('po výslovném odmítnutí vyžaduje novou zprávu stav i nové schválení', async () => {
    const { prenos, d, spustit, vybrat, cil } = pripravit();
    d.prijato = false;
    d.odmitnuto = true;
    expect((await spustit()).ok).toBe(false);
    expect(prenos.probiha(id)).toBe(false);
    expect(prenos.revize(id)).toBeUndefined();
    prenos.stav(id);
    expect(vybrat()).not.toEqual(cil);
    expect(prenos.vyzvednout(id, obraz.soubor)).toBeUndefined();
  });
});
