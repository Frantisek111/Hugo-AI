/** Potření: padají studené kapky a vločky, dítě je 5 s chytá ťuknutím. Kolik chytí, je jedno, vždycky vyhraje. */
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { PixelArt } from '../components/PixelArt';
import { hmat, zahrat } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy, pismo } from '../theme';
import { Plocha, Pokyn, type HraProps } from './spolecne';

const DELKA = 5;
interface Kus {
  id: number;
  x: number;
  vlocka: boolean;
  rychlost: number;
}

const Padajici = memo(function Padajici({ kus, vyska, onChyceno, onPryc }: { kus: Kus; vyska: number; onChyceno: (id: number) => void; onPryc: (id: number) => void }) {
  const y = useSharedValue(-60);
  const m = useSharedValue(1);
  useEffect(() => {
    y.value = withTiming(vyska + 10, { duration: kus.rychlost, easing: Easing.in(Easing.quad) }, (ok) => {
      if (ok) runOnJS(onPryc)(kus.id);
    });
  }, [y, vyska, kus, onPryc]);
  const styl = useAnimatedStyle(() => ({ transform: [{ translateX: kus.x }, { translateY: y.value }, { scale: m.value }] }));
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, styl]}>
      <Pressable
        hitSlop={10}
        accessibilityLabel={kus.vlocka ? 'vločka' : 'kapka'}
        onPress={() => {
          m.set(withTiming(0, { duration: 140 }));
          onChyceno(kus.id);
        }}
        style={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center' }}
      >
        <PixelArt sprite={kus.vlocka ? 'vlocka' : 'kapka'} velikost={46} />
      </Pressable>
    </Animated.View>
  );
});

export function Kapky({ onHotovo }: HraProps) {
  const [kusy, setKusy] = useState<Kus[]>([]);
  const [chyceno, setChyceno] = useState(0);
  const [zbyva, setZbyva] = useState(DELKA);
  const [sirka, setSirka] = useState(0);
  const id = useRef(0);
  const konec = useRef(false);

  useEffect(() => {
    if (!sirka) return;
    const pridat = setInterval(() => {
      if (konec.current) return;
      const n = { id: ++id.current, x: 8 + Math.random() * (sirka - 72), vlocka: Math.random() < 0.5, rychlost: 2100 + Math.random() * 900 };
      setKusy((k) => [...k, n]);
    }, 420);
    const odpocet = setInterval(() => {
      setZbyva((z) => {
        if (z <= 1) {
          konec.current = true;
          clearInterval(pridat);
          clearInterval(odpocet);
          zahrat('ding');
          void hmat.uspech();
          setTimeout(onHotovo, 700);
          return 0;
        }
        return z - 1;
      });
    }, 1000);
    return () => {
      clearInterval(pridat);
      clearInterval(odpocet);
    };
  }, [sirka, onHotovo]);

  const pryc = useRef((kid: number) => setKusy((k) => k.filter((x) => x.id !== kid))).current;
  const chytit = useRef((kid: number) => {
    zahrat('bublina');
    void hmat.lehce();
    setChyceno((c) => c + 1);
    setTimeout(() => setKusy((k) => k.filter((x) => x.id !== kid)), 150);
  }).current;

  return (
    <View>
      <Plocha barva={barvy.skyLight}>
        {(w, h) => {
          if (w !== sirka) setTimeout(() => setSirka(w), 0);
          return (
            <View style={{ width: w, height: h }}>
              {kusy.map((k) => (
                <Padajici key={k.id} kus={k} vyska={h} onChyceno={chytit} onPryc={pryc} />
              ))}
              <View style={{ position: 'absolute', right: 12, top: 10, backgroundColor: barvy.white, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 }}>
                <Text style={{ fontFamily: pismo.mono, fontSize: 14, color: barvy.ink }}>{cs.hry.kapkyCas(zbyva)}</Text>
              </View>
            </View>
          );
        }}
      </Plocha>
      <Pokyn>{cs.hry.kapkyChyceno(chyceno)}</Pokyn>
    </View>
  );
}
