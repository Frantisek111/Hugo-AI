// Obě aplikace mají vlastní offline www. Konečnou kontrolu vždy provádí ServerAddress.parse v Androidu.
function adresaCentra(text) {
  if (typeof text !== 'string') return null;
  const vstup = text.trim();
  const ip = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?\/?$/.exec(vstup);
  const adresa = ip ? 'http://' + ip[1] + ':' + (ip[2] || '5173') : vstup;
  // URL umí nepozorovaně zahodit cestu, uživatele i výchozí port. Nejdřív ověřit celý vstup.
  const shoda = /^https?:\/\/([a-z\d.-]+)(?::([1-9]\d{0,4}))?\/?$/i.exec(adresa);
  if (!shoda || (shoda[2] && Number(shoda[2]) === 0)) return null;
  try {
    const url = new URL(adresa);
    if (url.hostname !== shoda[1].toLowerCase()) return null;
    if (url.protocol === 'http:' && !/^(?:10\.|127\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(url.hostname)) return null;
    if (url.protocol === 'http:' && !/^\d+(?:\.\d+){3}$/.test(url.hostname)) return null;
    if (url.protocol === 'http:') return testovaci ? url.origin : null;
    return url.origin === povolena ? url.origin : null;
  } catch {
    return null;
  }
}

const form = document.querySelector('form');
const vstup = document.querySelector('#server');
const chyba = document.querySelector('#error');
const pripojit = form.querySelector('button[type="submit"]');
const cil = document.querySelector('#target');
const stav = document.querySelector('#progress');
const nativni = () => typeof window.Capacitor?.nativePromise === 'function';
const volat = (metoda, data = {}) => window.Capacitor.nativePromise('HugoServer', metoda, data);

let povolena = '';
let testovaci = false;
let pripraveno = false;

// Zachovat skutečný text adresy a umožnit zalomení mezi částmi názvu.
function zobrazitAdresu(cil, adresa) {
  cil.replaceChildren();
  for (const cast of adresa.split(/(?<=\.)/)) {
    if (cil.hasChildNodes()) cil.append(document.createElement('wbr'));
    cil.append(cast);
  }
}

async function nastavit() {
  pripojit.disabled = true;
  chyba.hidden = true;
  stav.textContent = 'Načítám adresu Centra…';
  // Konfiguraci lze vyžádat znovu. Pozdní výsledek starého čtení už adresu nezmění.
  let cas;
  try {
    const limit = new Promise((_, odmitnout) => {
      cas = setTimeout(() => odmitnout(new Error()), 8000);
    });
    const config = await Promise.race([volat('configuration'), limit]);
    povolena = config.origin;
    testovaci = config.localTest === true;
    if (!testovaci && (!povolena?.startsWith('https://') || !adresaCentra(povolena))) throw new Error();
    if (testovaci) {
      vstup.hidden = false;
      document.querySelector('#test').hidden = false;
      document.querySelector('#test-info').hidden = false;
      document.querySelector('#address-help').textContent = 'Zadejte místní IP adresu a případně port. Bez portu použijeme 5173.';
    } else {
      vstup.value = povolena;
      vstup.readOnly = true;
      // Celá adresa musí být čitelná i na úzkém telefonu.
      const zobrazeni = document.querySelector('#provozni-adresa');
      zobrazeni.hidden = false;
      zobrazitAdresu(zobrazeni, povolena);
      form.querySelector('label').htmlFor = zobrazeni.id;
    }
    pripraveno = true;
    if (testovaci) nacistNedavne();
    pripojit.textContent = 'Ověřit a připojit';
    stav.textContent = '';
  } catch {
    stav.textContent = '';
    ukazChybu(nativni()
      ? 'Adresu Centra se nepodařilo načíst. Zkuste to znovu nebo kontaktujte správce.'
      : 'Otevřete aplikaci HUGO Centrum pro Android.');
    pripojit.textContent = 'Zkusit znovu';
  } finally {
    clearTimeout(cas);
    pripojit.disabled = false;
  }
}

function nahled() {
  const adresa = adresaCentra(vstup.value);
  vstup.removeAttribute('aria-invalid');
  chyba.hidden = true;
  chyba.textContent = '';
  cil.hidden = !adresa || adresa.startsWith('https:');
  cil.textContent = adresa ? adresa + (adresa.startsWith('http:') ? ' · Nešifrované spojení pouze pro testování.' : '') : '';
  return adresa;
}

function ukazChybu(text, uPole = false) {
  chyba.textContent = text;
  chyba.hidden = false;
  if (uPole) vstup.setAttribute('aria-invalid', 'true');
  (uPole ? vstup : chyba).focus();
}

vstup.addEventListener('input', nahled);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void pripojitK();
});

