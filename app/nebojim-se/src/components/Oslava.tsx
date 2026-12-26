/** Zpětná vazba zdola (Super! / Zkusíme znovu?) a oslava s nálepkou, hvězdou a konfetami. */
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  SlideInDown,
  SlideOutDown,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { barvy, pismo } from '../theme';
import { cs } from '../i18n/cs';
import { hmat, rict, zahrat } from '../audio/zvuk';
import { Konfety } from './Konfety';
import { Maskot } from './Maskot';
import { PixelArt } from './PixelArt';
import { Nadpis, Telo, Tlacitko } from './prvky';
import type { SpriteId } from './sprites';

/* ------------------------------------------------------------------ list zdola */

export function ListZdola({ dobre, nadpis, text, tlacitko, onDal }: { dobre: boolean; nadpis: string; text?: string; tlacitko: string; onDal: () => void }) {
  const okraje = useSafeAreaInsets();
  const omezit = useReducedMotion();
  useEffect(() => {
    zahrat(dobre ? 'ding' : 'hmm');
    void (dobre ? hmat.uspech() : hmat.pozor());
    rict(dobre ? 'lekce.spravne' : 'lekce.spatne', text ?? nadpis);
  }, [dobre, nadpis, text]);
  return (
    <Animated.View
      entering={omezit ? FadeIn.duration(200) : SlideInDown.duration(220)}
      exiting={omezit ? undefined : SlideOutDown.duration(180)}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: dobre ? barvy.mintLight : barvy.peachLight,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 20,
        paddingBottom: 20 + okraje.bottom,
        gap: 14,
      }}
      accessibilityLiveRegion="assertive"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Maskot nalada={dobre ? 'radost' : 'klid'} velikost={56} />
        <View style={{ flex: 1 }}>
            <Nadpis velikost={24} barva={dobre ? barvy.potvrzeni : barvy.ink}>
            {nadpis}
          </Nadpis>
          {text ? (
            <Telo velikost={15} barva={barvy.ink}>
              {text}
            </Telo>
          ) : null}
        </View>
      </View>
      <Tlacitko text={tlacitko} varianta={dobre ? 'mint' : 'peach'} onPress={onDal} zvuk={false} />
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ nálepka s otočením */

function OtaceciNalepka({ ikona, nazev, onOtoceno }: { ikona: SpriteId; nazev: string; onOtoceno: () => void }) {
  const r = useSharedValue(0);
  const [otocena, setOtocena] = useState(false);
  const pred = useAnimatedStyle(() => ({ transform: [{ perspective: 800 }, { rotateY: `${r.value}deg` }], opacity: r.value < 90 ? 1 : 0 }));
  const za = useAnimatedStyle(() => ({ transform: [{ perspective: 800 }, { rotateY: `${r.value - 180}deg` }], opacity: r.value >= 90 ? 1 : 0 }));
  const otocit = () => {
    if (otocena) return;
    setOtocena(true);
    zahrat('fanfara');
    void hmat.uspech();
    r.set(withTiming(180, { duration: 520, easing: Easing.inOut(Easing.cubic) }));
    onOtoceno();
  };
  const vel = 168;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={otocena ? nazev : cs.lekce.otocit} onPress={otocit} style={{ width: vel, height: vel + 8 }}>
      <Animated.View style={[{ position: 'absolute', width: vel, height: vel, borderRadius: 30, backgroundColor: barvy.lavLip, borderBottomWidth: 8, borderBottomColor: barvy.lavText, alignItems: 'center', justifyContent: 'center', backfaceVisibility: 'hidden' }, pred]}>
        <PixelArt sprite="hvezda" velikost={56} />
        <Text style={{ fontFamily: pismo.teloTucne, color: barvy.white, marginTop: 10, fontSize: 14 }}>{cs.lekce.otocit}</Text>
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', width: vel, height: vel, borderRadius: vel / 2, backgroundColor: barvy.white, borderWidth: 4, borderColor: barvy.white, borderBottomWidth: 10, borderBottomColor: barvy.creamLip, alignItems: 'center', justifyContent: 'center', backfaceVisibility: 'hidden' }, za]}>
        <View style={{ width: vel * 0.78, height: vel * 0.78, borderRadius: vel, backgroundColor: barvy.lavPale, alignItems: 'center', justifyContent: 'center' }}>
          <PixelArt sprite={ikona} velikost={vel * 0.44} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ +1 odvaha letí do hlavičky */

function LeticiHvezda({ start }: { start: number }) {
  const { width } = useWindowDimensions();
  const t = useSharedValue(0);
  useEffect(() => {
    if (!start) return;
    t.set(0);
    t.set(withDelay(500, withTiming(1, { duration: 900, easing: Easing.inOut(Easing.cubic) })));
  }, [start, t]);
  const styl = useAnimatedStyle(() => ({
    opacity: t.value === 0 ? 1 : interpolate(t.value, [0, 0.85, 1], [1, 1, 0]),
    transform: [
      { translateX: interpolate(t.value, [0, 1], [0, width / 2 - 70]) },
      { translateY: interpolate(t.value, [0, 1], [0, -320]) - Math.sin(t.value * Math.PI) * 60 },
      { scale: interpolate(t.value, [0, 0.2, 1], [1, 1.2, 0.5]) },
    ],
  }));
  if (!start) return null;
  return (
    <Animated.View pointerEvents="none" style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: barvy.peach, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 4, borderBottomColor: barvy.peachLip }, styl]}>
      <PixelArt sprite="hvezda" velikost={20} />
      <Text style={{ fontFamily: pismo.nadpis, fontSize: 16, color: barvy.plum }}>{cs.lekce.odvaha}</Text>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ celá oslava */

export function Oslava({ ikona, nazev, nova, onDal, horni, tlacitko = cs.lekce.zpetNaMapu }: { ikona: SpriteId; nazev: string; nova: boolean; onDal: () => void; horni?: ReactNode; tlacitko?: string }) {
  const [konfety, setKonfety] = useState(1);
  const [otoceno, setOtoceno] = useState(!nova);
  useEffect(() => {
    zahrat('ding');
    void hmat.uspech();
    rict('lekce.novaNalepka', nova ? cs.lekce.novaNalepka : cs.lekce.hraHotova);
  }, [nova]);
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 16 }}>
      {horni}
      <Maskot nalada="hrdy" velikost={120} />
      <Nadpis center velikost={30}>
        {otoceno ? nazev : cs.lekce.novaNalepka}
      </Nadpis>
      {nova ? (
        <OtaceciNalepka
          ikona={ikona}
          nazev={nazev}
          onOtoceno={() => {
            setOtoceno(true);
            setKonfety((k) => k + 1);
          }}
        />
      ) : (
        <View style={{ width: 150, height: 150, borderRadius: 75, backgroundColor: barvy.white, borderBottomWidth: 8, borderBottomColor: barvy.creamLip, alignItems: 'center', justifyContent: 'center' }}>
          <PixelArt sprite={ikona} velikost={72} />
        </View>
      )}
      {nova ? <LeticiHvezda start={1} /> : null}
      <Tlacitko text={tlacitko} varianta="mint" onPress={onDal} style={{ alignSelf: 'stretch' }} disabled={!otoceno} />
      <Konfety klic={konfety} />
    </ScrollView>
  );
}
