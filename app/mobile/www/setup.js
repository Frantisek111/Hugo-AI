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
