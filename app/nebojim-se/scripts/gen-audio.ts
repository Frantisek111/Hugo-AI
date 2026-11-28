/**
 * Namluví Maxovy věty přes ElevenLabs do assets/audio/<id>.mp3 a zapíše src/audio/hlas.ts.
 * Klíče jen v .env (ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID), nikdy v aplikaci.
 *   npm run audio            jen chybějící soubory
 *   npm run audio -- --vse   přegenerovat všechno
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hlasoveTexty } from '../src/audio/texty';

const koren = join(__dirname, '..');
const slozka = join(koren, 'assets', 'audio');
mkdirSync(slozka, { recursive: true });

function env(): Record<string, string> {
  const soubor = join(koren, '.env');
  const o: Record<string, string> = { ...(process.env as Record<string, string>) };
  if (existsSync(soubor)) {
    for (const r of readFileSync(soubor, 'utf8').split(/\r?\n/)) {
      const m = r.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !o[m[1]]) o[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return o;
}

async function main() {
  const e = env();
  const klic = e.ELEVENLABS_API_KEY;
  const hlasId = e.ELEVENLABS_VOICE_ID;
  const model = e.ELEVENLABS_MODEL || 'eleven_multilingual_v2';
  const vse = process.argv.includes('--vse');
  const texty = hlasoveTexty();

  if (!klic || !hlasId) {
    console.log('Chybí ELEVENLABS_API_KEY nebo ELEVENLABS_VOICE_ID v .env. Jen zapisuji hlas.ts podle existujících souborů.');
  } else {
    for (const [id, text] of Object.entries(texty)) {
      const cil = join(slozka, `${id}.mp3`);
      if (existsSync(cil) && !vse) continue;
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${hlasId}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': klic, 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify({
          text,
          model_id: model,
          language_code: model.includes('flash') ? 'cs' : undefined,
          voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.25 },
        }),
      });
      if (!res.ok) {
        console.error(`✗ ${id}: HTTP ${res.status} ${await res.text()}`);
        continue;
      }
      writeFileSync(cil, Buffer.from(await res.arrayBuffer()));
      console.log(`✓ ${id}`);
    }
  }

  const soubory = new Set(readdirSync(slozka).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)));
  const radky = Object.keys(texty)
    .filter((id) => soubory.has(id))
    .map((id) => `  '${id}': require('../../assets/audio/${id}.mp3'),`);
  writeFileSync(
    join(koren, 'src', 'audio', 'hlas.ts'),
    `// Vygenerováno skriptem scripts/gen-audio.ts. Neupravovat ručně.\n// Chybějící věty aplikace přečte hlasem telefonu (cs-CZ).\nexport const hlas: Record<string, number> = {\n${radky.join('\n')}${radky.length ? '\n' : ''}};\n`,
  );
  console.log(`hlas.ts: ${radky.length} z ${Object.keys(texty).length} vět nahráno`);
}

void main();
