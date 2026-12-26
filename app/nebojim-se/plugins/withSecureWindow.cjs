const { withMainActivity } = require('expo/config-plugins');

const trida = 'class MainActivity : ReactActivity() {';
const metoda = '  override fun onCreate(savedInstanceState: Bundle?) {';
const ochrana = [
  '    if (!BuildConfig.DEBUG) {',
  '      window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)',
  '    }',
];

/** Okno je společné pro dítě i rodiče. Zabezpečíme ho ještě před spuštěním Reactu. */
function zabezpecit(obsah, jazyk) {
  const konec = obsah.includes('\r\n') ? '\r\n' : '\n';
  const radky = obsah.split(konec);
  const i = radky.indexOf(metoda);
  const priznaky = obsah.match(/\bFLAG_SECURE\b/g) ?? [];
  const chyba = 'Neznámá šablona MainActivity.kt. Ověřte ochranu okna aplikace před spuštěním Reactu.';
  if (jazyk !== 'kt' || i < 1 || radky[i - 1] !== trida
      || (obsah.match(/\bfun\s+onCreate\s*\(/g) ?? []).length !== 1
      || (obsah.match(/\bsuper\.onCreate\s*\(/g) ?? []).length !== 1
      || radky.indexOf('    super.onCreate(null)') <= i) {
    throw new Error(chyba);
  }
  if (priznaky.length) {
    if (priznaky.length !== 1 || !ochrana.every((radek, j) => radky[i + 1 + j] === radek)) throw new Error(chyba);
    return obsah;
  }
  radky.splice(i + 1, 0, ...ochrana);
  return radky.join(konec);
}

module.exports = function withSecureWindow(config) {
  return withMainActivity(config, (mod) => {
    const aktivita = mod.modResults;
    aktivita.contents = zabezpecit(aktivita.contents, aktivita.language);
    return mod;
  });
};

module.exports.zabezpecit = zabezpecit;
