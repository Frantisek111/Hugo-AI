/**
 * Zvuk upozornění přes WebAudio (bez souborů). Prohlížeč dovolí zvuk až po prvním kliknutí nebo stisku klávesy,
 * proto je ctx.state "suspended", dokud se někdo stránky nedotkne; UI to umí zobrazit (stav()).
 */

type Hladina = 'normalni' | 'eskalace';

interface Ton {
  /** frekvence v Hz */
  f: number;
  /** začátek od spuštění vzoru v ms */
  od: number;
  /** délka v ms */
  delka: number;
}

/** Dvoutónové „ding-dong": naléhavé, ale ne ostré. */
const VZOR: Ton[] = [
  { f: 740, od: 0, delka: 260 },
  { f: 554, od: 300, delka: 360 },
];

const NASTAVENI: Record<Hladina, { hlasitost: number; perioda: number }> = {
  normalni: { hlasitost: 0.14, perioda: 2600 },
  eskalace: { hlasitost: 0.4, perioda: 1300 },
};

let ctx: AudioContext | null = null;
let smycka: number | null = null;
let aktualni: Hladina | null = null;

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

function zahrat(vzor: Ton[], hlasitost: number) {
  const c = context();
  if (!c || c.state !== 'running') return;
  const t0 = c.currentTime;
  for (const ton of vzor) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = ton.f;
    const start = t0 + ton.od / 1000;
    const konec = start + ton.delka / 1000;
    // krátký náběh a doznění, ať to necvakne
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(hlasitost, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, konec);
    osc.connect(gain).connect(c.destination);
    osc.start(start);
    osc.stop(konec + 0.05);
  }
}

/** Odemkne zvuk po první interakci uživatele. Volá se jednou při startu aplikace. */
export function odemknoutZvukPriInterakci(): void {
  const odemknout = () => {
    const c = context();
    if (c && c.state === 'suspended') void c.resume();
    if (c?.state === 'running') {
      window.removeEventListener('pointerdown', odemknout);
      window.removeEventListener('keydown', odemknout);
    }
  };
  window.addEventListener('pointerdown', odemknout);
  window.addEventListener('keydown', odemknout);
}

export type StavZvuku = 'nepodporovano' | 'zablokovano' | 'pripraven';

export function stavZvuku(): StavZvuku {
  const c = context();
  if (!c) return 'nepodporovano';
  return c.state === 'running' ? 'pripraven' : 'zablokovano';
}

/** Jedno krátké pípnutí pro „důležité". */
export function pipnout(): void {
  zahrat([{ f: 660, od: 0, delka: 280 }], 0.12);
}

/** Opakuje vzor, dokud se nezavolá zastavitAlarm(). Zavolání s jinou hladinou přepne rytmus a hlasitost. */
export function spustitAlarm(hladina: Hladina): void {
  if (smycka != null && aktualni === hladina) return;
  zastavitAlarm();
  aktualni = hladina;
  const { hlasitost, perioda } = NASTAVENI[hladina];
  zahrat(VZOR, hlasitost);
  smycka = window.setInterval(() => zahrat(VZOR, hlasitost), perioda);
}

export function zastavitAlarm(): void {
  if (smycka != null) window.clearInterval(smycka);
  smycka = null;
  aktualni = null;
}
