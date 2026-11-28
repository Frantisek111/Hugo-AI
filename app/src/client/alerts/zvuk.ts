/**
 * Zvuk upozornění přes WebAudio (bez souborů). Prohlížeč dovolí zvuk až po prvním kliknutí nebo stisku klávesy,
 * proto je ctx.state "suspended", dokud se někdo stránky nedotkne; UI to umí zobrazit (stav()).
 */

/** normalni = důležité nebo informační přivolání, nalehave = naléhavé (jiný, ostřejší zvuk), eskalace = nikdo nešel včas */
export type Hladina = 'prosba' | 'normalni' | 'nalehave' | 'eskalace';

interface Ton {
  /** frekvence v Hz */
  f: number;
  /** začátek od spuštění vzoru v ms */
  od: number;
  /** délka v ms */
  delka: number;
}

/** Dvoutónové „ding-dong“: pozornost, ale ne poplach. */
const DING_DONG: Ton[] = [
  { f: 740, od: 0, delka: 260 },
  { f: 554, od: 300, delka: 360 },
];

/** FÁZE 6: prosba dítěte – měkká stoupavá dvojice, tichá a s dlouhou pauzou (pozornost bez poplachu). */
const PROSBA: Ton[] = [
  { f: 523, od: 0, delka: 240 },
  { f: 659, od: 280, delka: 420 },
];

/** Naléhavé přivolání: tři rychlé stoupavé tóny, jiné než u běžného přivolání, aby se daly rozeznat poslechem. */
const NALEHAVE: Ton[] = [
  { f: 880, od: 0, delka: 150 },
  { f: 1109, od: 190, delka: 150 },
  { f: 1319, od: 380, delka: 260 },
];

/** Eskalace: střídavé hlasité tóny, nejde je přeslechnout. */
const ESKALACE: Ton[] = [
  { f: 1047, od: 0, delka: 220 },
  { f: 698, od: 250, delka: 220 },
  { f: 1047, od: 500, delka: 220 },
  { f: 698, od: 750, delka: 220 },
];

const NASTAVENI: Record<Hladina, { vzor: Ton[]; hlasitost: number; perioda: number }> = {
  prosba: { vzor: PROSBA, hlasitost: 0.09, perioda: 12000 },
  normalni: { vzor: DING_DONG, hlasitost: 0.2, perioda: 3000 },
  nalehave: { vzor: NALEHAVE, hlasitost: 0.32, perioda: 1800 },
  eskalace: { vzor: ESKALACE, hlasitost: 0.55, perioda: 1300 },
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

/** Opakuje vzor, dokud se nezavolá zastavitAlarm(). Zavolání s jinou hladinou přepne zvuk, rytmus a hlasitost. */
export function spustitAlarm(hladina: Hladina): void {
  if (smycka != null && aktualni === hladina) return;
  zastavitAlarm();
  aktualni = hladina;
  const { vzor, hlasitost, perioda } = NASTAVENI[hladina];
  zahrat(vzor, hlasitost);
  smycka = window.setInterval(() => zahrat(vzor, hlasitost), perioda);
}

export function zastavitAlarm(): void {
  if (smycka != null) window.clearInterval(smycka);
  smycka = null;
  aktualni = null;
}
