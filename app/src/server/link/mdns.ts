/** Inzerce služby _hugo._tcp přes mDNS. Doplněk k UDP hledání: když selže, aplikace běží dál. */
import os from 'node:os';
import Bonjour from 'bonjour-service';

export function inzerovatMdns(port: number): () => Promise<void> {
  const ohlas = () => console.warn('mDNS inzerce selhala, medvídci aplikaci najdou přes UDP hledání.');
  try {
    // bez vlastní obsluhy chyb knihovna vyhodí výjimku a shodí server
    const bonjour = new Bonjour(undefined, ohlas);
    // port v názvu: druhá aplikace na stejném počítači nekoliduje se jménem první
    bonjour.publish({ name: `HUGO Centrum (${os.hostname()}:${port})`, type: 'hugo', protocol: 'tcp', port }).on('error', ohlas);
    return () => new Promise<void>((ok) => {
      const konec = () => { clearTimeout(pojistka); bonjour.destroy(); ok(); };
      const pojistka = setTimeout(konec, 1000);
      bonjour.unpublishAll(konec);
    });
  } catch {
    ohlas();
    return async () => {};
  }
}
