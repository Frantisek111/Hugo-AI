import { describe, expect, it } from 'vitest';
import { Settings, FirmwareConfig } from '@shared/schema';
import { NovyUzivatel, PrvniSpravce } from '@shared/ucty';
import { chybaPole, platnaAdresaBrany } from './overeni';

describe('Česká validace nastavení', () => {
  it('napoví, jak opravit jednotlivá pole účtu', () => {
    const r = NovyUzivatel.safeParse({ jmeno: '', osobni_cislo: 'ě', pin: '1', oddeleni: [] });
    if (r.success) throw new Error('Neplatné údaje uživatele prošly kontrolou.');
    expect(r.error.issues.map(chybaPole)).toEqual([
      'Zadejte jméno a příjmení.', expect.stringContaining('2 až 30 znaků'),
      'Zadejte čtyřmístný PIN.', expect.stringContaining('oddělení'),
    ]);
    const heslo = PrvniSpravce.safeParse({ jmeno: 'Test', osobni_cislo: '01', heslo: '', heslo2: '' });
    expect(!heslo.success && chybaPole(heslo.error.issues[0])).toBe('Zadejte alespoň 8 znaků.');
  });

  it('vysvětlí neplatné údaje i bez výchozích zpráv schématu', () => {
    const r = Settings.shape.upozorneni.safeParse({ retence_hodin: 721, eskalace_s: 2, ntfy_server: 'adresa' });
    if (r.success) throw new Error('Neplatné nastavení prošlo kontrolou.');
    expect(r.error.issues.map(chybaPole)).toEqual([
      'Zadejte nejvýše 720.', 'Zadejte alespoň 30.', 'Zadejte úplnou adresu serveru včetně https:// nebo http://.',
    ]);
  });

  it('uvede správný rozsah, celá čísla a českou desetinnou čárku', () => {
    const r = Settings.shape.brana.safeParse({ port: 1024.5 });
    expect(!r.success && chybaPole(r.error.issues[0])).toBe('Zadejte celé číslo.');
    const hlas = FirmwareConfig.shape.VOICE_SPEED.safeParse(1.3);
    expect(!hlas.success && chybaPole(hlas.error.issues[0])).toBe('Zadejte nejvýše 1,2.');
    const prazdne = Settings.shape.upozorneni.safeParse({ eskalace_s: null });
    expect(!prazdne.success && chybaPole(prazdne.error.issues[0])).toBe('Zadejte číslo.');
  });

  it('rozliší adresu brány od neplatného portu, cesty nebo přihlašovacích údajů', () => {
    for (const url of ['http://192.168.1.50:3001', 'https://centrum.test/', 'https://[::1]:3001']) expect(platnaAdresaBrany(url)).toBe(true);
    for (const cast of ['adresa:0', 'adresa:70000', 'adresa:abc', 'adresa:', 'jmeno@adresa', 'adresa/api', 'adresa?x=1', 'adresa#x']) {
      expect(platnaAdresaBrany('http://' + cast)).toBe(false);
    }
  });
});
