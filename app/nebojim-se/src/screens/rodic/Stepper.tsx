/** Vodorovná řada zastávek (stejné uzly jako dětská mapa). Aktuální krok pulzuje. */
import { memo, useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { PixelArt, sedePixely } from '../../components/PixelArt';
import { postupy, type Vysetreni } from '../../content/procedures';
import { barvy, pismo } from '../../theme';

const Uzel = memo(function Uzel({ stav, ikona, zNemocnice }: { stav: 'hotovo' | 'ted' | 'pak'; ikona: Parameters<typeof PixelArt>[0]['sprite']; zNemocnice: boolean }) {
  const omezit = useReducedMotion();
  const m = useSharedValue(1);
  useEffect(() => {
    if (stav === 'ted' && !omezit) m.value = withRepeat(withSequence(withTiming(1.05, { duration: 1100 }), withTiming(1, { duration: 1100 })), -1);
    else {
      cancelAnimation(m);
      m.set(1);
    }
  }, [stav, omezit, m]);
  const styl = useAnimatedStyle(() => ({ transform: [{ scale: m.value }] }));
  const [b, ret] = stav === 'hotovo' ? [barvy.mint, barvy.mintLip] : stav === 'ted' ? [barvy.lav, barvy.lavLip] : [barvy.grey, barvy.greyLip];
  return (
    <Animated.View style={[{ width: 46, height: 50 }, styl]}>
      <View style={{ position: 'absolute', top: 4, width: 46, height: 46, borderRadius: 23, backgroundColor: ret }} />
      <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: b, alignItems: 'center', justifyContent: 'center' }}>
        {stav === 'hotovo' ? <PixelArt sprite="check" velikost={28} /> : <PixelArt sprite={ikona} velikost={26} barvy={stav === 'pak' ? sedePixely : undefined} />}
      </View>
      {zNemocnice ? <View style={{ position: 'absolute', right: -2, top: -2, width: 14, height: 14, borderRadius: 7, backgroundColor: barvy.pink, borderWidth: 2, borderColor: barvy.white }} /> : null}
    </Animated.View>
  );
});

/** `ted` = aktuální krok návštěvy (živě); bez něj se ukazuje příprava doma. */
export function Stepper({ vysetreni, hotovo, zNemocnice = [], ted }: { vysetreni: Vysetreni; hotovo: string[]; zNemocnice?: string[]; ted?: string | null }) {
  const kroky = postupy[vysetreni].kroky;
  const iTed = ted ? kroky.findIndex((k) => k.id === ted) : -1;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
      {kroky.map((k, i) => {
        const stav: 'hotovo' | 'ted' | 'pak' =
          ted !== undefined ? (iTed > i || (ted === 'hotovo' && i === iTed) ? 'hotovo' : i === iTed ? 'ted' : 'pak') : hotovo.includes(k.id) ? 'hotovo' : 'pak';
        return (
          <View key={k.id} style={{ flex: 1, alignItems: 'center' }}>
            {i > 0 ? <View style={{ position: 'absolute', top: 21, right: '50%', left: '-50%', height: 4, borderRadius: 2, backgroundColor: stav === 'pak' ? barvy.grey : barvy.mint }} /> : null}
            <Uzel stav={stav} ikona={k.ikona} zNemocnice={zNemocnice.includes(k.id)} />
            <Text style={{ fontFamily: pismo.teloTucne, fontSize: 11, color: stav === 'pak' ? barvy.greyText : barvy.ink, marginTop: 4 }} numberOfLines={1}>
              {k.nazev}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
