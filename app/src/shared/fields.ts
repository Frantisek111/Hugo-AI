/**
 * Popis každého upravitelného pole: český štítek, nápověda, typ ovládacího prvku, rozsah.
 * Formuláře se z toho generují – nepiš štítky a rozsahy ručně do komponent.
 * Rozsahy MUSÍ sedět se schema.ts (test fields.test.ts to hlídá).
 */
import type { DeviceMeta, FirmwareKey } from './schema';

export type Zalozka = 'zarizeni' | 'dite' | 'hlas' | 'zvuk' | 'rozhovor';

export const ZALOZKY: { id: Zalozka; nazev: string }[] = [
  { id: 'zarizeni', nazev: 'Údaje o medvídkovi' },
  { id: 'dite', nazev: 'Dítě a vyšetření' },
  { id: 'hlas', nazev: 'Hlas a osobnost' },
  { id: 'zvuk', nazev: 'Zvuk a mikrofon' },
  { id: 'rozhovor', nazev: 'Chování rozhovoru' },
];

/**
 * typ ovládacího prvku:
 *  text      – jednořádkový text
 *  textarea  – víceřádkový text
 *  cislo     – číselné pole (+ jednotka)
 *  rozsah    – posuvník + číselné pole (min/max/krok povinné)
 *  prepinac  – 0/1 (u firmwaru), zobrazit jako switch
 *  vyber     – select z `moznosti`
 *  hlas      – select z nastaveni.hlasy (hodnota = id hlasu) + možnost zadat vlastní ID
 *  oddeleni  – select z nastaveni.oddeleni
 *  wifi      – select z nastaveni.wifi_profily (hodnota = nazev profilu)
 */
export type TypPole = 'text' | 'textarea' | 'cislo' | 'rozsah' | 'prepinac' | 'vyber' | 'hlas' | 'oddeleni' | 'wifi';

export interface Moznost { hodnota: string | number; stitek: string }

export interface FieldMeta {
  klic: FirmwareKey | keyof Pick<DeviceMeta, 'nazev' | 'oddeleni' | 'umisteni' | 'poznamka' | 'wifi_profil' | 'stav'>;
  zalozka: Zalozka;
  stitek: string;
  /** jedna věta, co to dělá, lidsky */
  napoveda: string;
  typ: TypPole;
  min?: number;
  max?: number;
  krok?: number;
  jednotka?: string;
  moznosti?: Moznost[];
  /** true = jde do config.h a má tlačítko „Výchozí" (hodnota z nastaveni.vychozi) */
  firmware: boolean;
  /** pokročilé – formulář je smí schovat pod „Pokročilé" */
  pokrocile?: boolean;
}