async function pripojitK() {
  if (pripojit.disabled) return;
  if (!pripraveno) return nastavit();
  const adresa = nahled();
  if (!adresa) {
    if (!testovaci) return ukazChybu('Adresa se liší od nastavení správce. Otevřete aplikaci znovu.');
    ukazChybu(vstup.value.trim()
      ? 'Použijte schválenou adresu Centra nebo místní IPv4 v testovací síti. Vynechte cestu i přihlašovací údaje.'
      : 'Zadejte adresu HUGO Centra.', true);
    return;
  }
  if (!nativni()) {
    ukazChybu('Připojení se nastavuje v aplikaci pro Android. Otevřete v ní HUGO Centrum.');
    return;
  }
  vstup.value = adresa;
  vstup.readOnly = true;
  form.setAttribute('aria-busy', 'true');
  document.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  pripojit.textContent = 'Ověřuji připojení…';
  stav.textContent = 'Ověřuji ' + adresa;
  // Připojování mění uložené přihlášení. Dokud Android neodpoví, druhý pokus nepovolíme.
  const cekani = setTimeout(() => {
    stav.textContent = 'Ověřování trvá déle než obvykle. Zkontrolujte Wi-Fi oddělení. Pokud se Centrum neotevře, požádejte o pomoc správce.';
  }, 15_000);
  try {
    await volat('connect', { address: adresa });
    // Po úspěchu MainActivity otevře centrum. Do té doby nelze poslat druhý požadavek.
    stav.textContent = 'Spojení ověřeno. Otevírám centrum…';
  } catch {
    vstup.readOnly = !testovaci;
    document.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    pripojit.textContent = 'Ověřit a připojit';
    stav.textContent = '';
    ukazChybu('Připojení se nezdařilo. Zkontrolujte adresu a Wi-Fi oddělení a zkuste to znovu.');
  } finally {
    clearTimeout(cekani);
    form.removeAttribute('aria-busy');
  }
}

const najit = document.querySelector('#najit');
const stavHledani = document.querySelector('#hledani-stav');
const nalezene = document.querySelector('#nalezene');

function seznamAdres(ul, adresy, protokol = '') {
  const platne = [...new Set(adresy.map(adresaCentra).filter((a) => a && a.startsWith(protokol)))];
  ul.replaceChildren();
  for (const adresa of platne) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    const cil = document.createElement('span');
    zobrazitAdresu(cil, adresa);
    b.disabled = pripojit.disabled;
    const s = document.createElement('b');
    s.textContent = 'Připojit';
    b.append(cil, s);
    b.addEventListener('click', () => {
      if (pripojit.disabled) return;
      vstup.value = adresa;
      form.scrollIntoView({ block: 'nearest' });
      void pripojitK();
    });
    li.append(b);
    ul.append(li);
  }
  ul.hidden = !platne.length;
  return platne.length;
}

najit.addEventListener('click', async () => {
  if (!testovaci || !nativni()) {
    stavHledani.textContent = 'Hledání v síti funguje jen v aplikaci HUGO Centrum pro Android.';
    return;
  }
  document.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  najit.textContent = 'Hledám v síti…';
  stavHledani.textContent = 'Vyhledávám centra ve Wi-Fi oddělení.';
  nalezene.hidden = true;
  try {
    const { adresy = [], bezMobilu = [] } = await volat('discover');
    if (seznamAdres(nalezene, adresy)) {
      stavHledani.textContent = 'Před připojením ověřte adresu se správcem.';
    } else if (bezMobilu.length > 0) {
      stavHledani.textContent = 'Centrum na ' + bezMobilu.join(', ') + ' není dostupné pro telefon. Požádejte správce o kontrolu mobilního přístupu.';
      if (!vstup.value && adresaCentra(bezMobilu[0])) {
        vstup.value = bezMobilu[0];
        nahled();
      }
    } else {
      stavHledani.textContent = 'Žádné centrum neodpovědělo. Ověřte Wi-Fi a hledejte znovu nebo zadejte adresu ručně.';
    }
  } catch {
    stavHledani.textContent = 'Hledání se nepovedlo. Zkuste to znovu nebo zadejte adresu ručně.';
  } finally {
    document.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    najit.textContent = 'Hledat znovu';
  }
});

function nacistNedavne() {
  volat('recent')
    .then(({ adresy = [] }) => {
      if (seznamAdres(document.querySelector('#nedavne'), adresy, 'https:')) {
        document.querySelector('#nedavne-blok').hidden = false;
      }
      seznamAdres(document.querySelector('#nedavne-test'), adresy, 'http:');
    })
    .catch(() => { /* Ruční připojení funguje i bez seznamu. */ });
}

document.querySelector('#spousteni').hidden = true;
form.hidden = false;
void nastavit();
