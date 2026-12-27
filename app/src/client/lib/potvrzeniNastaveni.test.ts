import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { Settings } from '@shared/schema';
import { odpovidaZmenam, platnyServerNtfy, potvrzeneNastaveni, revizeSekce, stejnaRevize } from './potvrzeniNastaveni';

const stav = Settings.parse(YAML.parse(readFileSync('data/nastaveni.example.yaml', 'utf8')));
const a = 'a'.repeat(64);
const b = 'b'.repeat(64);

describe('Ověření nastavení Centra', () => {
  it('odešle verze upravované části bez údajů ostatních sekcí', () => {
    const verze = { brana: a, upozorneni: b, vychozi: a };
    expect(revizeSekce(verze, ['upozorneni', 'brana'])).toEqual({ upozorneni: b, brana: a });
    expect(revizeSekce(verze, [])).toBeNull();
    expect(revizeSekce(verze, ['hlasy', 'brana'])).toBeNull();
    expect(revizeSekce(undefined, ['brana'])).toBeNull();
    for (const brana of ['', a.slice(1), a + 'a', a.toUpperCase(), 'z'.repeat(64), a + '\n']) {
      expect(revizeSekce({ brana }, ['brana'])).toBeNull();
    }
  });

  it('změna jiné sekce neblokuje hlas, neúplná verze neplatí', () => {
    const pred = { hlasy: a, oddeleni: b };
    const po = { ...pred, oddeleni: a };
    expect(stejnaRevize(revizeSekce(pred, ['hlasy']), revizeSekce(po, ['hlasy']))).toBe(true);
    expect(stejnaRevize(pred, po)).toBe(false);
    expect(stejnaRevize(pred, { hlasy: a })).toBe(false);
    expect(stejnaRevize({ hlasy: a }, { oddeleni: a })).toBe(false);
    expect(stejnaRevize(null, null)).toBe(false);
  });

  it('ověří každý řádek, pořadí položek a uvedené hodnoty bez doplnění neodeslaných polí', () => {
    const wifi = { nazev: 'Hlavní', ssid: 'Hlavní síť' };
    const dalsi = { nazev: 'Záložní', ssid: 'Záložní síť' };
    const zmena = { wifi_profily: [wifi, dalsi], brana: { port: 3900, app_url: '' } };
    const po = { ...stav, ...zmena };
    expect(potvrzeneNastaveni(po, zmena)).toEqual(po);
    expect(potvrzeneNastaveni({ ...po, oddeleni: ['Jiná část'] }, zmena)).toBeTruthy();
    expect(odpovidaZmenam(po, { ...zmena, brana: { app_url: '', port: 3900 } })).toBe(true);
    for (const rozdil of [
      { wifi_profily: [dalsi, wifi] }, { wifi_profily: [wifi] }, { brana: { port: 3900 } },
      { brana: { ...zmena.brana, port: 3001 } }, { hlas_oddeleni: undefined },
      { vychozi: { ...po.vychozi, VOICE_ID: 1 } }, { neznamaHodnota: true },
    ]) expect(potvrzeneNastaveni({ ...po, ...rozdil }, zmena)).toBeNull();
    expect(potvrzeneNastaveni(null, zmena)).toBeNull();
  });

  it('při obnovení hlasu vyžaduje správnou mapu včetně zachování ostatních oddělení', () => {
    const hlas = { voice_id: 'PuvodniHlas000000', rychlost: 1 };
    const pred = { ...stav, hlas_oddeleni: { EKG: hlas, Echo: hlas } };
    const zmena = { hlas_oddeleni: { EKG: hlas } };
    expect(potvrzeneNastaveni(pred, zmena)).toBeNull();
    expect(potvrzeneNastaveni({ ...pred, hlas_oddeleni: {} }, zmena)).toBeNull();
    expect(potvrzeneNastaveni({ ...pred, ...zmena }, zmena)).toBeTruthy();
  });

  it('pro zapnutí oznámení vyžaduje HTTPS bez přístupových údajů, dotazu a fragmentu', () => {
    expect(platnyServerNtfy('https://nemocnice.example/oznameni')).toBe(true);
    for (const adresa of ['http://ntfy.sh', 'https://a:b@ntfy.sh', 'https://ntfy.sh/?', 'https://ntfy.sh/#',
      'https://ntfy.sh?cil=test', 'ntfy.sh', 'https://ntfy.sh/kanál se slovy']) expect(platnyServerNtfy(adresa)).toBe(false);
  });
});
