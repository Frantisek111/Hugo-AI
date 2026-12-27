import { fileURLToPath } from 'node:url';
import { ChybaProvozu, produkce } from './podminky.js';
import { rezervovatProCentrum, ukoncitPoChybe } from './provoz/predStartem.js';
import { umisteni } from './provoz/rezervaceDat.mjs';

function overVyvoj() {
  if (produkce()) throw new ChybaProvozu('Pro provoz Centra použijte npm start.');
}

try {
  // Dotenv může režim změnit oběma směry. Ladicí výpis by mohl prozradit cestu k nastavení.
  overVyvoj();
  delete process.env.DOTENV_CONFIG_DEBUG;
  const argumenty = process.argv;
  process.argv = argumenty.filter((arg, i) => i < 2 || !arg.startsWith('dotenv_config_debug='));
  await import('dotenv/config');
  overVyvoj();
  process.argv = argumenty;

  const data = umisteni(process.env.HUGO_DATA_DIR || fileURLToPath(new URL('../../data/', import.meta.url)));
  await rezervovatProCentrum(data);
  const { spustitCentrum } = await import('./spustit.js');
  await spustitCentrum();
} catch (e) {
  ukoncitPoChybe(e);
}
