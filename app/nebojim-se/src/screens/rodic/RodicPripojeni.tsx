/** Pozvánka na návštěvu, aktivace domácího účtu a místní nastavení. */
import { useEffect, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Karta, Nadpis, Telo, Tlacitko } from '../../components/prvky';
import { postupy } from '../../content/procedures';
import { cs } from '../../i18n/cs';
import { jeVysetreni } from '../../store/obnova';
import { useStav, zmenit, VYCHOZI_SERVER } from '../../store/store';
import { adresaCentra, ApiChyba, precistQr, upravitKod } from '../../net/api';
import { odpojit, pripojitKodem, useZive, zapnoutDemo, zrusitParovani } from '../../net/zive';
import { maCeskyHlas, otevritNastaveniHlasu, umlcet } from '../../audio/zvuk';
import { barvy, pismo } from '../../theme';
import { Obrazovka, SmazatTlacitko, ZavritTlacitko } from '../spolecne';

const c = cs.rodic.pripojeni;

function Skener({ onKod, onZavrit }: { onKod: (data: string) => void; onZavrit: () => void }) {
  const [povoleni, pozadat] = useCameraPermissions();
  const [chyba, setChyba] = useState(false);
  const hotovo = useRef(false);
  return (
    <Modal visible animationType="slide" onRequestClose={onZavrit}>
      <Obrazovka barva={barvy.plum}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', padding: 8 }}>
          <ZavritTlacitko onPress={onZavrit} barva={barvy.cream} />
        </View>
        {!povoleni?.granted || chyba ? (
          <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 18 }}>
            <Telo barva={barvy.cream} center>{chyba ? 'Kamera není dostupná. Kód zadejte ručně.' : c.kamera}</Telo>
            {povoleni?.canAskAgain && !chyba ? (
              <Tlacitko text={c.kameraPovolit} varianta="pink" onPress={() => void pozadat().catch(() => setChyba(true))} />
            ) : null}
            <Tlacitko text="Zadat kód ručně" varianta="bila" onPress={onZavrit} />
          </View>
        ) : (
          <View style={{ flex: 1, padding: 20, gap: 16 }}>
            <View style={{ flex: 1, borderRadius: 24, overflow: 'hidden', borderWidth: 4, borderColor: barvy.lav }}>
              <CameraView
                style={{ flex: 1 }}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onMountError={() => setChyba(true)}
                onBarcodeScanned={({ data }) => {
                  if (hotovo.current) return;
                  hotovo.current = true;
                  onKod(data);
                }}
              />
            </View>
            <Telo barva={barvy.cream} center>{c.skenNapoveda}</Telo>
          </View>
        )}
      </Obrazovka>
    </Modal>
  );
}

interface Vstup {
  druh: 'domov' | 'navsteva';
  adresa: string;
  kod: string;
  chyba: string | null;
  busy?: boolean;
  onZmena: (adresa: string, kod: string, chyba?: string) => void;
  onPokracovat: (adresa: string) => void;
}

/** Po skenu zůstane adresa viditelná. Kód odešleme až po kontrole rodičem. */
export function PripojovaciKod({ druh, adresa, kod, chyba, busy, onZmena, onPokracovat }: Vstup) {
  const [sken, setSken] = useState(false);
  const [upravit, setUpravit] = useState(false);
  const doma = druh === 'domov';
  const platny = /^[A-Z0-9]{6}$/.test(kod);
  const odeslat = () => {
    if (busy) return;
    if (!platny) return onZmena(adresa, kod, c.chybaKod);
    const cil = adresaCentra(adresa);
    if (!cil) return onZmena(adresa, kod, 'Zkontrolujte adresu centra. Použijte HTTPS.');
    onPokracovat(cil);
  };
  return (
    <View style={{ gap: 12 }}>
      <Tlacitko text={doma ? cs.domov.skenovat : c.skenovat} varianta={platny ? 'bila' : 'lav'} disabled={busy} onPress={() => setSken(true)} />
      <Telo velikost={16} tucne style={{ marginTop: 6 }}>{doma ? 'Nebo zadejte aktivační kód' : 'Nebo zadejte kód z pozvánky'}</Telo>
      <TextInput
        value={kod}
        editable={!busy}
        onChangeText={(t) => onZmena(adresa, upravitKod(t))}
        onSubmitEditing={odeslat}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={16}
        returnKeyType="go"
        placeholder="6 znaků"
        placeholderTextColor={barvy.fg2}
        style={{ minHeight: 58, borderRadius: 14, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line, paddingHorizontal: 16, fontFamily: pismo.mono, fontSize: 22, letterSpacing: kod ? 4 : 0, color: barvy.ink }}
        accessibilityLabel={c.kod}
      />
      {upravit ? (
        <View style={{ gap: 6 }}>
          <Telo velikost={15} tucne>{c.server}</Telo>
          <TextInput
            value={adresa}
            editable={!busy}
            onChangeText={(t) => onZmena(t, kod)}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            accessibilityLabel={c.server}
            style={{ minHeight: 52, borderRadius: 14, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line, paddingHorizontal: 14, fontFamily: pismo.mono, fontSize: 15, color: barvy.ink }}
          />
        </View>
      ) : (
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => setUpravit(true)} style={{ minHeight: 48, justifyContent: 'center' }}>
          <Telo velikost={14} barva={barvy.fg2}>{adresa}</Telo>
          <Telo velikost={15} barva={barvy.lavText} tucne>Změnit adresu centra</Telo>
        </Pressable>
      )}
      {chyba || (kod && !/^[A-Z0-9]{1,6}$/.test(kod)) ? (
        <View accessibilityLiveRegion="polite">
          <Telo velikost={15} barva={barvy.chyba}>{chyba || c.chybaKod}</Telo>
        </View>
      ) : null}
      <Tlacitko
        text={busy ? 'Připojuji…' : doma ? cs.domov.dalsi : c.pripojit}
        disabled={busy || !platny}
        onPress={odeslat}
      />
      {sken ? (
        <Skener
          onZavrit={() => setSken(false)}
          onKod={(data) => {
            setSken(false);
            const q = precistQr(data, druh);
            if (!q) {
              onZmena(adresa, '', doma ? 'Použijte aktivační QR kód pro Huga domů.' : 'Použijte QR kód z pozvánky k návštěvě.');
              return;
            }
            onZmena(q.url ?? adresa, q.kod);
          }}
        />
      ) : null}
    </View>
  );
}

