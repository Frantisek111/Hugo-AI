/** Gumička: drž velkou pěst, dokud se svaly nenaplní (3 s). Puštění nic nekazí, jen se síla pomalu vrátí. */
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Easing, cancelAnimation, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { PixelArt } from '../components/PixelArt';
import { hmat, zahrat } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy } from '../theme';
import { Plocha, Pokyn, type HraProps } from './spolecne';

const DOBA = 3000;

export function Pest({ onHotovo }: HraProps) {
  const sila = useSharedValue(0);
  const [stav, setStav] = useState<'ceka' | 'drzi' | 'pustil' | 'hotovo'>('ceka');
  const tik = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (tik.current) clearInterval(tik.current);
  }, []);

  const hotovo = () => {
    if (tik.current) clearInterval(tik.current);
    setStav('hotovo');
    void hmat.uspech();
    zahrat('ding');
    setTimeout(onHotovo, 900);
  };

  const zmacknout = () => {
    if (stav === 'hotovo') return;
    setStav('drzi');
    const zbyva = (1 - sila.value) * DOBA;
    sila.value = withTiming(1, { duration: zbyva, easing: Easing.linear }, (ok) => {
      if (ok) runOnJS(hotovo)();
    });
    tik.current = setInterval(() => void hmat.lehce(), 350);
  };
  const pustit = () => {
    if (tik.current) clearInterval(tik.current);
    if (stav === 'hotovo' || sila.value >= 1) return;
    cancelAnimation(sila);
    setStav('pustil');
    sila.set(withTiming(Math.max(0, sila.value - 0.25), { duration: 700 }));
  };

  const pestStyl = useAnimatedStyle(() => ({ transform: [{ scale: 1 + sila.value * 0.25 }, { rotate: `${Math.sin(sila.value * 40) * 2 * sila.value}deg` }] }));
  const metr = useAnimatedStyle(() => ({ height: `${sila.value * 100}%` }));

  return (
    <View>
      <Plocha barva={barvy.pinkLight}>
        {(w, h) => (
          <View style={{ width: w, height: h, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28 }}>
            <Pressable
              onPressIn={zmacknout}
              onPressOut={pustit}
              accessibilityRole="button"
              accessibilityLabel="Pěst, podrž"
              style={{ width: 188, height: 188, borderRadius: 94, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line, borderBottomWidth: 8, borderBottomColor: barvy.pinkLip, alignItems: 'center', justifyContent: 'center' }}
            >
              <Animated.View style={pestStyl}>
                <PixelArt sprite="pest" velikost={110} />
              </Animated.View>
            </Pressable>
            {/* svalometr */}
            <View style={{ width: 34, height: 200, borderRadius: 17, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line, overflow: 'hidden', justifyContent: 'flex-end' }}>
              <Animated.View style={[{ backgroundColor: barvy.pinkDark, borderRadius: 14 }, metr]} />
            </View>
          </View>
        )}
      </Plocha>
      <Pokyn barva={stav === 'hotovo' ? barvy.mintLip : barvy.fg2}>
        {stav === 'hotovo' ? cs.hry.pestHotovo : stav === 'pustil' ? cs.hry.pestPust : cs.hry.pestDrz}
      </Pokyn>
    </View>
  );
}
