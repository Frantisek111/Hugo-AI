/**
 * Rodič, Živě: co se právě děje u dítěte v nemocnici. Kroky, co dělá Hugo, strach na prstech před → po,
 * plán, prosby a časová osa. Přepis rozhovoru se záměrně neukazuje. Displej během sledování nezhasne.
 */
import { useEffect, useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import Animated, { FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { Karta, Mono, Nadpis, Telo, Tlacitko } from '../../components/prvky';
import { Maskot, type Nalada } from '../../components/Maskot';
import { Konfety } from '../../components/Konfety';
import { PixelArt } from '../../components/PixelArt';
import { postupy, type Vysetreni } from '../../content/procedures';
import { cs, instrumental } from '../../i18n/cs';
import { useStav, zmenit } from '../../store/store';
import { useZive, zapnoutDemo, type Udalost } from '../../net/zive';
import { barvy, pismo } from '../../theme';
import { hmat, zahrat } from '../../audio/zvuk';
import { Stepper } from './Stepper';

const cas = (ts?: number) => {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function Udrzovat() {
  useKeepAwake('rodic-zive');
  return null;
}

/* ------------------------------------------------------------------ strach na prstech */

function Prsty({ hodnota, barva }: { hodnota: number | null; barva: string }) {
  const vysky = [26, 38, 42, 38, 30];
  return (
    <View style={{ alignItems: 'center', gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 44 }} accessibilityLabel={hodnota == null ? 'neznámé' : `${hodnota} z 5`}>
        {vysky.map((v, i) => (
          <View key={i} style={{ width: 12, height: v, borderRadius: 6, backgroundColor: hodnota != null && i < hodnota ? barva : barvy.grey }} />
        ))}
      </View>
      <Text style={{ fontFamily: pismo.nadpis, fontSize: 26, color: hodnota == null ? barvy.greyText : barvy.ink }}>{hodnota ?? '–'}</Text>
    </View>
  );
}

function Sipka() {
  const omezit = useReducedMotion();
  const x = useSharedValue(0);
  useEffect(() => {
    if (!omezit) x.value = withRepeat(withSequence(withTiming(8, { duration: 700 }), withTiming(0, { duration: 700 })), -1);
  }, [x, omezit]);
  const styl = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Animated.View style={styl}>
      <PixelArt sprite="sipka" velikost={36} />
    </Animated.View>
  );
}

function Strach({ pred, po }: { pred: number | null; po: number | null }) {
  return (
    <Karta style={{ gap: 10 }}>
      <Mono>{cs.rodic.zive.strach}</Mono>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
        <View style={{ alignItems: 'center' }}>
          <Prsty hodnota={pred} barva={barvy.peach} />
          <Mono>{cs.rodic.zive.pred}</Mono>
        </View>
        <Sipka />
        <View style={{ alignItems: 'center' }}>
          <Prsty hodnota={po} barva={barvy.mint} />
          <Mono>{cs.rodic.zive.po}</Mono>
        </View>
      </View>
    </Karta>
  );
}

/* ------------------------------------------------------------------ časová osa */

function popisUdalosti(u: Udalost, v: Vysetreni | null, jmeno: string): string | null {
  const nazevKroku = (k: unknown) => (v && postupy[v].kroky.find((x) => x.id === k)?.nazev) || String(k);
  switch (u.typ) {
    case 'krok':
      return `Krok: ${nazevKroku(u.krok)}`;
    case 'strach':
      return `Strach ${u.kdy === 'po' ? 'po' : 'před'}: ${u.hodnota} z 5`;
    case 'pruvodce':
      return `Hugo s ${instrumental(jmeno)} ${u.jak === 'zkouska' ? 'vyzkoušel nanečisto' : 'probral'}: ${nazevKroku(u.krok)}`;
    case 'plan':
      return `Plán: ${u.text}`;
    case 'prosba':
      return `Prosba: ${u.text}${u.vyrizeno ? ' (vyřízeno)' : ''}`;
    case 'hotovo':
      return 'Hotovo!';
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ oslava pro rodiče */

function OslavaRodice({ jmeno, text, onZavrit }: { jmeno: string; text: string; onZavrit: () => void }) {
  const [k] = useState(1);
  useEffect(() => {
    zahrat('fanfara');
    void hmat.uspech();
  }, []);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onZavrit} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: barvy.plum, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 18 }}>
        <Maskot nalada="radost" velikost={140} />
        <Nadpis velikost={34} barva={barvy.cream} center>
          {cs.rodic.zive.hotovoNadpis(jmeno)}
        </Nadpis>
        {text ? (
          <Telo velikost={17} barva={barvy.lavLight} center>
            {text}
          </Telo>
        ) : null}
        <View style={{ backgroundColor: 'rgba(251,244,230,0.08)', borderRadius: 18, padding: 16 }}>
          <Telo velikost={16} barva={barvy.cream} center>
            {cs.rodic.zive.pochvalte(jmeno)}
          </Telo>
        </View>
        <Tlacitko text={cs.obecne.zavrit} varianta="pink" onPress={onZavrit} style={{ alignSelf: 'stretch' }} />
        <Konfety klic={k} pocet={60} />
      </View>
    </Modal>
  );
}

