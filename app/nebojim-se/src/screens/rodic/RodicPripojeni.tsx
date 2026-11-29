/** Rodič, Připojení: QR od sestřičky nebo kód ze 6 znaků, ukázka bez serveru, nastavení a smazání dat. */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Karta, Mono, Nadpis, Telo, Tlacitko } from '../../components/prvky';
import { Maskot } from '../../components/Maskot';
import { postupy } from '../../content/procedures';
import { cs } from '../../i18n/cs';
import { smazatVse, useStav, zmenit, VYCHOZI_SERVER } from '../../store/store';
import { ApiChyba, precistQr } from '../../net/api';
import { kodDema, odpojit, pripojitKodem, zapnoutDemo } from '../../net/zive';
import { maCeskyHlas, otevritNastaveniHlasu, umlcet } from '../../audio/zvuk';
import { barvy, pismo } from '../../theme';
import { Obrazovka, ZavritTlacitko } from '../spolecne';

export function Skener({ onKod, onZavrit }: { onKod: (data: string) => void; onZavrit: () => void }) {
  const [povoleni, pozadat] = useCameraPermissions();
  const hotovo = useRef(false);
  return (
    <Modal visible animationType="slide" onRequestClose={onZavrit}>
      <Obrazovka barva={barvy.plum}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', padding: 8 }}>
          <ZavritTlacitko onPress={onZavrit} barva={barvy.cream} />
        </View>
        {!povoleni ? null : !povoleni.granted ? (
          <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 18 }}>
            <Telo barva={barvy.cream} center>
              {cs.rodic.pripojeni.kamera}
            </Telo>
            <Tlacitko text={cs.rodic.pripojeni.kameraPovolit} varianta="pink" onPress={() => void pozadat()} />
          </View>
        ) : (
          <View style={{ flex: 1, padding: 20, gap: 16 }}>
            <View style={{ flex: 1, borderRadius: 24, overflow: 'hidden', borderWidth: 4, borderColor: barvy.lav }}>
              <CameraView
                style={{ flex: 1 }}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => {
                  if (hotovo.current) return;
                  if (!precistQr(data)) return;
                  hotovo.current = true;
                  onKod(data);
                }}
              />
            </View>
            <Telo barva={barvy.cream} center>
              {cs.rodic.pripojeni.skenNapoveda}
            </Telo>
          </View>
        )}
      </Obrazovka>
    </Modal>
  );
}

function PoleKodu({ hodnota, onZmena, onOdeslat }: { hodnota: string; onZmena: (s: string) => void; onOdeslat: () => void }) {
  const vstup = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <Pressable onPress={() => vstup.current?.focus()} accessibilityLabel={cs.rodic.pripojeni.kod}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 58, borderRadius: 14, backgroundColor: barvy.white, borderWidth: 2, borderColor: i === hodnota.length ? barvy.lav : barvy.line, borderBottomWidth: 5, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: pismo.nadpis, fontSize: 24, color: barvy.ink }}>{hodnota[i] ?? ''}</Text>
          </View>
        ))}
      </View>
      <TextInput
        ref={vstup}
        value={hodnota}
        onChangeText={(t) => onZmena(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
        onSubmitEditing={onOdeslat}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={6}
        returnKeyType="go"
        style={{ position: 'absolute', opacity: 0.02, width: '100%', height: 58 }}
        accessibilityLabel={cs.rodic.pripojeni.kod}
      />
    </Pressable>
  );
}

