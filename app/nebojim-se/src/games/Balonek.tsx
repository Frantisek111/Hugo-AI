/**
 * Dýchací balónek: drž prst = nádech 4 s (balónek i Hugo rostou), pusť = výdech „fůůů“ 4 s. Tři kola.
 * Puštění během nádechu nic nevrací zpět, jen počká. Stejný rytmus jako srdíčko medvídka při vpichu (4 s / 4 s).
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { Easing, cancelAnimation, runOnJS, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { Maskot } from '../components/Maskot';
import { PixelArt } from '../components/PixelArt';
import { hmat, rict, zahrat } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy, pismo } from '../theme';
import { Plocha, Pokyn, type HraProps } from './spolecne';

const KOL = 3;
const NADECH = 4000;
const VYDECH = 4000;
const MAX = 1.9;

export function Balonek({ onHotovo }: HraProps) {
  const b = useSharedValue(1);
  const maxMeritko = useDerivedValue(() => 1 + ((b.value - 1) / (MAX - 1)) * 0.12);
  const [faze, setFaze] = useState<'nadech' | 'vydech' | 'hotovo'>('nadech');
  const [drzi, setDrzi] = useState(false);
  const [kolo, setKolo] = useState(1);
  const [odpocet, setOdpocet] = useState(4);
  const casovac = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (casovac.current) clearInterval(casovac.current);
  }, []);

  const pocitat = (od: number, delka: number) => {
    if (casovac.current) clearInterval(casovac.current);
    const start = Date.now();
    setOdpocet(od);
    casovac.current = setInterval(() => {
      const zbyva = Math.max(1, Math.ceil((delka - (Date.now() - start)) / 1000));
      setOdpocet(zbyva);
    }, 200);
  };

  const doVydechu = () => {
    setFaze('vydech');
    setDrzi(false);
    void hmat.stredne();
    zahrat('vydech');
    rict('hra.balonek.fuu', 'Fůůů');
    pocitat(4, VYDECH);
    b.value = withTiming(1, { duration: VYDECH, easing: Easing.inOut(Easing.sin) }, (ok) => {
      if (ok) runOnJS(poVydechu)();
    });
  };

  const poVydechu = () => {
    if (casovac.current) clearInterval(casovac.current);
    setKolo((k) => {
      if (k >= KOL) {
        setFaze('hotovo');
        zahrat('ding');
        void hmat.uspech();
        setTimeout(onHotovo, 900);
        return k;
      }
      setFaze('nadech');
      setOdpocet(4);
      return k + 1;
    });
  };

  const zmacknout = () => {
    if (faze !== 'nadech') return;
    setDrzi(true);
    zahrat('nadech');
    void hmat.lehce();
    const zbyva = ((MAX - b.value) / (MAX - 1)) * NADECH;
    pocitat(Math.ceil(zbyva / 1000), zbyva);
    b.value = withTiming(MAX, { duration: zbyva, easing: Easing.inOut(Easing.sin) }, (ok) => {
      if (ok) runOnJS(doVydechu)();
    });
  };
  const pustit = () => {
    if (faze !== 'nadech') return;
    setDrzi(false);
    if (casovac.current) clearInterval(casovac.current);
    if (b.value < MAX) cancelAnimation(b);
  };

  const balon = useAnimatedStyle(() => ({ transform: [{ scale: b.value }] }));

  const pokyn =
    faze === 'hotovo' ? cs.lekce.hraHotova : faze === 'vydech' ? `${cs.hry.balonekVydech} ${odpocet}` : drzi ? `${cs.hry.balonekNadech} ${odpocet}` : cs.hry.balonekNadech;

  return (
    <View>
      <Plocha barva={faze === 'vydech' ? barvy.mintLight : barvy.lavPale}>
        {(w, h) => (
          <Pressable
            onPressIn={zmacknout}
            onPressOut={pustit}
            accessibilityRole="button"
            accessibilityLabel={pokyn}
            style={{ width: w, height: h, alignItems: 'center', justifyContent: 'center' }}
          >
            <View style={{ position: 'absolute', left: 14, top: 12 }}>
              <Text style={{ fontFamily: pismo.mono, fontSize: 13, color: barvy.fg2 }}>{cs.hry.balonekKolo(Math.min(kolo, KOL), KOL)}</Text>
            </View>
            <View style={{ position: 'absolute', left: 10, bottom: 10 }}>
              <Maskot nalada={faze === 'hotovo' ? 'radost' : 'klid'} velikost={78} meritko={faze === 'hotovo' ? undefined : maxMeritko} />
            </View>
            <Animated.View style={balon}>
              <PixelArt sprite="balonek" velikost={96} />
            </Animated.View>
            {/* velké číslo odpočtu */}
            <View style={{ position: 'absolute', right: 18, bottom: 14, width: 64, height: 64, borderRadius: 32, backgroundColor: barvy.white, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: barvy.line }}>
              <Text style={{ fontFamily: pismo.nadpis, fontSize: 30, color: faze === 'vydech' ? barvy.mintLip : barvy.lav }}>{faze === 'hotovo' ? '✓' : odpocet}</Text>
            </View>
          </Pressable>
        )}
      </Plocha>
      <Pokyn barva={barvy.ink}>{pokyn}</Pokyn>
    </View>
  );
}