/* ------------------------------------------------------------------ obrazovka */

export function RodicZive({ kPripojeni }: { kPripojeni: () => void }) {
  const navsteva = useStav((s) => s.navsteva);
  const demo = useStav((s) => s.demo);
  const oslaveno = useStav((s) => s.oslavenoHotovo);
  const zive = useZive((z) => z);

  if (!navsteva) {
    return (
      <ScrollView contentContainerStyle={{ padding: 24, gap: 18, alignItems: 'center', paddingTop: 40 }}>
        <Maskot nalada="spi" velikost={120} />
        <Nadpis velikost={24} center>
          {cs.rodic.zive.nepripojeno}
        </Nadpis>
        <Telo center barva={barvy.fg2}>
          {cs.rodic.zive.nepripojenoPopis}
        </Telo>
        <Tlacitko text={cs.rodic.zive.kPripojeni} onPress={kPripojeni} style={{ alignSelf: 'stretch' }} />
        <Tlacitko text={cs.rodic.zive.demo} varianta="bila" onPress={zapnoutDemo} style={{ alignSelf: 'stretch' }} />
      </ScrollView>
    );
  }

  const v = (['odber', 'ekg', 'uzv'] as const).find((x) => x === navsteva.vysetreni) ?? null;
  const jmeno = navsteva.jmeno || 'Dítě';
  const nalada: Nalada = !zive.max.online ? 'spi' : zive.stav === 'hotovo' ? 'hrdy' : zive.max.cinnost === 'dycha' ? 'dych' : zive.max.cinnost === 'povida' ? 'mluvi' : 'klid';
  const stavText = !zive.max.online
    ? cs.stav.offline
    : zive.stav === 'hotovo'
      ? cs.rodic.zive.hotovoNadpis(jmeno)
      : zive.max.cinnost === 'dycha'
        ? cs.stav.dycha(jmeno)
        : zive.max.cinnost === 'povida'
          ? cs.stav.povida(jmeno)
          : zive.krok
            ? cs.stav.ceka
            : cs.rodic.zive.cekame;
  const ukazatOslavu = zive.hotovo != null && (zive.hotovo.ts ?? 1) !== oslaveno;

  return (
    <>
      <Udrzovat />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 30 }}>
        {/* hlavička návštěvy */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Nadpis velikost={28}>{jmeno}</Nadpis>
            <Mono>{[v ? postupy[v].nazev : String(navsteva.vysetreni), navsteva.vek ? `${navsteva.vek} let` : null, navsteva.cas, demo ? 'ukázka' : null].filter(Boolean).join(', ')}</Mono>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: barvy.white, borderRadius: 16, paddingHorizontal: 10, height: 32, borderWidth: 2, borderColor: barvy.line }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: zive.max.online ? barvy.mint : barvy.greyLip }} />
            <Text style={{ fontFamily: pismo.teloTucne, fontSize: 13, color: barvy.ink }}>{zive.max.online ? cs.rodic.zive.maxOnline : cs.rodic.zive.maxOffline}</Text>
          </View>
        </View>
        {zive.spojeni === 'obnovuji' || zive.spojeni === 'pripojuji' ? <Mono barva={barvy.peachLip}>{cs.rodic.zive.spojeni}</Mono> : null}

        {/* kroky */}
        {v ? (
          <Karta style={{ paddingHorizontal: 8 }}>
            <Stepper vysetreni={v} hotovo={[]} zNemocnice={zive.pripraveno} ted={zive.krok} />
          </Karta>
        ) : null}

        {/* co dělá Hugo */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: nalada === 'dych' ? barvy.mintLight : barvy.lavPale, borderRadius: 20, padding: 12 }}>
          <Maskot nalada={nalada} velikost={64} />
          <Telo tucne velikost={18} style={{ flex: 1 }}>
            {stavText}
          </Telo>
        </View>

        <Strach pred={zive.strachPred} po={zive.strachPo} />

        {zive.plan ? (
          <Karta barva={barvy.lavPale} style={{ borderColor: barvy.lavLight, gap: 6 }}>
            <Mono>{cs.rodic.zive.plan}</Mono>
            <Telo tucne velikost={17}>
              {zive.plan.charAt(0).toUpperCase() + zive.plan.slice(1)}
            </Telo>
          </Karta>
        ) : null}

        {zive.prosby.length ? (
          <Karta style={{ gap: 8 }}>
            <Mono>{cs.rodic.zive.prosby}</Mono>
            {zive.prosby.map((p, i) => (
              <Animated.View key={`${p.text}-${i}`} entering={FadeIn} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: p.vyrizeno ? barvy.mintLight : barvy.peachLight, borderRadius: 14, padding: 10 }}>
                <PixelArt sprite={p.vyrizeno ? 'check' : 'ruka'} velikost={24} barvy={p.vyrizeno ? { w: barvy.mintLip } : undefined} />
                <Telo velikost={15} style={{ flex: 1 }}>
                  {`${jmeno} ${p.text}`}
                  <Text style={{ color: barvy.fg2 }}>{` – ${p.vyrizeno ? cs.rodic.zive.prosbaVyrizeno : cs.rodic.zive.prosbaVi}`}</Text>
                </Telo>
              </Animated.View>
            ))}
          </Karta>
        ) : null}

        <Nadpis velikost={19}>{cs.rodic.zive.udalosti}</Nadpis>
        <Karta style={{ gap: 0, paddingVertical: 6 }}>
          {[...zive.udalosti]
            .reverse()
            .map((u, i) => ({ u, t: popisUdalosti(u, v, jmeno), i }))
            .filter((x) => x.t)
            .slice(0, 30)
            .map(({ u, t, i }) => (
              <View key={i} style={{ flexDirection: 'row', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: barvy.line }}>
                <Mono velikost={13} style={{ width: 44 }}>
                  {cas(u.ts)}
                </Mono>
                <Telo velikost={15} style={{ flex: 1 }}>
                  {t}
                </Telo>
              </View>
            ))}
          {zive.udalosti.length === 0 ? (
            <Telo velikost={15} barva={barvy.fg2} style={{ paddingVertical: 10 }}>
              {cs.rodic.zive.cekame}
            </Telo>
          ) : null}
        </Karta>
      </ScrollView>
      {ukazatOslavu ? (
        <OslavaRodice jmeno={jmeno} text={zive.hotovo?.text ?? ''} onZavrit={() => zmenit(() => ({ oslavenoHotovo: zive.hotovo?.ts ?? 1 }))} />
      ) : null}
    </>
  );
}
