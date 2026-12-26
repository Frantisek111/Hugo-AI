import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import YAML from 'yaml';

// Použijeme běžnou registraci účtů a skutečná úložiště, jen zrychlíme výpočet v testu.
vi.mock('./hesla.js', async (puvodni) => ({ ...await puvodni<typeof import('./hesla.js')>(), COST: 4 }));

const sestra = { jmeno: 'Testovací sestra', osobni_cislo: 'S01', role: 'sestra' as const, oddeleni: ['Odběry'] };

async function centrum() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hugo-ucty-oddeleni-'));
  const app = Fastify();
  onTestFinished(async () => {
    await app.close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
    rmSync(dir, { recursive: true, force: true });
  });
  // Cesty k datům se vypočítají při importu. Žádné skutečné nastavení ani účty.
  vi.stubEnv('HUGO_DATA_DIR', dir);
  const { DATA_DIR, NASTAVENI_VZOR, NASTAVENI_YAML, ZARIZENI_YAML } = await import('../paths.js');
  expect(DATA_DIR).toBe(dir);
  const { spustitUcty } = await import('./index.js');
  const { COOKIE } = await import('./pristup.js');
  const vzor = YAML.parse(readFileSync(NASTAVENI_VZOR, 'utf8'));
  const nastavit = (oddeleni: string[]) => writeFileSync(NASTAVENI_YAML, YAML.stringify({ ...vzor, oddeleni, hlas_oddeleni: {} }));
  nastavit(['Odběry', 'EKG']);
  writeFileSync(ZARIZENI_YAML, 'zarizeni: []\n');
  const sluzba = await spustitUcty(app);
  const heslo = 'heslo-pro-test';
  const { stav, token } = await sluzba.prvniSpravce({ jmeno: 'Správce testu', osobni_cislo: 'A01', heslo, heslo2: heslo });
  const headers = { cookie: COOKIE + '=' + token };
  function bezZapisu() {
    const obsah = (soubor: string) => readFileSync(path.join(dir, soubor));
    const ucty = obsah('uzivatele.json');
    const audit = obsah('audit.jsonl');
    const seznam = sluzba.seznam();
    return () => {
      expect(sluzba.seznam()).toEqual(seznam);
      expect(obsah('uzivatele.json').equals(ucty)).toBe(true);
      expect(obsah('audit.jsonl').equals(audit)).toBe(true);
    };
  }
  return { app, headers, sluzba, spravce: stav.uzivatel!, nastavit, bezZapisu };
}

describe('Přiřazení oddělení k účtu', () => {
  it('po odebrání oddělení během výpočtu PINu nezaloží účet ani nezabere osobní číslo', async () => {
    const { sluzba, spravce, nastavit, bezZapisu } = await centrum();
    const overit = bezZapisu();
    const hesla = await import('./hesla.js');
    const hashovat = hesla.hashovat;
    // Po výpočtu hesla, ale ještě před dokončením PINu. Nečekáme na časovač ani hlídač YAML.
    vi.spyOn(hesla, 'hashovat').mockImplementationOnce(hashovat).mockImplementationOnce((pin, cena) => {
      const vypocet = hashovat(pin, cena);
      nastavit(['EKG']);
      return vypocet;
    });
    const zapis = sluzba.vytvorit(spravce, { ...sestra, pin: '1234', oddeleni: ['EKG', 'Odběry'] });
    await expect(zapis).rejects.toMatchObject({ statusCode: 400, pole: { oddeleni: expect.stringContaining('oddělení') } });
    overit();
    const { uzivatel } = await sluzba.vytvorit(spravce, { ...sestra, oddeleni: [' EKG ', 'EKG'] });
    expect(uzivatel.oddeleni).toEqual(['EKG']);
  });

  it('neuloží změnu jména ani části seznamu, když jedno oddělení chybí', async () => {
    const { app, headers, sluzba, spravce, nastavit, bezZapisu } = await centrum();
    const { uzivatel, docasne_heslo } = await sluzba.vytvorit(spravce, sestra);
    const { token } = await sluzba.prihlasit(sestra.osobni_cislo, docasne_heslo);
    const overit = bezZapisu();
    nastavit(['Odběry']);
    const odpoved = await app.inject({
      method: 'PUT', url: '/api/uzivatele/' + uzivatel.id, headers,
      payload: { jmeno: 'Nové jméno', oddeleni: ['Odběry', 'EKG'] },
    });
    expect(odpoved.statusCode).toBe(400);
    expect(odpoved.json().pole.oddeleni).toContain('oddělení');
    overit();
    expect(sluzba.stav(token).uzivatel?.oddeleni).toEqual(['Odběry']);
  });

  it('starší přiřazení neblokuje přihlášení, pro opětovnou aktivaci se musí opravit', async () => {
    const { sluzba, spravce, nastavit, bezZapisu } = await centrum();
    const { uzivatel, docasne_heslo } = await sluzba.vytvorit(spravce, sestra);
    nastavit(['EKG']);
    const { token } = await sluzba.prihlasit(sestra.osobni_cislo, docasne_heslo);
    expect(sluzba.stav(token).uzivatel?.id).toBe(uzivatel.id);
    sluzba.deaktivovat(spravce, uzivatel.id);
    const overit = bezZapisu();
    expect(() => sluzba.upravit(spravce, uzivatel.id, { jmeno: 'Jen jiné jméno' })).toThrow(/oddělení/);
    expect(() => sluzba.aktivovat(spravce, uzivatel.id)).toThrow(/oddělení/);
    overit();
    sluzba.upravit(spravce, uzivatel.id, { oddeleni: ['EKG'] });
    expect(sluzba.aktivovat(spravce, uzivatel.id)).toMatchObject({ aktivni: true, oddeleni: ['EKG'] });
  });

  it('správce může pracovat bez oddělení, změna na sestru vyžaduje platný výběr', async () => {
    const { sluzba, spravce, nastavit, bezZapisu } = await centrum();
    nastavit([]);
    const { uzivatel } = await sluzba.vytvorit(spravce, { ...sestra, role: 'spravce' });
    expect(uzivatel.oddeleni).toEqual([]);
    const overit = bezZapisu();
    expect(() => sluzba.upravit(spravce, uzivatel.id, { role: 'sestra', oddeleni: ['EKG'] })).toThrow(/oddělení/);
    overit();
    nastavit(['EKG']);
    expect(sluzba.upravit(spravce, uzivatel.id, { role: 'sestra', oddeleni: ['EKG'] })).toMatchObject({ role: 'sestra', oddeleni: ['EKG'] });
  });
});