function zprava(e: unknown) {
  if (!(e instanceof ApiChyba)) return 'Přístup se nepodařilo uložit do telefonu. Zkuste to znovu.';
  if (e.status === 429) return 'Příliš mnoho pokusů. Počkejte prosím a zkuste to později.';
  if (e.status >= 400 && e.status < 500) return c.chybaNeplatny;
  return c.chybaSpojeni;
}

export function RodicPripojeni({ pripojeno }: { pripojeno: () => void }) {
  const navsteva = useStav((s) => s.navsteva);
  const demo = useStav((s) => s.demo);
  const server = useStav((s) => s.server);
  const ztlumeno = useStav((s) => s.ztlumeno);
  const problem = useZive((z) => z.chyba);
  const [kod, setKod] = useState('');
  const [adresa, setAdresa] = useState(server || VYCHOZI_SERVER);
  const [chyba, setChyba] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cesky, setCesky] = useState<boolean | null>(null);
  useEffect(() => {
    void maCeskyHlas().then(setCesky);
    return zrusitParovani;
  }, []);

  const pripojit = async (cil: string) => {
    setChyba(null);
    setBusy(true);
    try {
      if (await pripojitKodem(cil, kod)) pripojeno();
    } catch (e) {
      setChyba(zprava(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      {navsteva ? (
        <Karta style={{ gap: 10 }}>
          <Telo barva={barvy.fg2} velikost={15}>{demo ? c.demo : c.pripojeno}</Telo>
          <Nadpis velikost={23}>{navsteva.jmeno}</Nadpis>
          <Telo velikost={16}>{jeVysetreni(navsteva.vysetreni) ? postupy[navsteva.vysetreni].nazev : 'Jiné vyšetření'}</Telo>
          {!demo ? <Telo velikost={14} barva={barvy.fg2}>{server}</Telo> : null}
          <Tlacitko
            text={demo ? 'Ukončit ukázku' : c.odpojit}
            varianta="bila"
            onPress={() => demo ? void odpojit() : Alert.alert('Odpojit návštěvu?', 'Sdílení se zastaví a neodeslaná příprava se z fronty smaže. Pro nové připojení si vyžádejte kód.', [
              { text: cs.obecne.zpet, style: 'cancel' },
              { text: c.odpojit, style: 'destructive', onPress: () => { setKod(''); void odpojit(); } },
            ])}
          />
        </Karta>
      ) : (
        <>
          <Nadpis velikost={26}>{c.nadpis}</Nadpis>
          {problem ? (
            <View accessibilityLiveRegion="polite">
              <Telo velikost={16} barva={barvy.chyba}>
                {problem === 'vyprselo' ? 'Přístup k návštěvě skončil. Požádejte sestřičku o novou pozvánku.' : 'Přístup se nepodařilo smazat. Zkuste odpojení znovu.'}
              </Telo>
              {problem === 'uloziste' ? <Tlacitko text={cs.obecne.zkusitZnovu} onPress={() => void odpojit()} /> : null}
            </View>
          ) : null}
          <Telo velikost={16} barva={barvy.fg2}>{c.popis}</Telo>
          <PripojovaciKod
            druh="navsteva" adresa={adresa} kod={kod} chyba={chyba} busy={busy}
            onZmena={(a, k, ch) => { setAdresa(a); setKod(k); setChyba(ch ?? null); }}
            onPokracovat={pripojit}
          />
        </>
      )}

      <Nadpis velikost={21} style={{ marginTop: 12 }}>{c.nastaveni}</Nadpis>
      <Karta style={{ gap: 14 }}>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={c.zvuk}
          accessibilityState={{ checked: !ztlumeno }}
          onPress={() => {
            if (!ztlumeno) umlcet();
            zmenit((s) => ({ ztlumeno: !s.ztlumeno }));
          }}
          style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}
        >
          <Telo tucne style={{ flex: 1 }}>{c.zvuk}</Telo>
          <View style={{ width: 52, height: 32, borderRadius: 16, backgroundColor: ztlumeno ? barvy.greyLip : barvy.potvrzeni, padding: 3, alignItems: ztlumeno ? 'flex-start' : 'flex-end' }}>
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: barvy.white }} />
          </View>
        </Pressable>
        {cesky === false ? (
          <View style={{ backgroundColor: barvy.peachLight, borderRadius: 14, padding: 12, gap: 10 }}>
            <Telo velikost={15}>{c.bezCestiny}</Telo>
            <Tlacitko text={c.doinstalovat} varianta="peach" onPress={otevritNastaveniHlasu} />
          </View>
        ) : null}
        <Telo velikost={15} barva={barvy.fg2}>{c.soukromi}</Telo>
        <SmazatTlacitko />
      </Karta>
      {__DEV__ && !navsteva ? (
        <Tlacitko text={cs.rodic.zive.demo} disabled={busy} varianta="bila" onPress={() => { zapnoutDemo(); pripojeno(); }} />
      ) : null}
    </ScrollView>
  );
}
