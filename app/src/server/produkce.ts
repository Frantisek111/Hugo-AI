import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ChybaProvozu } from './podminky.js';
import { chybyVydani, overInstalaci, pripravProvoz } from './provoz/predStartem.js';

try {
  // Úložiště při prvním načtení kopíruje vzory. Před jeho importem odlišíme
  // prázdnou instalaci od neúplné obnovy dat a ověříme skutečný režim po dotenv.
  const app = fs.realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  const { dist, data, chybaPortu } = await pripravProvoz(app);
  overInstalaci(app, data);
  const [chyba] = chybyVydani(app, dist);
  if (chyba || chybaPortu) throw new ChybaProvozu(chyba || chybaPortu);
  const { adresaOddeleni } = await import('./mobil.js');
  if (process.env.HUGO_MOBIL === '1' && !adresaOddeleni()) {
    console.warn('Přístup z oddělení je vypnutý. Zkontrolujte adresu HTTPS v HUGO_MOBIL_ORIGIN.');
  }
  await import('./index.js');
} catch (e) {
  // Surová chyba může obsahovat část záznamu, hesla, adresu nebo cestu k souboru.
  console.error(e instanceof ChybaProvozu ? e.message : 'Centrum se nepodařilo spustit. Zkontrolujte nastavení, přístup ke složce dat a zálohu.');
  process.exit(1);
}
