// Jen výslovně povolená místní ukázka. Konfiguraci ani přístupové údaje nemocnice nečteme.
import { readFileSync } from 'node:fs';
import { sMistnimDockerem, spustitZPrikazoveRadky } from './docker.mjs';

const JMENO = 'hugo-iris';
const ZNACKA = 'HUGO-DEMO-FHIR-OK';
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
  return sMistnimDockerem(env, spustit, { selhani: SELHANI, cas: CAS }, (docker, chyba) => {
    const inspect = ['container', 'inspect', '--format'];
    const id = docker([...inspect, '{{.Id}}', JMENO]);
    if (!/^[a-f0-9]{64}$/.test(id)) return chyba;
    if (!overit(docker([...inspect, KONTROLA, id]), id)) {
      return { ok: false, zprava: 'Kontejner neodpovídá běžící místní ukázce. Ověřte štítek, porty a svazek podle iris/README.md.' };
    }

    // Jeden příkaz pro terminál IRIS. Po chybě se nesmí samostatně vykonat poslední WRITE.
    const skript = readFileSync(new URL('./init/fhir-setup.script', import.meta.url), 'utf8');
    const prikaz = 'set hugoDemo=1  ' + skript.trim().split(/\r?\n/).map((s) => s.trim()).join('  ') + '\n';
    const vystup = docker(['exec', '-i', id, 'iris', 'session', 'IRIS', '-U', '%SYS'], { input: prikaz });
    const radky = vystup.split(/\r?\n/);
    if (radky.at(-1) !== ZNACKA || radky.indexOf(ZNACKA) !== radky.length - 1) return chyba;
    return { ok: true, zprava: 'V místní ukázce IRIS je v prostoru FHIRSERVER zaregistrována cesta /fhir/r4. Dostupnost přes HTTP ověřte samostatně.' };
  });
}

spustitZPrikazoveRadky(import.meta.url, nastavitFhir);
