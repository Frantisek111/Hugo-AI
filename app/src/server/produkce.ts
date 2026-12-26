import { access } from 'node:fs/promises';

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

await import('./index.js');
