import { describe, expect, it } from 'vitest';
import { PEVNE_TAJNE, type StavTajne } from '@shared/schema';
import { potvrzenaTajna, seznamTajnych, stavTajne } from './stavTajnych';

const profil = { nazev: 'Odběr', ssid: ' Síť A ' };
const wifi: StavTajne = { klic: 'WIFI_PASS_ODBER', profil, maska: '', nastaveno: false, revize: 'b'.repeat(64) };
const nove: StavTajne = { ...wifi, maska: '•••••', nastaveno: true, revize: 'a'.repeat(64) };
const pevne = PEVNE_TAJNE.map((klic) => ({ ...wifi, klic, profil: null }));

describe('seznam klíčů pro správce', () => {
  it('potřebuje úplný seznam a každou položku právě jednou', () => {
    const vse = [...pevne, wifi];
    expect(seznamTajnych(vse, [profil])).toEqual(vse);
    for (const seznam of [null, {}, [], pevne, [...vse, wifi], [pevne[0], ...vse.slice(0, -1)]]) {
      expect(seznamTajnych(seznam, [profil])).toBeNull();
    }
  });

  it('klíče služeb jsou dostupné i při střetu dvou profilů, společné heslo nikoli', () => {
    const kolize = [profil, { nazev: 'odber', ssid: 'B' }];
    expect(seznamTajnych(pevne, kolize)).toEqual(pevne);
    expect(seznamTajnych([...pevne, wifi], kolize)).toBeNull();
  });

  it('stejný klíč prostředí nestačí po přejmenování profilu nebo sítě', () => {
    for (const zmena of [{ nazev: 'odber' }, { ssid: 'Síť A' }, { ssid: 'Jiná' }]) {
      expect(seznamTajnych([...pevne, wifi], [{ ...profil, ...zmena }])).toBeNull();
      expect(potvrzenaTajna({ ...nove, profil: { ...profil, ...zmena } }, wifi)).toBeNull();
    }
  });

  it('nepropustí cizí klíče, chybné revize, hodnoty v masce ani přílohy', () => {
    for (const zmena of [
      { klic: 'DEVICE_TOKEN', profil: null }, { klic: 'STAFF_PIN', profil: null }, { klic: 'WIFI_PASS_CIZI' },
      { profil: null }, { klic: 'NTFY_TOPIC' }, { profil: { ...profil, heslo: 'ukazka' } },
      { revize: 'A'.repeat(64) }, { revize: 'a'.repeat(63) }, { maska: '•••••xy' }, { maska: '' },
      { hodnota: 'ukazka' }, { nastaveno: false },
    ]) expect(stavTajne({ ...nove, ...zmena })).toBeNull();
  });

  it('potvrzení první hodnoty musí změnit revizi a potvrdit vyplnění', () => {
    expect(potvrzenaTajna(nove, wifi)).toEqual(nove);
    expect(potvrzenaTajna(nove, nove)).toEqual(nove);
    for (const odpoved of [null, wifi, { ...nove, revize: wifi.revize }, { ...pevne[0], nastaveno: true, maska: '•••••' }]) {
      expect(potvrzenaTajna(odpoved, wifi)).toBeNull();
    }
  });
});
