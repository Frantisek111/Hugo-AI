/** Hugo domů: první aktivace (QR nebo kód → PIN dvakrát) a příště jen PIN. */
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Karta, Mono, Nadpis, Telo, Tlacitko } from '../../../components/prvky';
import { Maskot } from '../../../components/Maskot';
import { cs } from '../../../i18n/cs';
import { ApiChyba, precistQr } from '../../../net/api';
import { aktivovat, odemknout, zapomenout } from '../../../net/domov';
import { useStav, VYCHOZI_SERVER } from '../../../store/store';
import { barvy, pismo } from '../../../theme';
import { Skener } from '../RodicPripojeni';
import { PinPad } from './prvky';

const textChyby = (e: unknown) =>
  e instanceof ApiChyba ? (e.status === 0 ? 'Bez spojení s nemocnicí. Zkontrolujte internet.' : e.message) : 'Nepodařilo se. Zkuste to znovu.';

export function DomovOdemknout() {
  const d = useStav((s) => s.hugoDoma)!;
  const [chyba, setChyba] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 18, alignItems: 'center', paddingTop: 30 }}>
      <Maskot nalada="klid" velikost={96} />
      <Nadpis velikost={26} center>{cs.domov.odemknoutNadpis(d.jmeno.split(' ')[0])}</Nadpis>
      <Telo center barva={barvy.fg2}>{cs.domov.odemknoutPopis}</Telo>
      <PinPad
        chyba={chyba}
        zaneprazdneno={busy}
        onHotovo={async (pin) => {
          setBusy(true);
          setChyba(null);
          try { await odemknout(pin); } catch (e) { setChyba(textChyby(e)); } finally { setBusy(false); }
        }}
      />
      <Pressable
        hitSlop={10}
        onPress={() => Alert.alert(cs.domov.jinyTelefon, cs.domov.jinyTelefonPotvrdit, [
          { text: cs.obecne.zpet, style: 'cancel' },
          { text: cs.domov.jinyTelefon, style: 'destructive', onPress: () => void zapomenout() },
        ])}
      >
        <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.lavLip, marginTop: 6 }}>{cs.domov.jinyTelefon}</Text>
      </Pressable>
    </ScrollView>
  );
}

export function DomovAktivace() {
  const [krok, setKrok] = useState<'kod' | 'pin' | 'pin2'>('kod');
  const [kod, setKod] = useState('');
  const [server, setServer] = useState(VYCHOZI_SERVER);
  const [ukazatAdresu, setUkazatAdresu] = useState(false);
  const [pin, setPin] = useState('');
  const [chyba, setChyba] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sken, setSken] = useState(false);

  if (krok !== 'kod') {
    return (
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, alignItems: 'center', paddingTop: 30 }}>
        <Maskot nalada="radost" velikost={88} />
        <Nadpis velikost={26} center>{krok === 'pin' ? cs.domov.pinNadpis : cs.domov.pinZnovu}</Nadpis>
        {krok === 'pin' ? <Telo center barva={barvy.fg2}>{cs.domov.pinPopis}</Telo> : null}
        <PinPad
          key={krok}
          chyba={chyba}
          zaneprazdneno={busy}
          onHotovo={async (p) => {
            if (krok === 'pin') { setPin(p); setChyba(null); setKrok('pin2'); return; }
            if (p !== pin) { setChyba(cs.domov.pinNesedi); setKrok('pin'); return; }
            setBusy(true);
            try {
              await aktivovat(server, kod, p);
            } catch (e) {
              const t = textChyby(e);
              setChyba(t);
              setKrok(e instanceof ApiChyba && e.status === 404 ? 'kod' : 'pin');
            } finally {
              setBusy(false);
            }
          }}
        />
        <Pressable hitSlop={10} onPress={() => { setKrok('kod'); setChyba(null); }}>
          <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.lavLip }}>{cs.obecne.zpet}</Text>
        </Pressable>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Maskot nalada="klid" velikost={72} />
        <Nadpis velikost={26} style={{ flex: 1 }}>{cs.domov.pripojitNadpis}</Nadpis>
      </View>
      <Telo velikost={16} barva={barvy.fg2}>{cs.domov.pripojitPopis}</Telo>
      <Tlacitko text={cs.domov.skenovat} onPress={() => setSken(true)} vyska={60} />
      <Karta style={{ gap: 10 }}>
        <Mono>{cs.domov.kodRucne}</Mono>
        <TextInput
          value={kod}
          onChangeText={(t) => setKod(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={7}
          placeholder="K7M4QX"
          placeholderTextColor={barvy.greyText}
          style={{ height: 58, borderRadius: 14, backgroundColor: barvy.cream, borderWidth: 2, borderColor: barvy.line, paddingHorizontal: 16, fontFamily: pismo.nadpis, fontSize: 26, letterSpacing: 6, color: barvy.ink }}
          accessibilityLabel={cs.domov.kodRucne}
        />
        {ukazatAdresu ? (
          <TextInput
            value={server}
            onChangeText={setServer}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={{ height: 48, borderRadius: 12, backgroundColor: barvy.cream, borderWidth: 2, borderColor: barvy.line, paddingHorizontal: 12, fontFamily: pismo.mono, fontSize: 14, color: barvy.ink }}
            accessibilityLabel={cs.domov.adresa}
          />
        ) : (
          <Pressable hitSlop={8} onPress={() => setUkazatAdresu(true)}>
            <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.lavLip }}>{cs.domov.adresa}</Text>
          </Pressable>
        )}
        {chyba ? <Telo velikost={15} barva={barvy.pinkLip}>{chyba}</Telo> : null}
        <Tlacitko text={cs.domov.dalsi} varianta="mint" disabled={kod.length !== 6} onPress={() => { setChyba(null); setKrok('pin'); }} />
      </Karta>
      {sken ? (
        <Skener
          onZavrit={() => setSken(false)}
          onKod={(data) => {
            setSken(false);
            const q = precistQr(data);
            if (!q) return;
            if (q.url) setServer(q.url);
            setKod(q.kod);
            setChyba(null);
            setKrok('pin');
          }}
        />
      ) : null}
    </ScrollView>
  );
}
