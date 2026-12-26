/** Rodič, Příprava: kroky dospělými slovy, „Jak pomoct“, před návštěvou. Nahoře, jak je dítě připravené. */
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { Karta, Mono, Nadpis, Telo, Tlacitko } from '../../components/prvky';
import { PixelArt } from '../../components/PixelArt';
import { lekarskyPokyn, obecneTipy, postupy, poradiVysetreni, predNavstevou, textPlanu, type Vysetreni } from '../../content/procedures';
import { cs } from '../../i18n/cs';
import { jeVysetreni, nazevNavstevy } from '../../store/obnova';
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

export function RodicPriprava({ kDitete }: { kDitete: (v: Vysetreni) => void }) {
  const pozvanka = useStav((s) => s.navsteva?.vysetreni);
  const vlastniVolba = useStav((s) => s.vysetreni);
  const [v, setV] = useState<Vysetreni | null>(() =>
    pozvanka === undefined ? vlastniVolba : jeVysetreni(pozvanka) ? pozvanka : null);

  if (v) return <Podrobnosti key={v} v={v} setV={setV} kDitete={kDitete} pozvanka={pozvanka} />;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 30 }}>
      <Nadpis velikost={26}>Příprava doma</Nadpis>
      {pozvanka !== undefined ? (
        <Karta barva={barvy.lavPale} style={{ gap: 6 }}>
          <Telo tucne>{nazevNavstevy(pozvanka)}</Telo>
          <Telo velikost={16}>K této návštěvě není přiřazená žádná z lekcí. Můžete si je projít sami. Výběr se do nemocnice neposílá.</Telo>
        </Karta>
      ) : <Telo>Co chcete s dítětem projít?</Telo>}
      {poradiVysetreni.map((x) => (
        <Tlacitko key={x} varianta="bila" vyska={76} label={postupy[x].nazev} onPress={() => setV(x)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, width: '100%' }}>
            <View style={{ padding: 8, borderRadius: 12, backgroundColor: barvaVysetreni[x].svetla }}>
              <PixelArt sprite={postupy[x].ikona} velikost={36} />
            </View>
            <Nadpis velikost={20} style={{ flex: 1 }}>{postupy[x].nazev}</Nadpis>
          </View>
        </Tlacitko>
      ))}
    </ScrollView>
  );
}

function Podrobnosti({ v, setV, kDitete, pozvanka }: {
  v: Vysetreni;
  setV: (v: Vysetreni) => void;
  kDitete: (v: Vysetreni) => void;
  pozvanka?: string;
}) {
  const hotovo = useStav((s) => s.hotovo[v]);
  const zNem = useStav((s) => s.zNemocnice[v]);
  const plan = useStav((s) => s.plan);
  const rozdelano = useStav((s) => s.rozdelano[v]);
  const rozdelanyPlan = useStav((s) => !!s.rozdelanyPlan);
  const odskrtnuto = useStav((s) => s.odskrtnuto);
  const omezitPohyb = useReducedMotion();
  const [otevreny, setOtevreny] = useState<string | null>(null);
  const p = postupy[v];
  const b = barvaVysetreni[v];
  const dalsi = p.kroky.find((k) => !hotovo.includes(k.id));
  const akce = dalsi ? (hotovo.length || rozdelano ? 'Pokračovat s dítětem' : 'Začít s dítětem')
    : rozdelanyPlan ? 'Dokončit plán s dítětem' : plan ? 'Ukázat cestu dítěti' : 'Vytvořit s dítětem plán';

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 30 }}>
      <Nadpis velikost={26}>Příprava doma</Nadpis>
      <View style={{ flexDirection: 'row', backgroundColor: barvy.track, borderRadius: 16, padding: 4, gap: 4 }} accessibilityRole="tablist">
        {poradiVysetreni.map((x) => (
          <Pressable
            key={x}
            accessibilityRole="tab"
            accessibilityState={{ selected: v === x }}
            onPress={() => {
              void hmat.lehce();
              setV(x);
            }}
            style={{ flex: 1, minHeight: 46, borderRadius: 12, backgroundColor: v === x ? barvy.white : 'transparent', alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontFamily: pismo.teloTucne, fontSize: 15, textAlign: 'center', color: v === x ? barvy.lavText : barvy.fg2 }}>{postupy[x].nazev}</Text>
          </Pressable>
        ))}
      </View>

      {pozvanka !== undefined && pozvanka !== v ? (
        <Telo velikost={15} barva={barvy.fg2}>Tuto lekci jste vybrali sami. K připojené návštěvě nepatří.</Telo>
      ) : null}
      {/* jak je dítě připravené */}
      <Karta style={{ gap: 12 }}>
        <Telo tucne>{dalsi ? 'Další krok – ' + dalsi.nazev : 'Všechny kroky jsou hotové'}</Telo>
        <Stepper vysetreni={v} hotovo={hotovo} />
        <Telo velikost={15} barva={barvy.fg2}>{cs.mapa.pokrok(hotovo.length, p.kroky.length)}</Telo>
        {zNem.length ? (
          <Telo velikost={15} barva={barvy.fg2}>
            {'U Huga zaznamenáno – ' + p.kroky.filter((k) => zNem.includes(k.id)).map((k) => k.nazev).join(', ')}
          </Telo>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <PixelArt sprite="hvezda" velikost={26} />
          <Telo tucne={!!plan} velikost={15} barva={plan ? barvy.ink : barvy.fg2} style={{ flex: 1 }}>
            {plan ? textPlanu(plan) : rozdelanyPlan ? 'Plán ještě není dokončený.' : cs.rodic.planChybi}
          </Telo>
        </View>
        <Tlacitko text={akce} onPress={() => kDitete(v)} />
      </Karta>

      <Telo velikost={16} barva={barvy.fg2}>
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
                  <Mono>{cs.rodic.krok(i + 1, p.kroky.length)}</Mono>
                  <Nadpis velikost={19}>{k.nazev}</Nadpis>
                </View>
                {hotovo.includes(k.id) ? <PixelArt sprite="check" velikost={22} barvy={{ w: barvy.mintLip }} /> : null}
              </View>
              <Telo velikost={15}>{k.rodic.co}</Telo>
              {otevreno ? (
                <Animated.View entering={omezitPohyb ? undefined : FadeIn.duration(180)} style={{ gap: 8, backgroundColor: barvy.mintLight, borderRadius: 14, padding: 12 }}>
                  <Text style={{ fontFamily: pismo.teloTucne, fontSize: 16, color: barvy.potvrzeni }}>{cs.rodic.jakPomoct}</Text>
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
                <Text style={{ fontFamily: pismo.teloTucne, fontSize: 15, color: barvy.lavText }}>{cs.rodic.jakPomoct}</Text>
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
