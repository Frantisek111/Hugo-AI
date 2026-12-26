/** Oznámení zůstává na zamčeném zařízení. Patří do něj pouze druh hlášení, bez údajů z návštěvy. */
import { UROVEN_POPIS, type Upozorneni } from '@shared/udalosti';
import { jePrivolani } from './privolani';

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
  try {
    const co = u.domov ? 'Naléhavé upozornění z domova'
      : u.neurcene ? 'Upozornění bez ověřené návštěvy'
      : u.predchozi ? 'Upozornění z dřívější návštěvy'
      : u.prosba ? 'Prosba dítěte' : jePrivolani(u) ? 'Přivolání sestry' : 'Upozornění';
    const nadpis = u.id === 'zkouska' ? 'Zkouška oznámení' : `${co} · ${UROVEN_POPIS[u.uroven]}`;
    const n = new Notification(`HUGO Centrum · ${nadpis}`, {
      body: u.id === 'zkouska' ? 'Oznámení fungují.' : 'Otevřete HUGO Centrum a zkontrolujte upozornění.',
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
