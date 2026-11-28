/** Rodič, Příprava: kroky dospělými slovy, „Jak pomoct“, před návštěvou. Nahoře, jak je dítě připravené. */
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { Karta, Mono, Nadpis, Telo } from '../../components/prvky';
import { PixelArt } from '../../components/PixelArt';
import { lekarskyPokyn, obecneTipy, postupy, poradiVysetreni, predNavstevou, textPlanu, type Vysetreni } from '../../content/procedures';
import { cs } from '../../i18n/cs';
import { useStav, zmenit } from '../../store/store';
import { barvaVysetreni, barvy, pismo } from '../../theme';
import { hmat } from '../../audio/zvuk';
import { Stepper } from './Stepper';

function Zaskrtavatko({ zap }: { zap: boolean }) {
  return (
    <View style={{ width: 28, height: 28, borderRadius: 9, backgroundColor: zap ? barvy.mint : barvy.white, borderWidth: 2, borderColor: zap ? barvy.mintLip : barvy.greyLip, alignItems: 'center', justifyContent: 'center' }}>
      {zap ? (
        <Svg width={16} height={16} viewBox="0 0 10 10">
          <Path d="M2 5.2 L4.2 7.4 L8.2 2.8" stroke={barvy.white} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      ) : null}
    </View>
  );
}

export function RodicPriprava() {
  const vybrane = useStav((s) => s.vysetreni) ?? 'odber';
  const [v, setV] = useState<Vysetreni>(vybrane);
  const hotovo = useStav((s) => s.hotovo[v]);
  const zNem = useStav((s) => s.zNemocnice[v]);
  const plan = useStav((s) => s.plan);
  const odskrtnuto = useStav((s) => s.odskrtnuto);
  const [otevreny, setOtevreny] = useState<string | null>(null);
  const p = postupy[v];
  const b = barvaVysetreni[v];

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 30 }}>
      {/* přepínač vyšetření */}
      <View style={{ flexDirection: 'row', backgroundColor: 'rgba(43,31,59,0.06)', borderRadius: 16, padding: 4, gap: 4 }} accessibilityRole="tablist">
        {poradiVysetreni.map((x) => (
          <Pressable
            key={x}
            accessibilityRole="tab"
            accessibilityState={{ selected: v === x }}
            onPress={() => {
              void hmat.lehce();
              setV(x);
            }}
            style={{ flex: 1, height: 44, borderRadius: 12, backgroundColor: v === x ? barvy.white : 'transparent', alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontFamily: pismo.teloTucne, fontSize: 15, color: v === x ? barvy.ink : barvy.fg2 }}>{postupy[x].nazev}</Text>
          </Pressable>
        ))}
      </View>

      {/* jak je dítě připravené */}
      <Karta style={{ gap: 12 }}>
        <Mono>{cs.rodic.pokrok}</Mono>
        <Stepper vysetreni={v} hotovo={hotovo} zNemocnice={zNem} />
        {hotovo.length === 0 ? <Telo velikost={15} barva={barvy.fg2}>{cs.rodic.pokrokNic}</Telo> : null}
        <View style={{ height: 2, backgroundColor: barvy.line }} />
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <PixelArt sprite="hvezda" velikost={26} />
          <Telo tucne={!!plan} velikost={15} barva={plan ? barvy.ink : barvy.fg2} style={{ flex: 1 }}>
            {plan ? `${cs.plan.nadpis}: ${textPlanu(plan)}` : cs.rodic.planChybi}
          </Telo>
        </View>
      </Karta>

      <Telo velikost={15} barva={barvy.fg2}>
        {p.popisRodic}
      </Telo>

      {/* kroky */}
      {p.kroky.map((k, i) => {
        const otevreno = otevreny === k.id;
        return (
          <Pressable key={k.id} accessibilityRole="button" accessibilityState={{ expanded: otevreno }} onPress={() => setOtevreny(otevreno ? null : k.id)}>
            <Karta style={{ gap: 10, borderColor: otevreno ? b.hlavni : barvy.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: b.svetla, alignItems: 'center', justifyContent: 'center' }}>
                  <PixelArt sprite={k.ikona} velikost={32} />
                </View>
                <View style={{ flex: 1 }}>
                  <Mono>{`${i + 1}. ${cs.rodic.jakDlouho.toLowerCase()}: ${k.rodic.jakDlouho}`}</Mono>
                  <Nadpis velikost={19}>{k.nazev}</Nadpis>
                </View>
                {hotovo.includes(k.id) ? <PixelArt sprite="check" velikost={22} barvy={{ w: barvy.mintLip }} /> : null}
              </View>
              <Telo velikost={15}>{k.rodic.co}</Telo>
              {otevreno ? (
                <Animated.View entering={FadeIn.duration(180)} style={{ gap: 8, backgroundColor: barvy.mintLight, borderRadius: 14, padding: 12 }}>
                  <Text style={{ fontFamily: pismo.nadpis, fontSize: 15, color: barvy.mintLip }}>{cs.rodic.jakPomoct}</Text>
                  {k.rodic.tipy.map((t) => (
                    <View key={t} style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ width: 6, height: 6, backgroundColor: barvy.mintLip, marginTop: 8 }} />
                      <Telo velikost={15} style={{ flex: 1 }}>
                        {t}
                      </Telo>
                    </View>
                  ))}
                </Animated.View>
              ) : (
                <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.lavLip }}>{cs.rodic.jakPomoct}</Text>
              )}
            </Karta>
          </Pressable>
        );
      })}

      {/* lékařské věci: nic nevymýšlíme */}
      <View style={{ borderRadius: 16, borderWidth: 2, borderColor: barvy.line, backgroundColor: barvy.skyLight, padding: 14 }}>
        <Telo velikost={15}>{lekarskyPokyn}</Telo>
      </View>

      {/* před návštěvou */}
      <Nadpis velikost={21}>{cs.rodic.predNavstevou}</Nadpis>
      <Karta style={{ gap: 4, paddingVertical: 8 }}>
        {predNavstevou.map((t, i) => {
          const zap = odskrtnuto.includes(i);
          return (
            <Pressable
              key={t}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: zap }}
              onPress={() => {
                void hmat.lehce();
                zmenit((s) => ({ odskrtnuto: zap ? s.odskrtnuto.filter((x) => x !== i) : [...s.odskrtnuto, i] }));
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}
            >
              <Zaskrtavatko zap={zap} />
              <Telo velikost={15} barva={zap ? barvy.fg2 : barvy.ink} style={{ flex: 1, textDecorationLine: zap ? 'line-through' : 'none' }}>
                {t}
              </Telo>
            </Pressable>
          );
        })}
      </Karta>

      <Nadpis velikost={21}>{cs.rodic.tipy}</Nadpis>
      <Karta style={{ gap: 10 }}>
        {obecneTipy.map((t) => (
          <View key={t} style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ width: 6, height: 6, backgroundColor: barvy.lav, marginTop: 8 }} />
            <Telo velikost={15} style={{ flex: 1 }}>
              {t}
            </Telo>
          </View>
        ))}
      </Karta>
    </ScrollView>
  );
}
