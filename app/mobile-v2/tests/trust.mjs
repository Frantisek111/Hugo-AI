// Z app/ spusťte node --test mobile-v2/tests/trust.mjs s javac a java z JDK 21 na PATH.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

// Jen rozhraní používaná třídou ServerAddress. Při zkoušce se nečtou žádné soubory ani cookies telefonu.
const makety = {
  'BuildConfig.java': `package cz.hugo.centrum;
    class BuildConfig {
      static String HUGO_MOBIL_ORIGIN, APPLICATION_ID = "cz.hugo.centrum";
      static boolean DEBUG, HUGO_LOCAL_TEST;
    }`,
  'Context.java': `package android.content;
    public class Context {
      public static final int MODE_PRIVATE = 0;
      private final SharedPreferences data = new SharedPreferences();
      public SharedPreferences getSharedPreferences(String name, int mode) { return data; }
    }`,
  'SharedPreferences.java': `package android.content;
    public class SharedPreferences {
      private final java.util.Map<String,String> values = new java.util.HashMap<>();
      public String getString(String key, String fallback) { return values.getOrDefault(key, fallback); }
      public Editor edit() { return new Editor(); }
      public class Editor {
        public Editor putString(String key, String value) { values.put(key, value); return this; }
        public Editor remove(String key) { values.remove(key); return this; }
        public void apply() {}
      }
    }`,
  'WebStorage.java': `package android.webkit;
    public class WebStorage {
      public static boolean deleted;
      public static WebStorage getInstance() { return new WebStorage(); }
      public void deleteAllData() { deleted = true; }
    }`,
  'CookieManager.java': `package android.webkit;
    public class CookieManager {
      public static int reads;
      public static boolean flushed;
      private static java.util.function.Consumer<Boolean> action;
      public static CookieManager getInstance() { return new CookieManager(); }
      public String getCookie(String url) { reads++; return "jine=1; hugo_relace=test"; }
      public void removeAllCookies(java.util.function.Consumer<Boolean> callback) { action = callback; }
      public void flush() { flushed = true; }
      public static void finish() { action.accept(true); }
    }`,
};

// JDK neobsahuje androidí org.json. Tato náhrada předá podle klíče připravený strom hodnot.
// Skutečný AlertStream čte řádky SSE a ověřuje celý snímek i změny. Parser JSON vyžaduje telefon.
const maketyJson = {
  'JSONException.java': `package org.json;
    public class JSONException extends Exception {}`,
  'JSONObject.java': `package org.json;
    import java.util.HashMap;
    import java.util.Map;
    public class JSONObject {
      private static final Map<String, JSONObject> fixtures = new HashMap<>();
      private final Map<String, Object> values;
      public JSONObject() { values = new HashMap<>(); }
      public JSONObject(String key) throws JSONException {
        JSONObject fixture = fixtures.get(key.trim());
        if (fixture == null) throw new JSONException();
        values = fixture.values;
      }
      public String register() {
        String key = "test-" + fixtures.size();
        fixtures.put(key, this);
        return key;
      }
      public JSONObject put(String name, Object value) { values.put(name, value); return this; }
      public Object opt(String name) { return values.get(name); }
      public boolean has(String name) { return values.containsKey(name); }
      public JSONObject getJSONObject(String name) throws JSONException {
        if (opt(name) instanceof JSONObject object) return object;
        throw new JSONException();
      }
      public JSONArray getJSONArray(String name) throws JSONException {
        if (opt(name) instanceof JSONArray array) return array;
        throw new JSONException();
      }
    }`,
  'JSONArray.java': `package org.json;
    public class JSONArray {
      private final Object[] values;
      public JSONArray(Object... values) { this.values = values; }
      public int length() { return values.length; }
      public JSONObject getJSONObject(int i) throws JSONException {
        if (values[i] instanceof JSONObject object) return object;
        throw new JSONException();
      }
    }`,
};

function ulozitMakety(tmp, tridy) {
  return Object.entries(tridy).map(([nazev, zdroj]) => {
    const soubor = join(tmp, nazev);
    writeFileSync(soubor, zdroj);
    return soubor;
  });
}

