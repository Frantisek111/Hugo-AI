/**
 * HUGO – Nebojím se: příprava dítěte a rodiče na odběr krve, EKG a ultrazvuk (Hack jak Brno, výzva 05, FN Brno).
 * Dítě: cesta s lekcemi a hrami (offline). Rodič: příprava, živé zprávy z návštěvy, připojení k HUGO Centru.
 */
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInLeft, FadeInRight, useReducedMotion } from 'react-native-reanimated';
import { NavProvider, useNav, type Trasa } from './src/navigace';
import { nacist, ulozitZnovu, ziskat, useStav } from './src/store/store';
import { pripravitZvuk } from './src/audio/zvuk';
import { spustit } from './src/net/zive';
import { smazatTelefon, useMazani } from './src/net/soukromi';
import { barvy } from './src/theme';
import { Uvod } from './src/screens/Uvod';
import { Volba } from './src/screens/Volba';
import { Mapa } from './src/screens/Mapa';
import { Lekce } from './src/screens/Lekce';
import { Plan } from './src/screens/Plan';
import { Sbirka } from './src/screens/Sbirka';
import { Rodic } from './src/screens/rodic/Rodic';
import { Telo, Tlacitko } from './src/components/prvky';
import { SmazatTlacitko } from './src/screens/spolecne';
import { cs } from './src/i18n/cs';

void SplashScreen.preventAutoHideAsync().catch(() => {});

function Obrazovky() {
  const { trasa, hloubka, smer } = useNav();
  const omezit = useReducedMotion();
  const vstup = omezit ? FadeIn.duration(200) : smer > 0 ? FadeInRight.duration(220) : FadeInLeft.duration(220);
  const klic = `${hloubka}-${trasa.jmeno}-${'krok' in trasa ? trasa.krok : ''}`;
  return (
    <Animated.View key={klic} entering={vstup} style={{ flex: 1, backgroundColor: barvy.cream }}>
      {trasa.jmeno === 'uvod' ? <Uvod /> : null}
      {trasa.jmeno === 'volba' ? <Volba /> : null}
      {trasa.jmeno === 'mapa' ? <Mapa /> : null}
      {trasa.jmeno === 'lekce' ? <Lekce vysetreni={trasa.vysetreni} krok={trasa.krok} /> : null}
      {trasa.jmeno === 'plan' ? <Plan /> : null}
      {trasa.jmeno === 'sbirka' ? <Sbirka /> : null}
      {trasa.jmeno === 'rodic' ? <Rodic /> : null}
    </Animated.View>
  );
}

function startovniTrasa(): Trasa {
  const s = ziskat();
  if (!s.domov) return { jmeno: 'uvod' };
  if (s.domov === 'rodic') return { jmeno: 'rodic' };
  return s.vysetreni ? { jmeno: 'mapa' } : { jmeno: 'volba' };
}

async function obnovit() {
  await nacist();
  if (ziskat().navsteva) spustit();
}

function Obsah() {
  const mazani = useMazani();
  const chyba = useStav((s) => s.chybaUlozeni);
  const [cekam, setCekam] = useState(false);
  if (mazani || chyba === 'cteni') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: barvy.cream }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 18 }}>
          <View accessibilityLiveRegion="polite">
            <Telo center tucne>{mazani === 'mazani' ? 'Mažu data…' : mazani ? cs.obecne.chybaSmazani : cs.obecne.chybaCteni}</Telo>
          </View>
          {mazani === 'mazani' ? null : (
            <Tlacitko
              text={cs.obecne.zkusitZnovu}
              disabled={cekam}
              onPress={async () => {
                setCekam(true);
                if (mazani) await smazatTelefon();
                else await obnovit();
                setCekam(false);
              }}
            />
          )}
          {!mazani ? <SmazatTlacitko /> : null}
        </ScrollView>
      </SafeAreaView>
    );
  }
  return (
    <NavProvider start={startovniTrasa()}>
      <Obrazovky />
      {chyba === 'zapis' ? (
        <SafeAreaView edges={['bottom']} style={{ padding: 12, gap: 8, backgroundColor: barvy.peachLight }} accessibilityLiveRegion="polite">
          <Telo velikost={15}>{cs.obecne.chybaZapisu}</Telo>
          <Tlacitko text={cs.obecne.zkusitZnovu} vyska={46} onPress={() => void ulozitZnovu()} />
        </SafeAreaView>
      ) : null}
    </NavProvider>
  );
}

export default function App() {
  const [pisma, chybaPisma] = useFonts({
    Geist_500Medium: require('./assets/fonts/Geist_500Medium.ttf'),
    Geist_600SemiBold: require('./assets/fonts/Geist_600SemiBold.ttf'),
    Geist_800ExtraBold: require('./assets/fonts/Geist_800ExtraBold.ttf'),
    GeistMono_500Medium: require('./assets/fonts/GeistMono_500Medium.ttf'),
  });
  const nacteno = useStav((s) => s.nacteno);
  useEffect(() => {
    void pripravitZvuk();
    void obnovit();
  }, []);

  const pripraveno = (pisma || chybaPisma) && nacteno;
  useEffect(() => {
    if (pripraveno) void SplashScreen.hideAsync().catch(() => {});
  }, [pripraveno]);

  if (!pripraveno) return <View style={{ flex: 1, backgroundColor: barvy.cream }} />;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Obsah />
    </SafeAreaProvider>
  );
}
