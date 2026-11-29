/** Všechny texty rozhraní (texty o vyšetřeních jsou v content/procedures.ts). */

/* Jednoduché skloňování křestních jmen (Ema → s Emou, Pochvalte Emu; Petr → s Petrem, Pochvalte Petra). */
const samohl = /[aeiouyáéíóúůý]$/i;
/** odhad: jména na -a/-e/-ie jsou dívčí (Ema, Rozálie, Nikol je výjimka a projde jako chlapecké, nevadí) */
export const je = (j: string) => /(a|e)$/i.test(j.trim());
export function instrumental(j: string): string {
  const t = j.trim();
  if (!t) return 'dítětem';
  if (/a$/i.test(t)) return t.slice(0, -1) + 'ou';
  if (/ie$/i.test(t)) return t.slice(0, -1) + 'í';
  if (/e$/i.test(t)) return t + 'í';
  if (/ek$/i.test(t)) return t.slice(0, -2) + 'kem';
  if (samohl.test(t)) return t;
  return t + 'em';
}
export function akuzativ(j: string): string {
  const t = j.trim();
  if (!t) return 'dítě';
  if (/a$/i.test(t)) return t.slice(0, -1) + 'u';
  if (/ek$/i.test(t)) return t.slice(0, -2) + 'ka';
  if (samohl.test(t)) return t;
  return t + 'a';
}
export const zvladl = (j: string) => (je(j) ? 'zvládla' : 'zvládl');

