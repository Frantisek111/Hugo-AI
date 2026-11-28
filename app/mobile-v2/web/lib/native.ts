/**
 * Most do nativní aplikace pro Android (CentrumActivity, objekt window.HugoAndroid).
 * Na počítači nebo ve starší aplikaci most chybí a vše se tiše chová jako v prohlížeči.
 */

export type StavOznameni = 'povoleno' | 'zakazano' | 'kanal-vypnut' | 'neznamo';

interface HugoAndroidMost {
  /** displej zůstane rozsvícený (probíhající vyšetření) */
  keepAwake(on: boolean): void;
  /** po přihlášení hned zapne hlídání přivolání na pozadí, po odhlášení ho vypne */
  session(prihlaseno: boolean): void;
  /** barva systémových lišt podle tématu stránky */
  setChrome(barva: string, tmave: boolean): void;
  /** zapomene adresu centra a otevře úvodní obrazovku */
  changeServer(): void;
  serverAddress(): string;
  notificationState(): string;
  openNotificationSettings(): void;
  version(): string;
  haptic(druh: string): void;
}

declare global {
  interface Window {
    HugoAndroid?: HugoAndroidMost;
    /** Systémové tlačítko Zpět: true = stránka ho obsloužila (zavřela list, vrátila se o obrazovku). */
    hugoBack?: () => boolean;
  }
}

const most = (): HugoAndroidMost | undefined => (typeof window === 'undefined' ? undefined : window.HugoAndroid);

function bezpecne<T>(fn: (m: HugoAndroidMost) => T, nahrada: T): T {
  const m = most();
  if (!m) return nahrada;
  try {
    return fn(m);
  } catch {
    return nahrada;
  }
}

export const nativni = {
  dostupne: (): boolean => Boolean(most()),
  drzetDisplej: (on: boolean) => bezpecne((m) => m.keepAwake(on), undefined),
  relace: (prihlaseno: boolean) => bezpecne((m) => m.session(prihlaseno), undefined),
  barvaLisht: (barva: string, tmave: boolean) => bezpecne((m) => m.setChrome(barva, tmave), undefined),
  zmenitCentrum: () => bezpecne((m) => m.changeServer(), undefined),
  adresa: (): string => bezpecne((m) => m.serverAddress(), window.location.origin),
  oznameni: (): StavOznameni => {
    const s = bezpecne((m) => m.notificationState(), '');
    return s === 'povoleno' || s === 'zakazano' || s === 'kanal-vypnut' ? s : 'neznamo';
  },
  nastaveniOznameni: () => bezpecne((m) => m.openNotificationSettings(), undefined),
  verze: (): string | null => bezpecne((m) => m.version(), null),
  /** krátká odezva pod prstem; mimo Android vibrace prohlížeče, je-li k dispozici */
  hmat: (druh: 'tap' | 'potvrzeni' | 'varovani' = 'tap') => {
    if (most()) {
      bezpecne((m) => m.haptic(druh), undefined);
      return;
    }
    try {
      navigator.vibrate?.(druh === 'varovani' ? [30, 60, 30] : druh === 'potvrzeni' ? 20 : 8);
    } catch {
      /* bez vibrací */
    }
  },
};
