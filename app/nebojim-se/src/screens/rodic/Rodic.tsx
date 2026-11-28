/** Režim pro rodiče: záložky Příprava, Živě, Připojení. Tmavá hlavička, ať je jasné, že tohle není pro dítě. */
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../components/Logo';
import { cs } from '../../i18n/cs';
import { useNav } from '../../navigace';
import { useStav, zmenit } from '../../store/store';
import { useZive } from '../../net/zive';
import { barvy, pismo } from '../../theme';
import { hmat, umlcet } from '../../audio/zvuk';
import { Obrazovka } from '../spolecne';
import { RodicPriprava } from './RodicPriprava';
import { RodicZive } from './RodicZive';
import { RodicPripojeni } from './RodicPripojeni';

type Tab = 'priprava' | 'zive' | 'pripojeni';

export function Rodic() {
  const nav = useNav();
  const navsteva = useStav((s) => s.navsteva);
  const domov = useStav((s) => s.domov);
  const vysetreni = useStav((s) => s.vysetreni);
  const bezi = useZive((z) => z.stav === 'probiha');
  const [tab, setTab] = useState<Tab>(navsteva ? 'zive' : 'priprava');
  const okraje = useSafeAreaInsets();

  useEffect(() => umlcet(), []);

  const kDitete = () => {
    if (domov !== 'dite') zmenit(() => ({ domov: 'dite' }));
    if (nav.hloubka > 1) nav.zpet();
    else nav.znovu(vysetreni ? { jmeno: 'mapa' } : { jmeno: 'volba' });
  };

  return (
    <Obrazovka barva={barvy.cream} style={{ paddingTop: 0 }}>
      <StatusBar style="light" />
      <View style={{ height: okraje.top, backgroundColor: barvy.plum }} />
      <View style={{ backgroundColor: barvy.plum, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomLeftRadius: 22, borderBottomRightRadius: 22 }}>
        <Logo barva={barvy.cream} vyska={22} />
        <Text style={{ fontFamily: pismo.mono, fontSize: 12, color: barvy.lavLight, flex: 1 }}>{cs.mapa.proRodice.toLowerCase()}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={kDitete}
          style={{ height: 40, borderRadius: 20, paddingHorizontal: 14, backgroundColor: 'rgba(251,244,230,0.12)', justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.cream }}>{cs.rodic.kDitete}</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1 }}>
        {tab === 'priprava' ? <RodicPriprava /> : tab === 'zive' ? <RodicZive kPripojeni={() => setTab('pripojeni')} /> : <RodicPripojeni />}
      </View>

      <View style={{ flexDirection: 'row', backgroundColor: barvy.white, borderTopWidth: 2, borderTopColor: barvy.line, paddingTop: 6, paddingBottom: 6 }} accessibilityRole="tablist">
        {(['priprava', 'zive', 'pripojeni'] as Tab[]).map((t) => {
          const zap = tab === t;
          return (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: zap }}
              onPress={() => {
                void hmat.lehce();
                setTab(t);
              }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 56, gap: 4 }}
            >
              <View style={{ width: 44, height: 6, borderRadius: 3, backgroundColor: zap ? barvy.lav : 'transparent' }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {t === 'zive' && (bezi || navsteva) ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: bezi ? barvy.pinkDark : barvy.mint }} /> : null}
                <Text style={{ fontFamily: zap ? pismo.nadpis : pismo.teloTucne, fontSize: 15, color: zap ? barvy.ink : barvy.fg2 }}>{cs.rodic.taby[t]}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </Obrazovka>
  );
}
