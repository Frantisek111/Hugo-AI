// Obě aplikace mají vlastní offline www. Konečnou kontrolu vždy provádí ServerAddress.parse v Androidu.
function adresaCentra(text) {
  const vstup = text.trim();
  const ip = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?\/?$/.exec(vstup);
  const adresa = ip ? 'http://' + ip[1] + ':' + (ip[2] || '5173') : vstup;
  // URL umí nepozorovaně zahodit cestu, uživatele i výchozí port. Nejdřív ověřit celý vstup.
  const shoda = /^https?:\/\/(\[[\da-f:.]+\]|[a-z\d.-]+)(?::(\d+))?\/?$/i.exec(adresa);
  if (!shoda || (shoda[2] && Number(shoda[2]) === 0)) return null;
  try {
    const url = new URL(adresa);
    if (url.hostname !== shoda[1].toLowerCase() && !shoda[1].startsWith('[')) return null;
    if (url.protocol === 'http:' && !/^(?:10\.|127\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(url.hostname)) return null;
    if (url.protocol === 'http:' && !/^\d+(?:\.\d+){3}$/.test(url.hostname)) return null;
    return url.origin;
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
  const adresa = nahled();
  if (!adresa) {
    ukazChybu(vstup.value.trim()
      ? 'Zadejte pouze adresu HTTPS nebo místní IPv4 a případně port 1 až 65535. Vynechte cestu i přihlašovací údaje.'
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
  try {
    await volat('connect', { address: adresa });
    // Po úspěchu MainActivity otevře centrum. Do té doby nelze poslat druhý požadavek.
    stav.textContent = 'Spojení ověřeno. Otevírám centrum…';
  } catch {
    vstup.readOnly = false;
    document.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    pripojit.textContent = 'Ověřit a připojit';
    stav.textContent = '';
    ukazChybu('Připojení se nezdařilo. Zkontrolujte adresu a Wi-Fi oddělení a zkuste to znovu.');
  } finally {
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
    // Dlouhou adresu lze zalomit mezi částmi názvu. Při připojení se vždy použije celá.
    for (const cast of adresa.split(/(?<=\.)/)) {
      if (cil.hasChildNodes()) cil.append(document.createElement('wbr'));
      cil.append(cast);
    }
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
  if (!nativni()) {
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

if (nativni()) {
  volat('recent')
    .then(({ adresy = [] }) => {
      if (seznamAdres(document.querySelector('#nedavne'), adresy, 'https:')) {
        document.querySelector('#nedavne-blok').hidden = false;
      }
      seznamAdres(document.querySelector('#nedavne-test'), adresy, 'http:');
    })
    .catch(() => { /* Ruční připojení funguje i bez seznamu. */ });
}
