/**
 * Oznámení prohlížeče (Web Notifications API). FÁZE 8: v textu je popis (co dítě potřebuje), nikdy citace (slova dítěte)
 * ani jméno dítěte: oznámení se může objevit na zamčené obrazovce. Citace je až v detailu aplikace.
 */
import { UROVEN_POPIS, type Upozorneni } from '@shared/udalosti';
import { textUpozorneni } from './text';

export type PovoleniOznameni = 'nepodporovano' | 'default' | 'granted' | 'denied';

export function povoleniOznameni(): PovoleniOznameni {
  if (typeof Notification === 'undefined') return 'nepodporovano';
  return Notification.permission;
}

export async function pozadatOPovoleni(): Promise<PovoleniOznameni> {
  if (typeof Notification === 'undefined') return 'nepodporovano';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function ukazOznameni(u: Upozorneni): void {
  if (povoleniOznameni() !== 'granted') return;
  const kde = [u.nazev_zarizeni, u.umisteni].filter(Boolean).join(', ');
  try {
    const co = u.prosba ? 'dítě prosí' : u.volat ? 'volá sestru' : `${UROVEN_POPIS[u.uroven].toLowerCase()} upozornění`;
    // FÁZE 11: krátký text (kratce ?? vzkaz ?? popis); bez popisu (soukromí) nic
    const popis = u.kratce?.trim() || u.vzkaz?.trim() || u.popis?.trim() ? textUpozorneni(u) : '';
    const n = new Notification(u.domov ? `HUGO Centrum: ${textUpozorneni(u)}` : `HUGO Centrum: ${kde || 'medvídek'}, ${co}`, {
      body: (!u.domov && popis) || 'Otevřete HUGO Centrum a zkontrolujte upozornění.',
      tag: u.id,
      requireInteraction: u.uroven === 'nalehave',
    });
    n.onclick = () => {
      window.focus();
      window.location.assign('/upozorneni');
      n.close();
    };
  } catch {
    /* některé prohlížeče oznámení z této stránky nedovolí; banner v aplikaci zůstává */
  }
}
