/** Hugo domů: schránka – prosby, upozornění, souhrn dne, strach před → po. */
import { useEffect } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Karta, Mono, Nadpis, Telo } from '../../../components/prvky';
import { Maskot } from '../../../components/Maskot';
import { PixelArt } from '../../../components/PixelArt';
import type { SpriteId } from '../../../components/sprites';
import { cs } from '../../../i18n/cs';
import { obnovit, precteno, useDomov } from '../../../net/domov';
import type { PolozkaDomov } from '../../../net/domovTypy';
import { barvy, pismo } from '../../../theme';
import { HlavickaDomova, Kostra } from './prvky';

const ikona: Record<PolozkaDomov['typ'], SpriteId> = { prosba: 'ruka', upozorneni: 'srdce', souhrn: 'kniha', strach: 'pest', zapujcka: 'medvidek' };
const cas = (iso: string) => {
  const d = new Date(iso);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getDate()}. ${d.getMonth() + 1}. ${hm}`;
};

function Prsty({ h, barva }: { h: number | null; barva: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3 }}>
      {[14, 20, 22, 20, 16].map((v, i) => (
        <View key={i} style={{ width: 7, height: v, borderRadius: 4, backgroundColor: h !== null && i < h ? barva : barvy.grey }} />
      ))}
    </View>
  );
}

function Polozka({ p, oznacuje }: { p: PolozkaDomov; oznacuje: boolean }) {
  const barva = p.nalehave ? barvy.pinkLight : p.typ === 'prosba' ? barvy.peachLight : p.typ === 'souhrn' ? barvy.skyLight : barvy.white;
  const mereni = p.strach ? [
    { kdy: 'Před', hodnota: p.strach.pred, barva: barvy.peach },
    { kdy: 'Po', hodnota: p.strach.po, barva: barvy.mint },
  ] : [];
  // Centrum posílá skóre také jako větu pro starší telefony. Další text zprávy zachováme.
  const veta = mereni.map(({ hodnota }, i) => hodnota === null ? '' : (i ? 'Teď ' : 'Před ') + hodnota + ' z 5.').filter(Boolean).join(' ');
  const text = p.text === veta ? '' : p.text;
  const popis = [p.nadpis, text, ...mereni.map((m) => m.kdy + ' ' + cs.domov.skoreStrachu(m.hodnota)),
    cas(p.cas), p.precteno ? '' : cs.domov.oznacit].filter(Boolean).join('. ');
  return (
    <Pressable disabled={p.precteno || oznacuje} onPress={() => void precteno(p.id)}
      accessibilityRole={p.precteno ? 'text' : 'button'} accessibilityLabel={popis}
      accessibilityState={{ disabled: !p.precteno && oznacuje }}>
      <Karta barva={barva} style={{ flexDirection: 'row', gap: 12, padding: 14, borderColor: p.nalehave ? barvy.pinkDark : barvy.line }}>
        <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: barvy.white, alignItems: 'center', justifyContent: 'center' }}>
          <PixelArt sprite={ikona[p.typ]} velikost={30} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {!p.precteno ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: barvy.pinkDark }} /> : null}
            <Text style={{ flex: 1, fontFamily: pismo.nadpis, fontSize: 16, color: barvy.ink }}>{p.nadpis}</Text>
          </View>
          <Mono>{cas(p.cas)}</Mono>
          {text ? <Telo velikost={15}>{text}</Telo> : null}
          {mereni.map((m) => (
            <View key={m.kdy} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
              <Telo velikost={15}>{m.kdy} {cs.domov.skoreStrachu(m.hodnota)}</Telo>
              <Prsty h={m.hodnota} barva={m.barva} />
            </View>
          ))}
        </View>
      </Karta>
    </Pressable>
  );
}

export function Schranka() {
  const schranka = useDomov((d) => d.schranka);
  const neprectene = schranka.filter((p) => !p.precteno).map((p) => p.id);
  const oznacuje = useDomov((d) => d.oznacuje);
  const nacita = useDomov((d) => d.nacita);
  const nacteno = useDomov((d) => d.aktualni !== null);
  const chyba = useDomov((d) => d.chyba);
  useEffect(() => { void obnovit(); }, []);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={nacita} onRefresh={() => void obnovit()} />}>
      <HlavickaDomova nadpis={cs.domov.tabUpozorneni} />
      <Telo velikost={15} barva={barvy.fg2}>{cs.domov.schrankaPristup}</Telo>
      {neprectene.length > 0 ? (
        <Pressable accessibilityRole="button" disabled={oznacuje} accessibilityState={{ busy: oznacuje, disabled: oznacuje }}
          onPress={() => void precteno(undefined, neprectene)} style={{ minHeight: 46, justifyContent: 'center' }}>
          <Text accessibilityLiveRegion="polite" style={{ fontFamily: pismo.teloTucne, fontSize: 16, color: barvy.lavText }}>
            {oznacuje ? cs.domov.oznacuji : cs.domov.precistVse}
          </Text>
        </Pressable>
      ) : null}
      {chyba && !schranka.length ? null : !nacteno && !schranka.length ? (
        <>
          <Kostra vyska={84} />
          <Kostra vyska={84} />
        </>
      ) : !schranka.length ? (
        <View style={{ alignItems: 'center', gap: 12, paddingTop: 40 }}>
          <Maskot nalada="spi" velikost={110} />
          <Nadpis velikost={22} center>{cs.domov.schrankaPrazdna}</Nadpis>
          <Telo center barva={barvy.fg2}>{cs.domov.schrankaPrazdnaPopis}</Telo>
        </View>
      ) : (
        schranka.map((p) => <Polozka key={p.id} p={p} oznacuje={oznacuje} />)
      )}
    </ScrollView>
  );
}
