import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ChybaProvozu } from './podminky.js';
import { overInstalaci, pripravProvoz, rezervovatProCentrum, ukoncitPoChybe, zkontrolovatVydani } from './provoz/predStartem.js';

try {
  if (process.platform !== 'win32') process.umask(0o077);
  // Úložiště při prvním načtení kopíruje vzory. Před jeho importem odlišíme
  // prázdnou instalaci od neúplné obnovy dat a ověříme skutečný režim po dotenv.
  const app = fs.realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  const { dist, data, chybaPortu } = await pripravProvoz(app);
  await rezervovatProCentrum(data);
  overInstalaci(app, data);
  const { chyby, web } = zkontrolovatVydani(app, dist);
  if (!web) throw new ChybaProvozu(chyby[0]);
  if (chybaPortu) throw new ChybaProvozu(chybaPortu);
  const { adresaOddeleni } = await import('./mobil.js');
  if (process.env.HUGO_MOBIL === '1' && !adresaOddeleni()) {
    console.warn('Přístup z oddělení je vypnutý. Zkontrolujte adresu HTTPS v HUGO_MOBIL_ORIGIN.');
  }
  const { spustitCentrum } = await import('./spustit.js');
  await spustitCentrum(web);
} catch (e) {
  ukoncitPoChybe(e);
}
