/**
 * Vygeneruje krátké zvuky do assets/sounds (WAV 22 kHz mono). Vlastní syntéza, žádné cizí nahrávky.
 *   npm run zvuky
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SR = 22050;
const cil = join(__dirname, '..', 'assets', 'sounds');
mkdirSync(cil, { recursive: true });

type Ton = { f: number; od: number; delka: number; hlasitost?: number; f2?: number; vlna?: 'sin' | 'tri' | 'sq' };

function vlna(typ: Ton['vlna'], faze: number) {
  const x = faze % 1;
  if (typ === 'tri') return 4 * Math.abs(x - 0.5) - 1;
  if (typ === 'sq') return x < 0.5 ? 0.6 : -0.6;
  return Math.sin(2 * Math.PI * x);
}

function syntetizovat(tony: Ton[], celkem: number): Float32Array {
  const out = new Float32Array(Math.ceil(celkem * SR));
  for (const t of tony) {
    const zac = Math.floor(t.od * SR);
    const n = Math.floor(t.delka * SR);
    let faze = 0;
    for (let i = 0; i < n && zac + i < out.length; i++) {
      const p = i / n;
      const f = t.f2 ? t.f + (t.f2 - t.f) * p : t.f;
      faze += f / SR;
      const utok = Math.min(1, i / (SR * 0.005));
      const dozvuk = Math.pow(1 - p, 2.2);
      out[zac + i] += vlna(t.vlna, faze) * utok * dozvuk * (t.hlasitost ?? 0.5);
    }
  }
  return out;
}

function wav(data: Float32Array): Buffer {
  const b = Buffer.alloc(44 + data.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + data.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + i * 2));
  return b;
}

const zvuky: Record<string, [Ton[], number]> = {
  // měkké „pop“ při stisku
  pop: [[{ f: 620, f2: 260, od: 0, delka: 0.07, hlasitost: 0.55 }], 0.08],
  // správná odpověď: dvojité cinknutí (kvinta)
  ding: [
    [
      { f: 1046.5, od: 0, delka: 0.35, hlasitost: 0.35 },
      { f: 1568, od: 0.07, delka: 0.45, hlasitost: 0.3 },
    ],
    0.55,
  ],
  // jemné „hmm“ pro špatnou odpověď, nic trestajícího
  hmm: [
    [
      { f: 392, od: 0, delka: 0.16, hlasitost: 0.3, vlna: 'tri' },
      { f: 330, od: 0.13, delka: 0.22, hlasitost: 0.3, vlna: 'tri' },
    ],
    0.38,
  ],
  // fanfára na konci: C E G C
  fanfara: [
    [
      { f: 523.25, od: 0, delka: 0.16, hlasitost: 0.28, vlna: 'sq' },
      { f: 659.25, od: 0.13, delka: 0.16, hlasitost: 0.28, vlna: 'sq' },
      { f: 783.99, od: 0.26, delka: 0.16, hlasitost: 0.28, vlna: 'sq' },
      { f: 1046.5, od: 0.39, delka: 0.6, hlasitost: 0.3, vlna: 'sq' },
      { f: 1318.5, od: 0.39, delka: 0.6, hlasitost: 0.12 },
    ],
    1.05,
  ],
  // bublinka při chycení kapky / gelu
  bublina: [[{ f: 300, f2: 900, od: 0, delka: 0.09, hlasitost: 0.45 }], 0.1],
  // nádech / výdech (stoupající a klesající šum tónu)
  nadech: [[{ f: 220, f2: 330, od: 0, delka: 0.5, hlasitost: 0.18, vlna: 'tri' }], 0.5],
  vydech: [[{ f: 330, f2: 196, od: 0, delka: 0.6, hlasitost: 0.18, vlna: 'tri' }], 0.6],
  // přicvaknutí nálepky
  cvak: [[{ f: 1400, f2: 900, od: 0, delka: 0.04, hlasitost: 0.4, vlna: 'sq' }], 0.05],
};

for (const [nazev, [tony, delka]] of Object.entries(zvuky)) {
  writeFileSync(join(cil, `${nazev}.wav`), wav(syntetizovat(tony, delka)));
  console.log('✓', nazev);
}
