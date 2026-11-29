/**
 * HUGO – Nebojím se: příprava dítěte a rodiče na odběr krve, EKG a ultrazvuk (Hack jak Brno, výzva 05, FN Brno).
 * Dítě: cesta s lekcemi a hrami (offline). Rodič: příprava, živé zprávy z návštěvy, připojení k HUGO Centru.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInLeft, FadeInRight, useReducedMotion } from 'react-native-reanimated';
import { NavProvider, useNav, type Trasa } from './src/navigace';
import { nacist, ziskat, useStav } from './src/store/store';
import { pripravitZvuk } from './src/audio/zvuk';
import { spustit } from './src/net/zive';
import { token } from './src/net/api';
import { barvy } from './src/theme';
import { Uvod } from './src/screens/Uvod';
import { Volba } from './src/screens/Volba';
import { Mapa } from './src/screens/Mapa';
import { Lekce } from './src/screens/Lekce';
import { Plan } from './src/screens/Plan';
import { Sbirka } from './src/screens/Sbirka';
import { Rodic } from './src/screens/rodic/Rodic';
import { NalehaveKarta } from './src/screens/rodic/domov/prvky';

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

export default function App() {
  const [pisma] = useFonts({
    Geist_500Medium: require('./assets/fonts/Geist_500Medium.ttf'),
    Geist_600SemiBold: require('./assets/fonts/Geist_600SemiBold.ttf'),
    Geist_800ExtraBold: require('./assets/fonts/Geist_800ExtraBold.ttf'),
    GeistMono_500Medium: require('./assets/fonts/GeistMono_500Medium.ttf'),
  });
  const nacteno = useStav((s) => s.nacteno);
  const [start, setStart] = useState<Trasa | null>(null);

  useEffect(() => {
    void pripravitZvuk();
    void nacist().then(async () => {
      setStart(startovniTrasa());
      const s = ziskat();
      if (s.demo || (s.navsteva && (await token()))) spustit();
    });
  }, []);

  const pripraveno = pisma && nacteno && start;
  useEffect(() => {
    if (pripraveno) void SplashScreen.hideAsync().catch(() => {});
  }, [pripraveno]);

  if (!pripraveno) return <View style={{ flex: 1, backgroundColor: barvy.cream }} />;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <NavProvider start={start}>
        <Obrazovky />
        <NalehaveKarta />
      </NavProvider>
    </SafeAreaProvider>
  );
}
