/// <reference types="node" />
/** Testy běží v Node. Nahradíme pouze nativní rozhraní, úložiště aplikace i síťový klient jsou skutečné. */
import { createRequire } from 'node:module';

const nacti = createRequire(__filename);
export function nahradit(nazev: string, exports: unknown) {
  const id = nacti.resolve(nazev);
  nacti.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}

export const klic = 'hugo-nebojim-se/v1';
export const klicMazani = 'hugo-nebojim-se/mazani';
export const disk = new Map<string, string>();
export const uloziste = {
  async getItem(k: string) { return disk.get(k) ?? null; },
  async setItem(k: string, v: string) { disk.set(k, v); },
  async removeItem(k: string) { disk.delete(k); },
};
nahradit('@react-native-async-storage/async-storage', uloziste);

export const klicenka = new Map<string, string>();
export const secureStore = {
  async getItemAsync(k: string) { return klicenka.get(k) ?? null; },
  async setItemAsync(k: string, v: string) { klicenka.set(k, v); },
  async deleteItemAsync(k: string) { klicenka.delete(k); },
};
nahradit('expo-secure-store', secureStore);

export const pozadi = new Set<(stav: string) => void>();
export const appState = {
  currentState: 'active',
  zmenit(stav: string) {
    appState.currentState = stav;
    for (const fn of [...pozadi]) fn(stav);
  },
  addEventListener(_nazev: string, fn: (s: string) => void) {
    pozadi.add(fn);
    return { remove() { pozadi.delete(fn); } };
  },
};
nahradit('react-native', { AppState: appState });

export const oznameni: unknown[] = [];
export const pristupKOznameni = {
  setNotificationHandler() {},
  async getPermissionsAsync() { return { granted: true }; },
  async requestPermissionsAsync() {},
  async scheduleNotificationAsync(z: unknown) { oznameni.push(z); },
  async dismissAllNotificationsAsync() { oznameni.length = 0; },
  async cancelAllScheduledNotificationsAsync() {},
};
nahradit('expo-notifications', pristupKOznameni);

/** Nový proces nemá původní zámky ani přísliby. Nativní úložiště telefonu mu zůstávají. */
export function studenyStart() {
  const moduly = ['store/store', 'net/api', 'net/zive', 'net/domov', 'net/soukromi'];
  const puvodni = moduly.map((nazev) => {
    const id = nacti.resolve(`../src/${nazev}.ts`);
    return { id, modul: nacti.cache[id] };
  });
  try {
    for (const { id } of puvodni) delete nacti.cache[id];
    const postup = nacti('../src/store/store.ts') as typeof import('../src/store/store');
    const soukromi = nacti('../src/net/soukromi.ts') as typeof import('../src/net/soukromi');
    return { ...postup, smazatTelefon: soukromi.smazatTelefon };
  } finally {
    for (const { id, modul } of puvodni) {
      if (modul) nacti.cache[id] = modul;
      else delete nacti.cache[id];
    }
  }
}

export class TestSocket {
  static vsechny: TestSocket[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  zavreny = false;
  constructor(readonly url: string) { TestSocket.vsechny.push(this); }
  prijmout(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }); }
  close(code = 1000) { this.zavreny = true; this.onclose?.({ code }); }
}

export const dotazy: { url: string; init: RequestInit }[] = [];
export function sit(handler: (url: string, init: RequestInit) => Promise<Response> | Response) {
  dotazy.length = 0;
  TestSocket.vsechny.length = 0;
  globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
  globalThis.fetch = async (vstup, init = {}) => {
    const url = String(vstup);
    dotazy.push({ url, init });
    return handler(url, init);
  };
}

export const krok = () => new Promise<void>((resolve) => setImmediate(resolve));
export function zpozdeni<T = Response>() {
  let vyresit!: (r: T) => void;
  let odmitnout!: (e: Error) => void;
  const ceka = new Promise<T>((resolve, reject) => {
    vyresit = resolve;
    odmitnout = reject;
  });
  return { ceka, vyresit, odmitnout };
}