export function RodicPripojeni() {
  const navsteva = useStav((s) => s.navsteva);
  const demo = useStav((s) => s.demo);
  const server = useStav((s) => s.server);
  const ztlumeno = useStav((s) => s.ztlumeno);
  const [kod, setKod] = useState('');
  const [adresa, setAdresa] = useState(server);
  const [ukazatAdresu, setUkazatAdresu] = useState(server !== VYCHOZI_SERVER);
  const [chyba, setChyba] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sken, setSken] = useState(false);
  const [cesky, setCesky] = useState<boolean | null>(null);
  useEffect(() => {
    void maCeskyHlas().then(setCesky);
  }, []);

  const pripojit = async (k: string, url?: string) => {
    if (!/^[A-Z0-9]{6}$/.test(k)) return setChyba(cs.rodic.pripojeni.chybaKod);
    const cil = (url ?? adresa).trim() || VYCHOZI_SERVER;
    setChyba(null);
    setBusy(true);
    try {
      await pripojitKodem(cil, k);
      setKod('');
    } catch (e) {
      setChyba(e instanceof ApiChyba && e.status >= 400 ? cs.rodic.pripojeni.chybaNeplatny : cs.rodic.pripojeni.chybaSpojeni);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      {navsteva ? (
        <Karta barva={barvy.mintLight} style={{ borderColor: barvy.mint, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Maskot nalada="radost" velikost={60} />
            <View style={{ flex: 1 }}>
              <Mono barva={barvy.mintLip}>{demo ? cs.rodic.pripojeni.demo : cs.rodic.pripojeni.pripojeno}</Mono>
              <Nadpis velikost={22}>{navsteva.jmeno}</Nadpis>
              <Telo velikost={15} barva={barvy.fg2}>
                {[postupy[navsteva.vysetreni as 'odber']?.nazev ?? String(navsteva.vysetreni), navsteva.cas].filter(Boolean).join(', ')}
              </Telo>
            </View>
          </View>
          <Tlacitko text={cs.rodic.pripojeni.odpojit} varianta="bila" onPress={() => void odpojit()} />
        </Karta>
      ) : (
        <>
          <Nadpis velikost={24}>{cs.rodic.pripojeni.nadpis}</Nadpis>
          <Telo velikost={15} barva={barvy.fg2}>
            {cs.rodic.pripojeni.popis}
          </Telo>
          <Tlacitko text={cs.rodic.pripojeni.skenovat} onPress={() => setSken(true)} />
          <Mono>{cs.rodic.pripojeni.kod}</Mono>
          <PoleKodu hodnota={kod} onZmena={setKod} onOdeslat={() => void pripojit(kod)} />
          {ukazatAdresu ? (
            <View style={{ gap: 6 }}>
              <Mono>{cs.rodic.pripojeni.server}</Mono>
              <TextInput
                value={adresa}
                onChangeText={setAdresa}
                onEndEditing={() => zmenit(() => ({ server: adresa.trim() || VYCHOZI_SERVER }))}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={{ height: 52, borderRadius: 14, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line, paddingHorizontal: 14, fontFamily: pismo.mono, fontSize: 15, color: barvy.ink }}
              />
            </View>
          ) : (
            <Pressable onPress={() => setUkazatAdresu(true)} hitSlop={8}>
              <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.lavLip }}>{cs.rodic.pripojeni.server}</Text>
            </Pressable>
          )}
          {chyba ? (
            <Telo velikost={15} barva={barvy.pinkLip}>
              {chyba}
            </Telo>
          ) : null}
          <Tlacitko text={busy ? '…' : cs.rodic.pripojeni.pripojit} varianta="mint" disabled={busy || kod.length !== 6} onPress={() => void pripojit(kod)} />

          <Karta style={{ gap: 10 }}>
            <Nadpis velikost={18}>{cs.rodic.pripojeni.demo}</Nadpis>
            <Telo velikost={15} barva={barvy.fg2}>
              {`${cs.rodic.pripojeni.demoPopis} Zkušební server: kód ${kodDema}.`}
            </Telo>
            <Tlacitko text={cs.rodic.zive.demo} varianta="bila" onPress={zapnoutDemo} />
          </Karta>
        </>
      )}

      <Nadpis velikost={21} style={{ marginTop: 8 }}>
        {cs.rodic.pripojeni.nastaveni}
      </Nadpis>
      <Karta style={{ gap: 14 }}>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: !ztlumeno }}
          onPress={() => {
            if (!ztlumeno) umlcet();
            zmenit((s) => ({ ztlumeno: !s.ztlumeno }));
          }}
          style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}
        >
          <Telo tucne style={{ flex: 1 }}>
            {cs.rodic.pripojeni.zvuk}
          </Telo>
          <View style={{ width: 52, height: 32, borderRadius: 16, backgroundColor: ztlumeno ? barvy.grey : barvy.mint, padding: 3, alignItems: ztlumeno ? 'flex-start' : 'flex-end' }}>
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: barvy.white }} />
          </View>
        </Pressable>
        {cesky === false ? (
          <View style={{ backgroundColor: barvy.peachLight, borderRadius: 14, padding: 12, gap: 10 }}>
            <Telo velikost={15}>{cs.rodic.pripojeni.bezCestiny}</Telo>
            <Tlacitko text={cs.rodic.pripojeni.doinstalovat} varianta="peach" onPress={otevritNastaveniHlasu} />
          </View>
        ) : null}
        <Telo velikost={14} barva={barvy.fg2}>
          {cs.rodic.pripojeni.soukromi}
        </Telo>
        <Tlacitko
          text={cs.rodic.pripojeni.smazat}
          varianta="bila"
          onPress={() =>
            Alert.alert(cs.rodic.pripojeni.smazat, cs.rodic.pripojeni.smazatPotvrdit, [
              { text: cs.obecne.zpet, style: 'cancel' },
              {
                text: cs.rodic.pripojeni.smazat,
                style: 'destructive',
                onPress: async () => {
                  await odpojit();
                  await smazatVse();
                },
              },
            ])
          }
        />
      </Karta>

      {sken ? (
        <Skener
          onZavrit={() => setSken(false)}
          onKod={(data) => {
            setSken(false);
            const q = precistQr(data);
            if (!q) return;
            if (q.url) {
              setAdresa(q.url);
              zmenit(() => ({ server: q.url! }));
            }
            setKod(q.kod);
            void pripojit(q.kod, q.url);
          }}
        />
      ) : null}
    </ScrollView>
  );
}
