// Jednorázově založí FHIR R4 endpoint /fhir/r4 v kontejneru hugo-iris (npm run iris:fhir). Opakované spuštění nic nepokazí.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const skript = readFileSync(fileURLToPath(new URL('./init/fhir-setup.script', import.meta.url)), 'utf8');
console.log('Zakládám FHIR server v IRIS (první spuštění trvá několik minut)…');
const r = spawnSync('docker', ['exec', '-i', 'hugo-iris', 'iris', 'session', 'IRIS', '-U', '%SYS'], { input: skript, encoding: 'utf8', maxBuffer: 1 << 24 });
if (r.error) {
  console.error('Docker se nepodařilo spustit. Běží Docker Desktop a kontejner hugo-iris (docker compose up -d)?');
  process.exit(1);
}
const vystup = `${r.stdout ?? ''}${r.stderr ?? ''}`;
const hotovo = vystup.includes('HUGO: FHIR endpoint');
console.log(hotovo ? 'Hotovo: FHIR R4 běží na http://localhost:52773/fhir/r4 (namespace FHIRSERVER).' : vystup.slice(-2000));
process.exit(hotovo ? 0 : 1);
