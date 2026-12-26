import { access } from 'node:fs/promises';
import { ChybaProvozu } from './podminky.js';

// Nastavit před načtením serveru a jeho modulů, stejně na Windows i Linuxu.
process.env.NODE_ENV = 'production';
if (process.env.HUGO_ENV_FILE) process.env.DOTENV_CONFIG_PATH = process.env.HUGO_ENV_FILE;
await import('dotenv/config');
const { adresaOddeleni } = await import('./mobil.js');
if (process.env.HUGO_MOBIL === '1' && !adresaOddeleni()) {
  console.warn('Přístup z oddělení je vypnutý. Zkontrolujte adresu HTTPS v HUGO_MOBIL_ORIGIN.');
}

try {
  await access(new URL('../../dist/index.html', import.meta.url));
  await access(new URL('../../dist/mobile-v2/web/index.html', import.meta.url));
} catch {
  console.error('Chybí sestavené rozhraní HUGO Centra. Ve složce app spusťte npm run build a potom npm start.');
  process.exit(1);
}

try {
  const port = Number(process.env.HUGO_API_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new ChybaProvozu('Zadejte HUGO_API_PORT v rozsahu 1024 až 65535.');
  await import('./index.js');
} catch (e) {
  // Surová chyba může obsahovat část záznamu, hesla, adresu nebo cestu k souboru.
  console.error(e instanceof ChybaProvozu ? e.message : 'Centrum se nepodařilo spustit. Zkontrolujte nastavení, přístup ke složce dat a zálohu.');
  process.exit(1);
}
