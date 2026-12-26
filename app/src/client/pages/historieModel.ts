import { fieldByKey } from '@shared/fields';
import { jasNaProcenta } from '@shared/jas';
import { JAZYK_POPIS, type Jazyk } from '@shared/protokol';
import { TajnyKlic } from '@shared/schema';

const POPIS = new Map(Object.entries({
  'upozorneni.ntfy_zapnuto': 'Upozornění na telefon', 'upozorneni.ntfy_server': 'Server ntfy',
  'upozorneni.eskalace_s': 'Čas do zesílení přivolání', 'upozorneni.retence_hodin': 'Doba uchování rozhovorů',
  'upozorneni.zvuk': 'Zvuk upozornění', 'brana.port': 'Port brány', 'brana.app_url': 'Pevná adresa pro medvídky',
  jazyk: 'Jazyk', hlas_vlastni: 'Vlastní hlas', hlas_oddeleni: 'Hlasy oddělení', pas: 'Režim pro děti s PAS',
  zarizeni: 'Zařízení', zařízení: 'Zařízení', firmware_verze: 'Verze firmwaru', firmware_slozka: 'Složka firmwaru',
  oddeleni: 'Oddělení', wifi_profily: 'Wi-Fi profily', hlasy: 'Hlasy', pamet: 'Paměť medvídka', mac: 'Adresa MAC',
  ANTHROPIC_API_KEY: 'Klíč Anthropic', SONIOX_API_KEY: 'Klíč Soniox', ELEVENLABS_API_KEY: 'Klíč ElevenLabs',
  DEVICE_TOKEN: 'Přístupový klíč medvídků', NTFY_TOPIC: 'Kanál pro oznámení', STAFF_PIN: 'PIN personálu', TECH_PIN: 'PIN technika',
}));

export function nazevPole(pole: string): string {
  const klic = pole.replace(/^vychozi\./, '');
  if (klic.startsWith('WIFI_PASS_')) return 'Heslo k Wi-Fi';
  if (klic.startsWith('hlas_oddeleni.')) {
    const rychlost = klic.endsWith('.rychlost');
    const oddeleni = klic.slice('hlas_oddeleni.'.length).replace(/\.(rychlost|voice_id)$/, '');
    return `${rychlost ? 'Rychlost řeči' : 'Hlas'} – ${oddeleni}`;
  }
  const popis = fieldByKey(klic)?.stitek ?? POPIS.get(klic) ?? klic;
  return pole === klic ? popis : `Výchozí nastavení – ${popis}`;
}

/** Volný text a identifikátory ponecháme původní. Překládáme jen známé hodnoty konkrétních polí. */
export function hodnotaPole(pole: string, text: string): string {
  const klic = pole.replace(/^vychozi\./, '');
  if (TajnyKlic.safeParse(klic).success || ['CHILD_NAME', 'CHILD_AGE', 'pamet'].includes(klic)) return 'Skryto';
  if (text === '') return '';
  const meta = fieldByKey(klic);
  if (meta?.typ === 'prepinac' || ['upozorneni.ntfy_zapnuto', 'upozorneni.zvuk', 'hlas_vlastni', 'pas'].includes(klic)) {
    if (text === 'true' || text === '1') return 'Zapnuto';
    if (text === 'false' || text === '0') return 'Vypnuto';
  }
  if (klic === 'jazyk' && Object.hasOwn(JAZYK_POPIS, text)) return JAZYK_POPIS[text as Jazyk];
  if (meta?.moznosti) return meta.moznosti.find((m) => String(m.hodnota) === text)?.stitek ?? text;
  if (klic === 'LED_BRIGHTNESS' && /^\d+$/.test(text)) return `${jasNaProcenta(Number(text))} %`;
  if (klic === 'upozorneni.retence_hodin') return `${text} h`;
  if (klic === 'upozorneni.eskalace_s') return `${text} s`;
  if (meta?.typ === 'rozsah' || meta?.typ === 'cislo') return [text.replace('.', ','), meta.jednotka].filter(Boolean).join(' ');
  if (['oddeleni', 'wifi_profily', 'hlasy'].includes(klic) && text.startsWith('[')) {
    try {
      const hodnoty: unknown = JSON.parse(text);
      if (Array.isArray(hodnoty)) return hodnoty.map((v) =>
        typeof v === 'string' ? v : [v?.nazev, v?.ssid ?? v?.id].filter(Boolean).join(' – ')).join(', ');
    } catch { /* starší záznamy mohou obsahovat prostý text */ }
  }
  return text;
}
