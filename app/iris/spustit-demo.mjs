// Spuštění a příprava FHIR jsou oddělené kroky. Cíl ověřujeme před každým z nich.
import { sMistnimDockerem, spustitZPrikazoveRadky } from './docker.mjs';

const ZPRAVY = {
  selhani: 'Místní ukázku IRIS se nepodařilo spustit. Zkontrolujte Docker, projekt a svazek podle iris/README.md.',
  cas: 'Čas pro spuštění IRIS vypršel. Před dalším pokusem ověřte stav kontejneru a svazku podle iris/README.md.',
};

export function spustitDemo(env, spustit) {
  return sMistnimDockerem(env, spustit, ZPRAVY, (docker, chyba) => {
    // Původní projekt je pojmenovaný podle složky iris. Jeho název určuje i svazek.
    const projekt = env.COMPOSE_PROJECT_NAME || 'iris';
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(projekt) || /[\s\0]/.test(env.IRIS_IMAGE ?? '')) return chyba;
    const compose = {
      HUGO_DEMO: '1',
      COMPOSE_DISABLE_ENV_FILE: '1',
      COMPOSE_PROJECT_NAME: projekt,
    };
    if (env.IRIS_IMAGE) compose.IRIS_IMAGE = env.IRIS_IMAGE;
    docker(['compose', '-f', 'iris/docker-compose.yml', 'up', '-d'], { compose });
    return { ok: true, zprava: 'Docker přijal spuštění místní ukázky. Ověřte svazek a vyčkejte na start IRIS. Přípravu FHIR spusťte samostatně.' };
  });
}

spustitZPrikazoveRadky(import.meta.url, spustitDemo);
