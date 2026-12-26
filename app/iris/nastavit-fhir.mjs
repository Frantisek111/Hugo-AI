// Jen výslovně povolená místní ukázka. Konfiguraci ani přístupové údaje nemocnice nečteme.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const JMENO = 'hugo-iris';
const ZNACKA = 'HUGO-DEMO-FHIR-OK';
const LIMIT_MS = 5 * 60_000;
const SELHANI = 'Přípravu FHIR se nepodařilo ověřit. Zkontrolujte místní ukázku podle iris/README.md.';
const CAS = 'Čas pro přípravu FHIR vypršel. Před dalším pokusem ověřte stav ukázky podle iris/README.md.';

// Docker vrátí pouze kontrolované údaje, nikoli celý obsah prostředí kontejneru.
const KONTROLA = '[{{json .Id}},{{json .Name}},{{json .State.Status}},'
  + '{{json (index .Config.Labels "cz.hugo.iris-demo")}},{{json (index .Config.Labels "com.docker.compose.service")}},'
  + '{{json .HostConfig.RestartPolicy.Name}},{{json .NetworkSettings.Ports}}]';

function mistniPorty(porty) {
  const aktivni = Object.entries(porty).filter(([, vazby]) => vazby !== null);
  return aktivni.length === 2 && ['1972', '52773'].every((port) => {
    const vazby = porty[port + '/tcp'];
    return Array.isArray(vazby) && vazby.length === 1
      && vazby[0].HostIp === '127.0.0.1' && vazby[0].HostPort === port;
  });
}

function overit(text, id) {
  const data = JSON.parse(text);
  if (!Array.isArray(data) || data.length !== 7) return false;
  const [nalezeny, jmeno, stav, demo, sluzba, restart, porty] = data;
  return nalezeny === id && jmeno === '/' + JMENO && stav === 'running'
    && demo === '1' && sluzba === 'iris' && restart === 'no' && mistniPorty(porty);
}

export function nastavitFhir(env, spustit) {
  if (env.HUGO_DEMO !== '1' || !['', 'development', 'test'].includes((env.NODE_ENV ?? '').trim().toLowerCase())) {
    return { ok: false, zprava: 'Příprava FHIR je jen pro místní ukázku s HUGO_DEMO=1 mimo produkční režim.' };
  }

  const konec = performance.now() + LIMIT_MS;
  const prostredi = Object.fromEntries(Object.entries(env).filter(([k]) =>
    /^(PATH|SYSTEMROOT|WINDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|XDG_RUNTIME_DIR|DOCKER_CONFIG)$/i.test(k)));
  const chyba = { ok: false, zprava: SELHANI };
  const cas = { ok: false, zprava: CAS };

  function docker(args, input, kontext = false) {
    const zbyva = Math.floor(konec - performance.now());
    if (zbyva < 1) throw cas;
    const r = spustit('docker', args, {
      env: kontext && env.DOCKER_CONTEXT ? { ...prostredi, DOCKER_CONTEXT: env.DOCKER_CONTEXT } : prostredi,
      input, encoding: 'utf8', windowsHide: true, shell: false,
      timeout: input ? zbyva : Math.min(zbyva, 10_000), killSignal: 'SIGKILL', maxBuffer: 256 * 1024,
    });
    if (r.error?.code === 'ETIMEDOUT' || performance.now() >= konec) throw cas;
    if (r.error || r.signal || r.status !== 0 || r.stderr !== '' || typeof r.stdout !== 'string') throw chyba;
    return r.stdout.trimEnd();
  }

  try {
    // Místní socket připneme pro všechny další příkazy i při změně aktivního kontextu.
    if (env.DOCKER_HOST && env.DOCKER_CONTEXT) return chyba;
    const host = env.DOCKER_HOST || docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], undefined, true);
    if (!/^(?:unix:\/\/\/[^\r\n\0]+|npipe:\/{4}\.\/pipe\/[A-Za-z0-9._-]+)$/.test(host)) return chyba;
    const inspect = ['--host', host, 'container', 'inspect', '--format'];
    const id = docker([...inspect, '{{.Id}}', JMENO]);
    if (!/^[a-f0-9]{64}$/.test(id)) return chyba;
    if (!overit(docker([...inspect, KONTROLA, id]), id)) {
      return { ok: false, zprava: 'Kontejner neodpovídá běžící místní ukázce. Ověřte štítek, porty a svazek podle iris/README.md.' };
    }

    // Jeden příkaz pro terminál IRIS. Po chybě se nesmí samostatně vykonat poslední WRITE.
    const skript = readFileSync(new URL('./init/fhir-setup.script', import.meta.url), 'utf8');
    const prikaz = 'set hugoDemo=1  ' + skript.trim().split(/\r?\n/).map((s) => s.trim()).join('  ') + '\n';
    const vystup = docker(['--host', host, 'exec', '-i', id, 'iris', 'session', 'IRIS', '-U', '%SYS'], prikaz);
    const radky = vystup.split(/\r?\n/);
    if (radky.at(-1) !== ZNACKA || radky.indexOf(ZNACKA) !== radky.length - 1) return chyba;
    return { ok: true, zprava: 'V místní ukázce IRIS je v prostoru FHIRSERVER zaregistrována cesta /fhir/r4. Dostupnost přes HTTP ověřte samostatně.' };
  } catch (e) {
    return e === cas ? cas : chyba;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const vysledek = nastavitFhir(process.env, spawnSync);
  if (vysledek.ok) console.log(vysledek.zprava);
  else {
    console.error(vysledek.zprava);
    process.exitCode = 1;
  }
}
