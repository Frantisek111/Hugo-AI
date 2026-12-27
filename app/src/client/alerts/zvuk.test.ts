import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

function prostredi(AudioContext: unknown) {
  const okno = new EventTarget();
  vi.stubGlobal('window', Object.assign(okno, { AudioContext }));
  return okno;
}

describe('zvuk přivolání při předávání mezi aplikací a Androidem', () => {
  it('chyba při vytváření zvuku neshodí přivolání a neopakuje se při každém čtení', async () => {
    const chyba = vi.fn(function () { throw new Error('Zkušební chyba výstupu'); });
    prostredi(chyba);
    const { stavZvuku, zapnoutZvuk, pipnout } = await import('./zvuk');
    expect(stavZvuku()).toBe('nepodporovano');
    await zapnoutZvuk();
    expect(pipnout).not.toThrow();
    expect(chyba).toHaveBeenCalledTimes(1);
  });

  it('ihned oznámí pozastavení i obnovení a po odchodu přestane sledovat vstupy', async () => {
    class Kontext extends EventTarget {
      state = 'running';
      resume = vi.fn(async () => { this.state = 'running'; });
    }
    const c = new Kontext();
    const okno = prostredi(function () { return c; });
    const { sledovatZvuk, stavZvuku } = await import('./zvuk');
    const stavy: string[] = [];
    const odhlasit = sledovatZvuk(() => stavy.push(stavZvuku()));
    expect(stavZvuku()).toBe('pripraven');
    c.state = 'suspended';
    c.dispatchEvent(new Event('statechange'));
    expect(stavy).toEqual(['zablokovano']);
    okno.dispatchEvent(new Event('pointerdown'));
    await Promise.resolve();
    expect(stavy.at(-1)).toBe('pripraven');
    c.state = 'suspended';
    c.resume.mockRejectedValueOnce(new Error('Zvuk zůstává pozastavený'));
    okno.dispatchEvent(new Event('keydown'));
    await Promise.resolve();
    expect(stavZvuku()).toBe('zablokovano');
    odhlasit();
    const pocet = stavy.length;
    okno.dispatchEvent(new Event('pointerdown'));
    c.dispatchEvent(new Event('statechange'));
    expect(c.resume).toHaveBeenCalledTimes(2);
    expect(stavy).toHaveLength(pocet);
  });

  it('po selhání tónu přestane hlásit funkční zvuk', async () => {
    const c = Object.assign(new EventTarget(), {
      state: 'running', createOscillator: () => { throw new Error('Nedostupný výstup'); }, close: vi.fn(async () => {}),
    });
    prostredi(function () { return c; });
    const { sledovatZvuk, stavZvuku, pipnout } = await import('./zvuk');
    const upozornit = vi.fn();
    const odhlasit = sledovatZvuk(upozornit);
    expect(stavZvuku()).toBe('pripraven');
    expect(pipnout).not.toThrow();
    expect(upozornit).toHaveBeenCalledTimes(1);
    expect(stavZvuku()).toBe('nepodporovano');
    expect(c.close).toHaveBeenCalledTimes(1);
    odhlasit();
  });
});
