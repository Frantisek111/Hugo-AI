import { createServer } from 'node:net';

/** Jediným číslem se přemístí web, API a brána společně. Hostitel vždy zůstává místní. */
export function porty(prvni) {
  if (prvni === undefined || prvni === '') return { web: 5193, api: 8797, brana: 3021 };
  if (!/^\d{5}$/.test(prvni) || Number(prvni) < 10000 || Number(prvni) > 65533) {
    throw new Error('Zadejte HUGO_E2E_PORT jako celé číslo od 10000 do 65533.');
  }
  const web = Number(prvni);
  return { web, api: web + 1, brana: web + 2 };
}

export const PORTY = porty(process.env.HUGO_E2E_PORT);

/** Než spustíme procesy nebo jim pošleme zkušební údaje, ověříme dostupnost všech portů. */
export async function overitPorty(cile) {
  const otevrene = [];
  try {
    for (const port of Object.values(cile)) {
      const server = createServer();
      await new Promise((ok, chyba) => {
        server.once('error', () => chyba(new Error(
          `Zkušební port ${port} není dostupný. Vyberte tři volné porty pomocí HUGO_E2E_PORT.`,
        )));
        server.listen({ host: '127.0.0.1', port, exclusive: true }, ok);
      });
      otevrene.push(server);
    }
  } finally {
    await Promise.all(otevrene.map(server => new Promise(ok => server.close(ok))));
  }
}