export const FIELDS: FieldMeta[] = [
  /* ---------------- Údaje o medvídkovi (metadata, nejdou do firmwaru) */
  { klic: 'nazev', zalozka: 'zarizeni', stitek: 'Název', napoveda: 'Jméno medvídka, podle kterého ho poznáte v přehledu.', typ: 'text', firmware: false },
  { klic: 'oddeleni', zalozka: 'zarizeni', stitek: 'Oddělení', napoveda: 'Kde medvídek slouží. Seznam oddělení upravíte v Nastavení.', typ: 'oddeleni', firmware: false },
  { klic: 'umisteni', zalozka: 'zarizeni', stitek: 'Místnost', napoveda: 'Konkrétní místnost nebo ordinace, např. „Odběrová místnost 2“.', typ: 'text', firmware: false },
  { klic: 'stav', zalozka: 'zarizeni', stitek: 'Stav', napoveda: 'Ruční stav, dokud medvídek neumí hlásit stav sám přes Wi-Fi.', typ: 'vyber', firmware: false,
    moznosti: [
      { hodnota: 'online', stitek: 'Připojený' }, { hodnota: 'offline', stitek: 'Odpojený' }, { hodnota: 'nabíjí', stitek: 'Nabíjí se' },
      { hodnota: 'chyba', stitek: 'Chyba' }, { hodnota: 'údržba', stitek: 'Údržba' },
    ] },
  { klic: 'wifi_profil', zalozka: 'zarizeni', stitek: 'Wi-Fi síť', napoveda: 'K jaké síti se medvídek připojí. Heslo se bere z Nastavení.', typ: 'wifi', firmware: false },
  { klic: 'poznamka', zalozka: 'zarizeni', stitek: 'Poznámka', napoveda: 'Cokoli pro kolegy, např. „vyměnit baterii v pátek“.', typ: 'textarea', firmware: false },

  /* ---------------- Dítě a vyšetření */
  { klic: 'CHILD_NAME', zalozka: 'dite', stitek: 'Jméno dítěte', napoveda: 'Jak má Hugo dítě oslovovat. Necháte-li pole prázdné, Hugo se na jméno zeptá.', typ: 'text', firmware: true },
  { klic: 'CHILD_AGE', zalozka: 'dite', stitek: 'Věk dítěte', napoveda: 'Podle věku Hugo volí slova a témata. Pokud věk neznáte, nechte pole prázdné.', typ: 'cislo', min: 0, max: 18, krok: 1, jednotka: 'let', firmware: true },
  { klic: 'PROCEDURE', zalozka: 'dite', stitek: 'Vyšetření', napoveda: 'Na co se dítě chystá – Hugo podle toho vysvětluje, co ho čeká.', typ: 'vyber', firmware: true,
    moznosti: [
      { hodnota: 'odber', stitek: 'Odběr krve' }, { hodnota: 'ekg', stitek: 'EKG' }, { hodnota: 'uzv', stitek: 'Ultrazvuk' },
      { hodnota: 'jine', stitek: 'Jiné vyšetření' }, { hodnota: '', stitek: 'Bez vyšetření' },
    ] },

  /* ---------------- Hlas a osobnost */
  { klic: 'VOICE_ID', zalozka: 'hlas', stitek: 'Hlas', napoveda: 'Kterým hlasem Hugo mluví. Hlasy přidáte v Nastavení.', typ: 'hlas', firmware: true },
  { klic: 'TTS_MODEL', zalozka: 'hlas', stitek: 'Kvalita hlasu', napoveda: 'Rychlý hlas odpoví dřív, kvalitnější zní přirozeněji, ale déle se připravuje.', typ: 'vyber', firmware: true,
    moznosti: [{ hodnota: 'eleven_flash_v2_5', stitek: 'Rychlý (Flash v2.5)' }, { hodnota: 'eleven_multilingual_v2', stitek: 'Kvalitnější (Multilingual v2)' }] },
  { klic: 'VOICE_SPEED', zalozka: 'hlas', stitek: 'Rychlost řeči', napoveda: 'Hodnota 1 znamená běžnou rychlost řeči. Nižší hodnota řeč zpomalí.', typ: 'rozsah', min: 0.7, max: 1.2, krok: 0.05, jednotka: '×', firmware: true },
  { klic: 'LLM_MODEL', zalozka: 'hlas', stitek: 'Model pro rozhovor', napoveda: 'Určuje, který model vytváří Hugovy odpovědi. Doba odpovědi se může lišit.', typ: 'vyber', firmware: true,
    moznosti: [{ hodnota: 'claude-haiku-5-5', stitek: 'Claude Haiku' }, { hodnota: 'claude-sonnet-5-5', stitek: 'Claude Sonnet' }] },
  { klic: 'STT_MODEL', zalozka: 'hlas', stitek: 'Model přepisu řeči (záložní)', napoveda: 'Hugo použije přepis od ElevenLabs, když není dostupný průběžný přepis.', typ: 'text', firmware: true, pokrocile: true },

  /* ---------------- Zvuk a mikrofon */
  { klic: 'DEFAULT_VOLUME', zalozka: 'zvuk', stitek: 'Hlasitost', napoveda: 'Hlasitost po zapnutí. Tlačítkem K3 ji jde přepínat 45/60/75/90 %.', typ: 'rozsah', min: 0, max: 100, krok: 1, jednotka: '%', firmware: true },
  { klic: 'MIC_GAIN_DB', zalozka: 'zvuk', stitek: 'Citlivost mikrofonu', napoveda: 'Zesílení mikrofonu. Když Hugo dítě neslyší, přidejte; když slyší šum, uberte.', typ: 'rozsah', min: 0, max: 36, krok: 3, jednotka: 'dB', firmware: true },
  { klic: 'LED_BRIGHTNESS', zalozka: 'zvuk', stitek: 'Jas srdíčka', napoveda: 'Jak silně svítí LED kruh. Ve tmavé ordinaci stačí méně.', typ: 'rozsah', min: 0, max: 255, krok: 1, firmware: true },
  { klic: 'PA_ACTIVE_LEVEL', zalozka: 'zvuk', stitek: 'Zesilovač zapnout úrovní 1', napoveda: 'Technické: když z reproduktoru nejde žádný zvuk, zkuste přepnout.', typ: 'prepinac', firmware: true, pokrocile: true },
  { klic: 'MIC_USE_3_4', zalozka: 'zvuk', stitek: 'Použít mikrofony 3 a 4', napoveda: 'Technické: když mikrofony nahrávají jen ticho, zkuste přepnout.', typ: 'prepinac', firmware: true, pokrocile: true },

  /* ---------------- Chování rozhovoru */
  { klic: 'AUTO_START', zalozka: 'rozhovor', stitek: 'Začít mluvit po zapnutí', napoveda: 'Hugo se po zapnutí sám ozve a začne rozhovor.', typ: 'prepinac', firmware: true },
  { klic: 'NUDGE_AFTER_MS', zalozka: 'rozhovor', stitek: 'Čekání, když dítě mlčí', napoveda: 'Jak dlouho Hugo čeká, když dítě mlčí, než začne mluvit sám.', typ: 'rozsah', min: 2000, max: 30000, krok: 500, jednotka: 'ms', firmware: true },
  { klic: 'MAX_NUDGES', zalozka: 'rozhovor', stitek: 'Kolikrát pokračovat sám', napoveda: 'Kolikrát za sebou Hugo promluví bez odpovědi, než se ztiší.', typ: 'cislo', min: 0, max: 20, krok: 1, jednotka: '×', firmware: true },
  { klic: 'NO_SPEECH_TIMEOUT_MS', zalozka: 'rozhovor', stitek: 'Konec poslouchání', napoveda: 'Po jak dlouhém tichu Hugo přestane poslouchat úplně.', typ: 'rozsah', min: 2000, max: 60000, krok: 500, jednotka: 'ms', firmware: true },
  { klic: 'SILENCE_END_MS', zalozka: 'rozhovor', stitek: 'Pauza na konci věty', napoveda: 'Po takto dlouhé pauze Hugo vyhodnotí větu jako dokončenou.', typ: 'rozsah', min: 300, max: 5000, krok: 100, jednotka: 'ms', firmware: true },
  { klic: 'SHORT_UTT_EXTRA_MS', zalozka: 'rozhovor', stitek: 'Trpělivost po krátké větě', napoveda: 'O kolik déle Hugo počká po krátké větě – děti se často zastaví a pokračují.', typ: 'rozsah', min: 0, max: 3000, krok: 100, jednotka: 'ms', firmware: true },
  { klic: 'MAX_RECORD_SEC', zalozka: 'rozhovor', stitek: 'Nejdelší nahrávka', napoveda: 'Nejdelší souvislá řeč dítěte, kterou Hugo nahraje najednou.', typ: 'cislo', min: 5, max: 30, krok: 1, jednotka: 's', firmware: true },
  { klic: 'BARGE_IN', zalozka: 'rozhovor', stitek: 'Přerušení hlasem', napoveda: 'Dítě může Huga přerušit tím, že začne mluvit.', typ: 'prepinac', firmware: true },
  { klic: 'BARGE_FACTOR', zalozka: 'rozhovor', stitek: 'Síla hlasu pro přerušení', napoveda: 'O kolik musí být dítě hlasitější než Hugova ozvěna. Vyšší hodnota omezí nechtěná přerušení.', typ: 'rozsah', min: 1, max: 10, krok: 0.5, jednotka: '×', firmware: true, pokrocile: true },
  { klic: 'BARGE_MIN_RMS', zalozka: 'rozhovor', stitek: 'Nejtišší přerušení', napoveda: 'Nejmenší hlasitost, která ještě Huga přeruší.', typ: 'cislo', min: 100, max: 5000, krok: 50, firmware: true, pokrocile: true },
  { klic: 'BARGE_MS', zalozka: 'rozhovor', stitek: 'Délka přerušení', napoveda: 'Jak dlouho musí dítě mluvit, než Hugo zmlkne.', typ: 'rozsah', min: 50, max: 2000, krok: 10, jednotka: 'ms', firmware: true, pokrocile: true },
  { klic: 'SONIOX_MODEL', zalozka: 'rozhovor', stitek: 'Model rozpoznávání řeči', napoveda: 'Model Soniox průběžně převádí řeč dítěte na text.', typ: 'text', firmware: true, pokrocile: true },
  { klic: 'SONIOX_SENSITIVITY', zalozka: 'rozhovor', stitek: 'Citlivost konce věty', napoveda: 'Při nižší hodnotě Hugo déle počká, když se dítě uprostřed věty zastaví.', typ: 'rozsah', min: -1, max: 1, krok: 0.1, firmware: true, pokrocile: true },
  { klic: 'SONIOX_MAX_END_MS', zalozka: 'rozhovor', stitek: 'Nejdelší čekání na konec věty', napoveda: 'Jak dlouho nejvýše Hugo čeká na konec věty, když dítě ztichne.', typ: 'rozsah', min: 500, max: 3000, krok: 100, jednotka: 'ms', firmware: true, pokrocile: true },
];

export const fieldsFor = (z: Zalozka) => FIELDS.filter((f) => f.zalozka === z);
export const fieldByKey = (k: string) => FIELDS.find((f) => f.klic === k);

/** Česky formátované číslo pro UI (0.95 -> "0,95") */
export const cz = (n: number) => n.toLocaleString('cs-CZ', { maximumFractionDigits: 2 });