for (const edice of ['mobile', 'mobile-v2']) {
  const cesta = soubor => fileURLToPath(new URL('../../' + edice + '/' + soubor, import.meta.url));
  const precist = soubor => readFileSync(cesta('native/' + soubor), 'utf8');
  test(edice + ' • sestavení vyžaduje jedinou adresu HTTPS, místní síť jen pro ladění', async () => {
    const { mobilniAdresa, nastaveniSestaveni } = await import('../../' + edice + '/scripts/deployment.mjs');
    for (const adresa of [undefined, '', 'http://10.0.0.1', 'https://localhost', 'https://a.localhost',
      'https://0.0.0.0', 'https://127.0.0.2', 'https://127.domena.test', ' https://a.test', 'https://192.168.01.2', 'https://[::1]', 'https://*.test',
      'https://a.test/p', 'https://a.test?', 'https://a.test/#', 'https://a@b.test',
      'https://a.test:0', 'https://a.test:65536', 'https://a.test,https://b.test']) {
      assert.throws(() => nastaveniSestaveni(adresa, false), /HUGO_MOBIL_ORIGIN/);
    }
    assert.equal(mobilniAdresa('https://Centrum.Nemocnice.test:443/'), 'https://centrum.nemocnice.test');
    assert.equal(mobilniAdresa('https://192.168.10.8:8443'), 'https://192.168.10.8:8443');
    const provoz = nastaveniSestaveni('https://centrum.test', false);
    assert.match(provoz, /hugoCleartext = 'false'/);
    assert.doesNotMatch(provoz, /hugoCleartext = 'true'/);
    const ladeni = nastaveniSestaveni('', true);
    assert.match(ladeni, /debug \{[\s\S]*applicationIdSuffix '\.test'[\s\S]*hugoCleartext = 'true'/);
    assert.match(ladeni, /withBuildType\('release'\).*variant.enable = false/);
  });

  test(edice + ' • Java ověřuje adresu, uloženou relaci, přesměrování a čtení cookie', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'hugo-test-'));
    try {
      const soubory = ulozitMakety(tmp, makety);
      execFileSync('javac', ['-encoding', 'UTF-8', '-d', tmp, ...soubory, cesta('native/java/ServerAddress.java'),
        fileURLToPath(new URL('ServerAddressTest.java', import.meta.url))]);
      execFileSync('java', ['-ea', '-cp', tmp, 'cz.hugo.centrum.ServerAddressTest', edice]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test(edice + ' • Java ověřuje platnost stránky, snímek přivolání a změnu účtu', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'hugo-volani-'));
    try {
      const soubory = ulozitMakety(tmp, maketyJson);
      execFileSync('javac', ['-encoding', 'UTF-8', '-d', tmp, ...soubory, cesta('native/java/WebCallState.java'),
        cesta('native/java/AlertStream.java'),
        fileURLToPath(new URL('WebCallStateTest.java', import.meta.url))]);
      const probe = execFileSync('java', ['-ea', '-cp', tmp, 'cz.hugo.centrum.WebCallStateTest', edice], { encoding: 'utf8' });
      for (const visibilityState of ['visible', 'hidden', 'prerender']) {
        for (const flags of [0, 1, 2, 3]) {
          const document = {
            visibilityState,
            querySelector(selector) {
              assert.ok(['[data-hugo-volani]', '[data-hugo-vysetreni]'].includes(selector));
              return (flags & (selector === '[data-hugo-volani]' ? 1 : 2)) ? {} : null;
            },
          };
          assert.equal(runInNewContext(probe, { document }), visibilityState === 'visible' ? flags : 0);
        }
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test(edice + ' • návrat do popředí, ztráta stránky a opakování přivolání', () => {
    const okno = precist('java/CentrumActivity.java');
    const sluzba = precist('java/VolaniService.java');
    assert.match(okno, /evaluateJavascript\(WebCallState\.PROBE,/);
    assert.match(okno, /postDelayed\(this, WebCallState\.POLL_MS\)/);
    assert.match(okno, /postDelayed\(expireWebState, remaining\)/);
    assert.match(okno, /checkedSession\.equals\(ServerAddress\.sessionCookie\(origin\)\)/);
    assert.match(okno, /ServerAddress\.sameOrigin\(origin, web\.getUrl\(\)\)/);
    assert.match(okno, /onPageStarted[^}]*leavePage\(\)/);
    assert.match(okno, /onResume\(\)[^]*?visible = true;\s*resetWebState\(\)/);
    assert.match(okno, /onPause\(\)[^]*?visible = false;\s*resetWebState\(\)/);
    assert.match(okno, /onRenderProcessGone[^]*?web = null;[^]*?removeView\(view\);[^]*?view\.destroy\(\);[^]*?showConnectionError\(\)/);
    assert.match(okno, /setCancelable\(false\)[^]*?Zkusit znovu[^]*?Odhlásit/);
    assert.match(okno, /VolaniService\.setWebReady\(origin, checkedSession, callState\.handlesCalls\(\)\)/);
    assert.doesNotMatch(okno, /VolaniService\.set(?:WebReady|Visible)\(true\)/);
    // Beze změny stavu nesmí každé měření odstranit a přeplánovat vibrace.
    assert.match(sluzba, /setWebReady\([^)]*\) \{[^]*?s\.syncSession\(\)[^]*?current\.matches\(origin, cookie\)[^]*?if \(s\.webReady == ready\) return;[^]*?removeCallbacks\(s\.repeat\)/);
    assert.match(sluzba, /postDelayed\(this, 12_000\)/);
    if (edice === 'mobile-v2') {
      assert.match(okno, /if \(!mobilni\) awake\(visible && callState\.keepAwake\(\)\)/);
      assert.match(okno, /@JavascriptInterface public void keepAwake\(boolean on\)/);
      assert.match(sluzba, /if \(!s\.prosby\.isEmpty\(\)\) s\.notifyProsba\(\)/);
    } else {
      assert.match(okno, /web\.setVisibility\(View\.INVISIBLE\)/);
    }
  });

  test(edice + ' • po změně účtu zahodí připomínky i události původní relace', () => {
    const sluzba = precist('java/VolaniService.java');
    const vymazani = sluzba.split('private void clearSession()')[1].split('\n    }')[0];
    assert.match(vymazani, /main\.removeCallbacks\(repeat\)/);
    assert.match(vymazani, /previous = Collections\.emptyMap\(\)/);
    assert.match(vymazani, /notifications\.cancel\(CALL_ID\)/);
    assert.match(vymazani, /monitor\.close\(\)/);
    if (edice === 'mobile-v2') {
      assert.match(vymazani, /prosby = Collections\.emptyMap\(\)/);
      assert.match(vymazani, /zobrazenePrivolani = ""/);
      assert.match(vymazani, /notifications\.cancel\(PROSBA_ID\)/);
    }
    assert.match(sluzba, /syncSession\(\) \{[^]*?ServerAddress\.read\(this\)[^]*?ServerAddress\.sessionCookie\(origin\)[^]*?Session\.select\(session, origin, cookie\)/);
    assert.match(sluzba, /if \(current != session\) \{\s*clearSession\(\);[^]*?connect\(current\)/);
    assert.match(sluzba, /syncSession\(\) != expected [^]*?return;\s*vibrate\(isUrgent\(\)\)/);
    assert.match(sluzba, /origin\.equals\(ServerAddress\.read\(VolaniService\.this\)\)[^]*?source\.matches\(origin, ServerAddress\.sessionCookie\(origin\)\)[^]*?ServerAddress\.request\(origin,/);
    assert.match(sluzba, /setRequestProperty\("Cookie", source\.cookie\)/);
    assert.match(sluzba, /main\.post\(\(\) -> source\.deliver\(syncSession\(\), update\)\)/);
    assert.match(sluzba, /postUpdate\(\(\) -> publish\(calls/);
  });

  test(edice + ' • služba běží v popředí, spojení potvrdí až úplný snímek', () => {
    const sluzba = precist('java/VolaniService.java');
    assert.match(sluzba, /int onStartCommand\([^)]*\) \{\s*startForeground\(LINK_ID, persistent\(pripojeno\)\);\s*syncSession\(\)/);
    assert.match(sluzba, /"Čekám na spojení s Centrem\."/);
    assert.match(sluzba, /postDelayed\(monitor\.initialTimeout, 15_000\)/);
    assert.match(sluzba, /initialTimeout = this::close/);
    assert.match(sluzba, /ServerAddress\.request\(origin, ServerAddress\.EVENTS, 35_000\)/);
    const pripojeni = sluzba.split('private final class Monitor')[1].split('private PendingIntent')[0];
    assert.match(pripojeni, /status == 200 [^]*?text\/event-stream[^]*?new AlertStream\(\)\.listen/);
    assert.doesNotMatch(pripojeni, /spojeni\(true\)|pause = 800|clearSession\(\)/);
    assert.match(sluzba, /void publish\([^\n]*\{\s*if \(monitor == null \|\| monitor\.closed\) return;[^]*?removeCallbacks\(monitor\.initialTimeout\);\s*pause = 800;\s*spojeni\(true\)/);
    assert.match(sluzba, /finally \{[^]*?postUpdate\(\(\) -> \{[^]*?spojeni\(false\)[^]*?postDelayed\(reconnect, pause\)/);
  });

  test(edice + ' • zrušení spojení nečeká na síť v hlavním vlákně', () => {
    const sluzba = precist('java/VolaniService.java');
    const zavreni = sluzba.split('void close() {')[1].split('@Override public void run()')[0];
    assert.match(sluzba, /static final Executor CLEANUP = Executors\.newSingleThreadExecutor\(/);
    assert.match(zavreni, /closed = true;\s*interrupt\(\);[^]*?connection\.getAndSet\(null\)/);
    assert.match(zavreni, /CLEANUP\.execute\(\(\) -> disconnect\(current\)\)/);
    assert.doesNotMatch(zavreni, /\.disconnect\(|new Thread\(|\.join\(/);
    assert.match(sluzba, /connection\.set\(current\);\s*if \(closed \|\| isInterrupted\(\)\) return;/);
    assert.match(sluzba, /try \{\s*current\.disconnect\(\);\s*\} catch \(RuntimeException/);
    assert.match(sluzba, /finally \{\s*boolean denied[^]*?postUpdate\([^]*?postDelayed\(reconnect, pause\)[^]*?\}\);\s*disconnect\(connection\.getAndSet\(null\)\)/);
  });

  test(edice + ' • oznámení platí pro oddělení i domácí zápůjčku', () => {
    const sluzba = precist('java/VolaniService.java');
    assert.doesNotMatch(sluzba, /Jdu tam|Přebírám/i);
    assert.match(sluzba, /urgent \? "Naléhavé přivolání sestry" : "Přivolání sestry"/);
    assert.match(sluzba, /\.setContentText\("Otevřete (?:Hugo AI|HUGO) a potvrďte přivolání\."\)/);
    if (edice === 'mobile-v2') {
      for (const metoda of ['notifyCall(boolean', 'notifyProsba()']) {
        const sablona = sluzba.split('private void ' + metoda)[1].split('\n    }')[0];
        assert.match(sablona, /\.setContentText\("Odemkněte telefon a otevřete HUGO\."\)/);
        assert.match(sablona, /\.setVisibility\(Notification\.VISIBILITY_PRIVATE\)\.setPublicVersion\(verejne\)/);
      }
      assert.match(sluzba, /\.setContentText\("Otevřete HUGO a zkontrolujte prosbu\."\)/);
    }
  });

  test(edice + ' • nastavení soukromí a zachování naléhavých přivolání ve zdrojích', () => {
    const manifest = precist('AndroidManifest.xml');
    assert.match(manifest, /android:allowBackup="false"/);
    assert.match(manifest, /android:fullBackupContent="false"/);
    assert.match(manifest, /android:dataExtractionRules="@xml\/hugo_prenos"/);
    assert.match(manifest, /usesCleartextTraffic="\$\{hugoCleartext\}"/);
    const pravidla = precist('res/xml/hugo_prenos.xml');
    for (const sekce of ['device-transfer', 'cloud-backup']) {
      assert(pravidla.split('<' + sekce + '>')[1].split('</' + sekce + '>')[0].includes('domain="sharedpref" path="."'));
    }
    const okno = precist('java/CentrumActivity.java');
    assert.match(okno, /WindowManager.LayoutParams.FLAG_SECURE/);
    assert.doesNotMatch(okno, /web\.(saveState|restoreState)|setShowWhenLocked|\.proceed\(/);
    assert.match(okno, /shouldOverrideUrlLoading[\s\S]*?ServerAddress.sameOrigin/);
    assert.match(okno, /shouldInterceptRequest[\s\S]*?ServerAddress.sameOrigin/);
    const sluzba = precist('java/VolaniService.java');
    assert.match(sluzba, /ServerAddress.request\(origin, ServerAddress.EVENTS/);
    assert.match(sluzba, /TYPE_ALARM/);
    assert.doesNotMatch(sluzba + precist('java/AlertStream.java'), /nazev_zarizeni|umisteni|citace|CHILD_NAME|\.kde\(/);
    if (edice === 'mobile-v2') {
      assert.match(sluzba, /setFullScreenIntent/);
      assert.match(precist('java/HledaniCentra.java'), /if \(!ServerAddress.localTest\(\)\) return v;/);
    }
  });
}
