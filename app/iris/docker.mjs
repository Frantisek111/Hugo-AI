// Obě operace místní ukázky mají stejná pravidla pro spuštění Dockeru.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('../', import.meta.url));
const LIMIT_MS = 5 * 60_000;

export function sMistnimDockerem(env, spustit, zpravy, akce) {
  if (env.HUGO_DEMO !== '1' || !['', 'development', 'test'].includes((env.NODE_ENV ?? '').trim().toLowerCase())) {
    return { ok: false, zprava: 'Místní ukázka vyžaduje HUGO_DEMO=1 mimo produkční režim.' };
  }

  const konec = performance.now() + LIMIT_MS;
  const prostredi = Object.fromEntries(Object.entries(env).filter(([k]) =>
    /^(PATH|SYSTEMROOT|WINDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|XDG_RUNTIME_DIR|DOCKER_CONFIG)$/i.test(k)));
  const chyba = { ok: false, zprava: zpravy.selhani };
  const cas = { ok: false, zprava: zpravy.cas };

  function prikaz(args, { input, compose, kontext } = {}) {
    const zbyva = Math.floor(konec - performance.now());
    if (zbyva < 1) throw cas;
    const r = spustit('docker', args, {
      cwd: APP,
      env: { ...prostredi, ...compose, ...kontext },
      input, encoding: 'utf8', windowsHide: true, shell: false,
      timeout: input || compose ? zbyva : Math.min(zbyva, 10_000), killSignal: 'SIGKILL', maxBuffer: 256 * 1024,
    });
    if (r.error?.code === 'ETIMEDOUT' || performance.now() >= konec) throw cas;
    // Compose posílá běžný průběh na stderr. Žádný výstup příkazu nezobrazujeme.
    if (r.error || r.signal || r.status !== 0 || (!compose && r.stderr !== '') || typeof r.stdout !== 'string') throw chyba;
    return r.stdout.trimEnd();
  }

  try {
    // Místní socket připneme pro všechny další příkazy i při změně aktivního kontextu.
    if (env.DOCKER_HOST && env.DOCKER_CONTEXT) return chyba;
    const kontext = env.DOCKER_CONTEXT ? { DOCKER_CONTEXT: env.DOCKER_CONTEXT } : {};
    const host = env.DOCKER_HOST || prikaz(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { kontext });
    if (!/^(?:unix:\/\/\/[^\r\n\0]+|npipe:\/{4}\.\/pipe\/[A-Za-z0-9._-]+)$/.test(host)) return chyba;
    return akce((args, volby) => prikaz(['--host', host, ...args], volby), chyba);
  } catch (e) {
    return e === cas ? cas : chyba;
  }
}

export function spustitZPrikazoveRadky(url, akce) {
  if (!process.argv[1] || resolve(process.argv[1]) !== fileURLToPath(url)) return;
  const vysledek = akce(process.env, spawnSync);
  if (vysledek.ok) console.log(vysledek.zprava);
  else {
    console.error(vysledek.zprava);
    process.exitCode = 1;
  }
}
