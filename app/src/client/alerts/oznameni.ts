/**
 * Oznámení prohlížeče (Web Notifications API). Text nikdy neobsahuje slova ani jméno dítěte:
 * oznámení se může objevit na zamčené obrazovce. Podrobnosti vidí personál až po otevření aplikace.
 */
import { UROVEN_POPIS, type Upozorneni } from '@shared/udalosti';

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
    const n = new Notification(`HUGO Centrum: ${UROVEN_POPIS[u.uroven].toLowerCase()} upozornění`, {
      body: kde || 'Otevřete HUGO Centrum a zkontrolujte upozornění.',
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
