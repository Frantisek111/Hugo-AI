import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ChybaProvozu } from './podminky.js';
import { chybyVydani, overInstalaci, pripravProvoz } from './provoz/predStartem.js';
import { CHYBA_REZERVACE, rezervovatData } from './provoz/rezervaceDat.mjs';

try {
  // Úložiště při prvním načtení kopíruje vzory. Před jeho importem odlišíme
  // prázdnou instalaci od neúplné obnovy dat a ověříme skutečný režim po dotenv.
  const app = fs.realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  const { dist, data, chybaPortu } = await pripravProvoz(app);
  // Jiný port nechrání společná data. Rezervace platí i během ukončování serveru.
  try {
    await rezervovatData(data);
  } catch {
    throw new ChybaProvozu(CHYBA_REZERVACE);
  }
  // paths.ts musí i po přesměrování původního odkazu otevřít rezervovanou složku.
  process.env.HUGO_DATA_DIR = data;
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
