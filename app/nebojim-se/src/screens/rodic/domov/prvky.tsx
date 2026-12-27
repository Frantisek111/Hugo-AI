/* eslint-disable react-hooks/refs -- PanResponder: obsluha gest čte refy, nevolá se při vykreslení */
/** Hugo domů: PIN klávesnice, posuvník ve stylu aplikace, naléhavá karta a kostra při načítání. */
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Modal, PanResponder, Pressable, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { Maskot } from '../../../components/Maskot';
import { Nadpis, Telo, Tlacitko } from '../../../components/prvky';
import { hmat } from '../../../audio/zvuk';
import { cs } from '../../../i18n/cs';
import { obnovit, stavDomova, zamknout, zavritNalehave, useDomov } from '../../../net/domov';
import { PIN_DELKA } from '../../../net/domovTypy';
import { barvy, pismo } from '../../../theme';
import { casNedostupny, terminNavstevy } from '../termin';

/* ------------------------------------------------------------------ PIN */

export function PinPad({ onHotovo, chyba, zaneprazdneno }: { onHotovo: (pin: string) => void; chyba?: string | null; zaneprazdneno?: boolean }) {
  const [pin, setPin] = useState('');
  useEffect(() => {
    const odber = AppState.addEventListener('change', (s) => {
      if (s !== 'active') setPin('');
    });
    return () => odber.remove();
  }, []);
  const stisk = (c: string) => {
    if (zaneprazdneno) return;
    void hmat.lehce();
    const n = c === '⌫' ? pin.slice(0, -1) : (pin + c).slice(0, PIN_DELKA);
    setPin(n.length === PIN_DELKA ? '' : n);
    if (n.length === PIN_DELKA) onHotovo(n);
  };
  return (
    <View style={{ gap: 18, alignItems: 'center' }}>
      <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: 12 }} accessibilityLabel={`Zadáno ${pin.length} z ${PIN_DELKA} číslic`}>
        {Array.from({ length: PIN_DELKA }, (_, i) => (
          <View key={i} style={{ width: 18, height: 18, borderRadius: 4, backgroundColor: i < pin.length ? barvy.lav : barvy.grey }} />
        ))}
      </View>
      {chyba || zaneprazdneno ? (
        <View accessibilityLiveRegion="polite">
          <Telo velikost={15} barva={chyba ? barvy.chyba : barvy.fg2} center>{chyba || 'Ověřuji PIN…'}</Telo>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 3 * 84 + 2 * 14, gap: 14 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((c, i) =>
          c ? (
            <Tlacitko key={i} disabled={zaneprazdneno} varianta="bila" vyska={58} label={c === '⌫' ? 'Smazat poslední číslici' : c} style={{ width: 84 }} onPress={() => stisk(c)} zvuk={false}>
              <Text style={{ fontFamily: pismo.nadpis, fontSize: 26, color: barvy.ink }}>{c}</Text>
            </Tlacitko>
          ) : (
            <View key={i} style={{ width: 84 }} />
          ),
        )}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ posuvník */

export function Posuvnik({ hodnota, onZmena, label, barva = barvy.lav }: { hodnota: number; onZmena: (v: number) => void; label: string; barva?: string }) {
  const [sirka, setSirka] = useState(0);
  const sirkaRef = useRef(0);
  const posledni = useRef(hodnota);
  const zVolby = (x: number) => Math.round(Math.max(0, Math.min(100, (x / Math.max(1, sirkaRef.current)) * 100)) / 5) * 5;
  const pr = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => { posledni.current = zVolby(e.nativeEvent.locationX); onZmena(posledni.current); },
      onPanResponderMove: (e) => {
        const v = zVolby(e.nativeEvent.locationX);
        if (v !== posledni.current) { posledni.current = v; void hmat.lehce(); onZmena(v); }
      },
    }),
  ).current;
  const krok = (d: number) => {
    const v = Math.max(0, Math.min(100, hodnota + d));
    void hmat.lehce();
    onZmena(v);
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Tlacitko varianta="bila" vyska={48} style={{ width: 56 }} label={`${label} méně`} onPress={() => krok(-10)}>
        <Text style={{ fontFamily: pismo.nadpis, fontSize: 24, color: barvy.ink }}>−</Text>
      </Tlacitko>
      <View
        style={{ flex: 1, height: 52, justifyContent: 'center' }}
        onLayout={(e: LayoutChangeEvent) => { sirkaRef.current = e.nativeEvent.layout.width; setSirka(e.nativeEvent.layout.width); }}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: hodnota, text: `${hodnota} %` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => krok(e.nativeEvent.actionName === 'increment' ? 10 : -10)}
        {...pr.panHandlers}
      >
        <View pointerEvents="none" style={{ height: 18, borderRadius: 9, backgroundColor: barvy.grey, overflow: 'hidden' }}>
          <View style={{ width: `${hodnota}%`, height: 18, borderRadius: 9, backgroundColor: barva }} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(0, (sirka * hodnota) / 100 - 16), width: 32, height: 36, borderRadius: 12, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line, borderBottomWidth: 5, borderBottomColor: barvy.creamLip }} />
      </View>
      <Tlacitko varianta="bila" vyska={48} style={{ width: 56 }} label={`${label} víc`} onPress={() => krok(10)}>
        <Text style={{ fontFamily: pismo.nadpis, fontSize: 24, color: barvy.ink }}>+</Text>
      </Tlacitko>
    </View>
  );
}

