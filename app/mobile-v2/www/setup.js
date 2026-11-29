// Úvodní obrazovka aplikace pro Android: najít centrum v síti, nedávná centra, nebo adresa ručně.
const nativni = () => (window.Capacitor && window.Capacitor.nativePromise) || null;
const volat = (metoda, data = {}) => window.Capacitor.nativePromise('HugoServer', metoda, data);

const form = document.querySelector('form');
const vstup = document.querySelector('#server');
const chyba = document.querySelector('#error');
const pripojit = document.querySelector('#pripojit');
const najit = document.querySelector('#najit');
const stavHledani = document.querySelector('#hledani-stav');
const nalezene = document.querySelector('#nalezene');
let zaneprazdneno = false;

const bezSchematu = (a) => a.replace(/^https?:\/\//, '');

function ukazChybu(text) {
  chyba.textContent = text;
  chyba.hidden = false;
}

/** „192.168.1.50“ → „http://192.168.1.50:5173“; plná adresa zůstane, jak je. */
function doplnitAdresu(text) {
  let a = text.trim();
  if (!a) return a;
  if (!/^https?:\/\//i.test(a)) a = `http://${a}`;
  try {
    const u = new URL(a);
    if (u.protocol === 'http:' && !u.port) u.port = '5173';
    return `${u.protocol}//${u.host}`;
  } catch {
    return a;
  }
}

async function pripojitK(adresa, tlacitko) {
  if (zaneprazdneno) return;
  chyba.hidden = true;
  if (!nativni()) {
    ukazChybu('Připojení se nastavuje v aplikaci HUGO Centrum pro Android.');
    return;
  }
  zaneprazdneno = true;
  const puvodni = tlacitko.innerHTML;
  tlacitko.disabled = true;
  tlacitko.textContent = 'Ověřuji…';
  try {
    await volat('connect', { address: adresa });
  } catch (problem) {
    ukazChybu((problem && problem.message) || 'Spojení se nepodařilo ověřit.');
    tlacitko.disabled = false;
    tlacitko.innerHTML = puvodni;
  } finally {
    zaneprazdneno = false;
  }
}

function seznamAdres(ul, adresy) {
  ul.replaceChildren(
    ...adresy.map((a) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = bezSchematu(a);
      const s = document.createElement('span');
      s.textContent = 'Připojit';
      b.append(s);
      b.addEventListener('click', () => pripojitK(a, b));
      li.append(b);
      return li;
    }),
  );
  ul.hidden = adresy.length === 0;
}

najit.addEventListener('click', async () => {
  if (!nativni()) {
    stavHledani.textContent = 'Hledání v síti funguje jen v aplikaci HUGO Centrum pro Android.';
    return;
  }
  najit.disabled = true;
  najit.textContent = 'Hledám v síti…';
  stavHledani.textContent = 'Ptám se v síti oddělení, trvá to asi 3 sekundy.';
  nalezene.hidden = true;
  try {
    const { adresy = [], bezMobilu = [] } = await volat('discover');
    seznamAdres(nalezene, adresy);
    if (adresy.length > 0) {
      stavHledani.textContent = adresy.length === 1 ? 'Našel jsem jedno centrum.' : `Našel jsem ${adresy.length} centra. Vyberte to vaše.`;
    } else if (bezMobilu.length > 0) {
      // centrum je v síti (odpovídá medvídkům), jen telefon zatím nepustí
      stavHledani.textContent = `Centrum je na ${bezMobilu.join(', ')}, ale telefon zatím nepustí. Na tom počítači dejte do app/.env řádek HUGO_MOBIL=1, restartujte centrum a ve firewallu povolte TCP port 5173. Pak hledejte znovu.`;
      if (!vstup.value) vstup.value = bezMobilu[0];
    } else {
      stavHledani.textContent = 'Žádné centrum neodpovědělo. Je telefon ve stejné Wi-Fi jako počítač (ne na mobilních datech)? Jinak zadejte adresu níže.';
    }
  } catch {
    stavHledani.textContent = 'Hledání se nepovedlo. Zadejte adresu níže.';
  } finally {
    najit.disabled = false;
    najit.textContent = 'Hledat znovu';
  }
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const adresa = doplnitAdresu(vstup.value);
  if (!adresa) {
    ukazChybu('Napište adresu centra, třeba 192.168.1.50.');
    vstup.focus();
    return;
  }
  vstup.value = bezSchematu(adresa);
  pripojitK(adresa, pripojit);
});

if (nativni()) {
  volat('recent')
    .then(({ adresy = [] }) => {
      if (adresy.length === 0) return;
      seznamAdres(document.querySelector('#nedavne'), adresy);
      document.querySelector('#nedavne-blok').hidden = false;
    })
    .catch(() => {});
}