export const cs = {
  app: 'HUGO – Nebojím se',
  obecne: {
    pokracovat: 'Pokračovat',
    zpet: 'Zpět',
    hotovo: 'Hotovo',
    zkusitZnovu: 'Zkusit znovu',
    zavrit: 'Zavřít',
    precist: 'Přečíst nahlas',
    zvukZap: 'Zapnout zvuk',
    zvukVyp: 'Vypnout zvuk',
  },
  uvod: {
    max: 'Ahoj, já jsem Hugo! Pomůžu ti připravit se do nemocnice.',
    otazka: 'Kdo bude appku používat?',
    spolecny: 'Dítě s rodičem',
    spolecnyPopis: 'Sdílený telefon. Otevře se cesta pro dítě, rodiče se dostanou dál podržením tlačítka.',
    rodic: 'Jen rodič',
    rodicPopis: 'Telefon rodiče: příprava, živé zprávy z nemocnice a připojení k návštěvě.',
  },
  volba: {
    max: 'Kam se chystáme? Vyber obrázek.',
    nadpis: 'Kam jdeme?',
    zKodu: 'Nastaveno podle návštěvy',
  },
  mapa: {
    start: 'START',
    plan: 'Můj statečný plán',
    zmenit: 'Změnit',
    nalepky: 'Nálepky',
    proRodice: 'Pro rodiče',
    drzProRodice: 'Podrž 2 sekundy',
    maxUvod: (nazev: string) => `Jdeme na ${nazev}. Ťukni na kolečko a začneme!`,
    maxHotovo: 'Všechno máš připravené. Jsi statečný tým!',
    maxPlan: 'Teď si vymyslíme tvůj statečný plán.',
    zamceno: 'Nejdřív dokonči předchozí kolečko.',
    zNemocnice: 'Vyzkoušeno s Hugem v nemocnici',
  },
  lekce: {
    co: 'Co se stane',
    vjem: 'Co uvidíš, uslyšíš a ucítíš',
    vidis: 'Uvidíš',
    slysis: 'Uslyšíš',
    citis: 'Ucítíš',
    hra: 'Zkusíme to nanečisto',
    otazka: 'Otázka',
    super: 'Super!',
    znovu: 'Zkusíme znovu?',
    spravne: 'Přesně tak!',
    spatne: 'Skoro! Podívej se ještě jednou.',
    hraHotova: 'Paráda! Jdeme dál.',
    odvaha: '+1 odvaha',
    novaNalepka: 'Nová nálepka!',
    otocit: 'Ťukni a otoč ji',
    zpetNaMapu: 'Zpátky na cestu',
    opustit: 'Opustit lekci?',
  },
  hry: {
    kdoSedi: 'Vyber, kdo bude s tebou',
    sam: 'Zvládnu to sám',
    pestDrz: 'Drž!',
    pestPust: 'Ještě chvilku drž!',
    pestHotovo: 'Silák!',
    kapkyCas: (s: number) => `Ještě ${s} s`,
    kapkyChyceno: (n: number) => `Chyceno: ${n}`,
    balonekNadech: 'Drž a nadechuj',
    balonekVydech: 'Foukej fůůů',
    balonekKolo: (k: number, z: number) => `Kolo ${k} z ${z}`,
    balonekPust: 'Pusť a foukej',
    naplastTahni: 'Přetáhni náplast na ruku',
    nalepkyZbyva: (n: number) => `Zbývá ${n}`,
    sochaDrz: 'Jsi socha. Nehýbej se!',
    sochaPohyb: 'Hýbe se to! Zkus znovu ztuhnout.',
    sochaBezCidla: 'Polož prst na kroužek a nehýbej s ním.',
    gelTukej: 'Ťukej na bříško',
    rubJezdi: 'Jezdi prstem po bříšku',
    rubNasel: 'Tady je srdíčko!',
    utritJezdi: 'Utírej gel',
    sundatTukej: 'Ťukni na nálepky',
  },
  plan: {
    nadpis: 'Můj statečný plán',
    max: 'Vymyslíme spolu, co ti pomůže. Neexistuje špatná odpověď.',
    hotovo: 'Tohle je tvůj plán. Hugo si ho zapamatuje a v nemocnici ti ho připomene.',
    ulozit: 'Uložit plán',
    odeslano: 'Plán poslán Hugovi do nemocnice',
    ceka: 'Plán se pošle, až bude spojení',
    upravit: 'Změnit plán',
  },
  sbirka: {
    nadpis: 'Moje nálepky',
    max: (n: number) => (n === 0 ? 'Zatím tu nic není. Za každé kolečko dostaneš nálepku!' : `Máš ${n} ${n === 1 ? 'nálepku' : n < 5 ? 'nálepky' : 'nálepek'}. Paráda!`),
    zamcena: 'Ještě schovaná',
    plan: 'Statečný plán',
    statecny: 'Statečný pacient',
    statecnyPopis: 'Za skutečnou návštěvu v nemocnici',
    odvaha: 'odvaha',
  },
  brana: {
    drz: 'Podrž pro rodiče',
  },
  rodic: {
    taby: { priprava: 'Příprava', zive: 'Živě', pripojeni: 'Připojení' },
    kDitete: 'Zpět k dítěti',
    pokrok: 'Jak je dítě připravené',
    pokrokNic: 'Dítě zatím žádné kolečko nedokončilo.',
    planChybi: 'Plán si dítě zatím nevybralo.',
    jakDlouho: 'Jak dlouho',
    jakPomoct: 'Jak pomoct',
    predNavstevou: 'Před návštěvou',
    tipy: 'Co funguje',
    zive: {
      nepripojeno: 'Živé zprávy uvidíte během návštěvy',
      nepripojenoPopis: 'Sestřička v nemocnici vám ukáže QR kód. Naskenujte ho v záložce Připojení.',
      kPripojeni: 'Připojit k návštěvě',
      demo: 'Spustit ukázku',
      maxOnline: 'Hugo je online',
      maxOffline: 'Hugo je offline',
      spojeni: 'Spojení se obnovuje…',
      strach: 'Strach na prstech',
      pred: 'před',
      po: 'po',
      plan: 'Plán dítěte',
      prosby: 'Prosby',
      prosbaVi: 'sestřička o tom ví',
      prosbaVyrizeno: 'vyřízeno',
      udalosti: 'Co se dělo',
      cekame: 'Čekáme na začátek',
      hotovoNadpis: (j: string) => `${j} to ${zvladl(j)}!`,
      pochvalte: (j: string) => `Pochvalte ${akuzativ(j)} konkrétně, co se povedlo a co pomohlo: „Moc hezky jsi ${je(j) ? 'dýchala' : 'dýchal'} s Hugem.“`,
    },
    pripojeni: {
      nadpis: 'Připojení k návštěvě',
      popis: 'Kód dostanete od sestřičky (tlačítko „Pozvat rodiče“). Ukazujeme jen kroky vyšetření, strach a prosby. Rozhovor dítěte s Hugem zůstává soukromý.',
      skenovat: 'Naskenovat QR kód',
      kod: 'Kód ze 6 znaků',
      pripojit: 'Připojit',
      server: 'Adresa centra',
      pripojeno: 'Připojeno k návštěvě',
      odpojit: 'Odpojit',
      demo: 'Ukázka bez serveru',
      demoPopis: 'Přehraje celou návštěvu nanečisto. Na prezentaci, bez internetu.',
      chybaKod: 'Kód má 6 písmen nebo čísel.',
      chybaSpojeni: 'Centrum neodpovídá. Zkontrolujte internet nebo adresu.',
      chybaNeplatny: 'Kód neplatí nebo návštěva skončila. Požádejte sestřičku o nový.',
      kamera: 'Pro skenování potřebujeme kameru.',
      kameraPovolit: 'Povolit kameru',
      skenNapoveda: 'Namiřte na QR kód od sestřičky',
      nastaveni: 'Nastavení',
      zvuk: 'Zvuky a hlas',
      bezCestiny: 'Telefon nemá český hlas pro čtení nahlas, Hugo by mluvil s cizím přízvukem. V nastavení Převod textu na řeč stáhněte češtinu (Google: Nastavení hlasu → Instalovat hlasová data → Čeština).',
      doinstalovat: 'Otevřít nastavení hlasu',
      smazat: 'Smazat vše',
      smazatPotvrdit: 'Smazat postup, plán, nálepky a připojení? Nejde to vrátit.',
      smazano: 'Vše smazáno',
      soukromi: 'Data zůstávají v telefonu. Žádné účty ani sledování. Do nemocnice jde jen plán a dokončené kroky, a jen když jste připojení.',
    },
    oznameni: {
      krok: (j: string, k: string) => `${j}: ${k}`,
      hotovo: (j: string) => `${j} to ${zvladl(j)}!`,
    },
  },
  stav: {
    povida: (j: string) => `Hugo si teď povídá s ${instrumental(j)}`,
    dycha: (j: string) => `Hugo teď dýchá s ${instrumental(j)}`,
    ceka: 'Hugo čeká',
    offline: 'Hugo je offline',
  },
};