/** Zprávy, rozhovory i poslední platný stav mají společné hodiny oddělení. */
export function casDomova(iso: string) {
  const cas = terminNavstevy(iso);
  return cas === casNedostupny ? null : cas;
}

export function HlavickaDomova({ nadpis }: { nadpis: string }) {
  const { chyba, spojeni, aktualni, nacita } = useDomov((d) => d);
  const odpojeno = spojeni === 'obnovuji';
  const cas = odpojeno && aktualni ? casDomova(aktualni) : null;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Nadpis velikost={25} style={{ flex: 1 }}>{nadpis}</Nadpis>
        <Pressable accessibilityRole="button" onPress={() => zamknout()} style={{ minHeight: 46, minWidth: 44, maxWidth: '40%', justifyContent: 'center' }}>
          <Telo velikost={16} tucne barva={barvy.lavText}>{cs.domov.odhlasit}</Telo>
        </Pressable>
      </View>
      {chyba || odpojeno ? (
        <View accessibilityLiveRegion="polite" style={{ backgroundColor: barvy.peachLight, padding: 14, gap: 10, borderRadius: 16 }}>
          <Telo velikost={16}>{chyba || 'Obnovuji spojení s centrem…'}</Telo>
          {aktualni && odpojeno ? (
            <Telo velikost={15}>{cas ? cs.domov.offlineData(cas) : cs.domov.offlineBezCasu}</Telo>
          ) : null}
          <Tlacitko text={cs.obecne.zkusitZnovu} varianta="bila" vyska={46} disabled={nacita} onPress={() => void obnovit()} />
        </View>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ kostra */

export function Kostra({ vyska = 120 }: { vyska?: number }) {
  const omezit = useReducedMotion();
  const o = useSharedValue(0.5);
  useEffect(() => {
    if (!omezit) o.set(withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0.5, { duration: 700 })), -1));
  }, [o, omezit]);
  const styl = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ height: vyska, borderRadius: 20, backgroundColor: barvy.grey }, styl]} accessibilityLabel="Načítám" />;
}

/* ------------------------------------------------------------------ naléhavé */

/** Klidná celoobrazovková karta při naléhavém upozornění: co dělat a tlačítka na 155 a Linku bezpečí. */
export function NalehaveKarta() {
  const p = useDomov((d) => d.odemceno ? d.nalehave : null);
  if (!p) return null;
  const zavrit = () => zavritNalehave(p);
  const volat = (cislo: string) => {
    if (stavDomova().nalehave !== p) return;
    void Linking.openURL('tel:' + cislo).catch(() => {
      if (stavDomova().nalehave === p) Alert.alert('Telefonní aplikaci nelze otevřít.', 'Zavolejte prosím přímo na číslo ' + cislo + '.');
    });
  };
  return (
    <Modal key={p.id} visible transparent animationType="fade" onRequestClose={zavrit} statusBarTranslucent>
      <ScrollView style={{ flex: 1, backgroundColor: barvy.cream }} contentContainerStyle={{ flexGrow: 1, padding: 24, paddingVertical: 48, justifyContent: 'center', gap: 18 }} accessibilityViewIsModal>
        <View style={{ alignItems: 'center' }}>
          <Maskot nalada="klid" velikost={110} />
        </View>
        <Nadpis velikost={28} center>{cs.domov.nalehaveNadpis}</Nadpis>
        <View style={{ backgroundColor: barvy.peachLight, borderRadius: 20, padding: 16, gap: 6 }}>
          <Telo tucne velikost={18}>{p.text}</Telo>
          <Telo velikost={15} barva={barvy.fg2}>{cs.domov.casZpravy(casDomova(p.cas))}</Telo>
          <Telo velikost={15} barva={barvy.fg2}>{cs.domov.nalehavePopis}</Telo>
        </View>
        <Tlacitko text={cs.domov.zachranka} varianta="pink" vyska={64} onPress={() => volat('155')} />
        <Tlacitko text={cs.domov.linka} varianta="sky" vyska={64} onPress={() => volat('116111')} />
        <Tlacitko text={cs.domov.rozumim} varianta="bila" onPress={zavrit} />
      </ScrollView>
    </Modal>
  );
}
