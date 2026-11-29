/** Hugo domů: velká karta stavu medvídka, Najít medvídka, nastavení (hlasitost, světlo, hlas, jazyk). */
import { useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Karta, Mono, Nadpis, Telo, Tlacitko } from '../../../components/prvky';
import { Maskot } from '../../../components/Maskot';
import { cs } from '../../../i18n/cs';
import { ApiChyba } from '../../../net/api';
import { najit, obnovit, ulozitNastaveni, useDomov } from '../../../net/domov';
import type { NastaveniDomov, ZmenaNastaveni } from '../../../net/domovTypy';
import { barvy, pismo } from '../../../theme';
import { hmat } from '../../../audio/zvuk';
import { Kostra, Posuvnik } from './prvky';

const den = (iso: string) => { const d = new Date(iso); return `${d.getDate()}. ${d.getMonth() + 1}.`; };
const kdy = (iso: string) => {
  const d = new Date(iso);
  const dnes = new Date();
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === dnes.toDateString() ? `dnes v ${hm}` : `${den(iso)} v ${hm}`;
};

function Volby<T extends string>({ moznosti, hodnota, onVyber }: { moznosti: { id: T; text: string }[]; hodnota: T; onVyber: (v: T) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {moznosti.map((m) => (
        <Tlacitko key={m.id} varianta={m.id === hodnota ? 'lav' : 'bila'} vybrane={m.id === hodnota} vyska={48} velikostTextu={15} text={m.text} onPress={() => onVyber(m.id)} />
      ))}
    </View>
  );
}

function Nastaveni({ n, onZpet }: { n: NastaveniDomov; onZpet: () => void }) {
  const [hodnoty, setHodnoty] = useState<ZmenaNastaveni>({ hlasitost: n.hlasitost, jas: n.jas, hlas: n.hlas, jazyk: n.jazyk });
  const [stav, setStav] = useState<{ klic: keyof ZmenaNastaveni; text: string; ok: boolean } | null>(null);
  const casovac = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ulozit = (klic: keyof ZmenaNastaveni, hodnota: number | string) => {
    if (casovac.current) clearTimeout(casovac.current);
    setStav({ klic, text: cs.domov.ukladam, ok: false });
    casovac.current = setTimeout(async () => {
      try {
        const r = await ulozitNastaveni({ [klic]: hodnota });
        setStav({ klic, text: r.online ? cs.domov.ulozeno : cs.domov.offlineUlozi, ok: r.online });
        if (r.online) void hmat.uspech();
      } catch (e) {
        setStav({ klic, text: e instanceof ApiChyba ? e.message : 'Nepodařilo se uložit.', ok: false });
      }
    }, 250);
  };
  const pozn = (k: keyof ZmenaNastaveni) =>
    stav?.klic === k ? <Mono barva={stav.ok ? barvy.mintLip : barvy.fg2} style={{ marginTop: 6 }}>{stav.text}</Mono> : null;

  const hlasy = [{ id: '', text: cs.domov.hlasVychozi }, ...n.hlasy.map((h) => ({ id: h.id, text: h.nazev }))];
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Pressable onPress={onZpet} hitSlop={10} accessibilityRole="button">
        <Text style={{ fontFamily: pismo.teloTucne, fontSize: 15, color: barvy.lavLip }}>‹ {cs.domov.tab}</Text>
      </Pressable>
      <Nadpis velikost={26}>{cs.domov.nastaveni}</Nadpis>
      <Karta style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Telo tucne>{cs.domov.hlasitost}</Telo>
          <Mono velikost={14}>{`${hodnoty.hlasitost} %`}</Mono>
        </View>
        <Posuvnik label={cs.domov.hlasitost} hodnota={hodnoty.hlasitost}
          onZmena={(v) => setHodnoty((h) => ({ ...h, hlasitost: v }))} onKonec={(v) => ulozit('hlasitost', v)} />
        {pozn('hlasitost')}
      </Karta>
      <Karta style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Telo tucne>{cs.domov.jas}</Telo>
          <Mono velikost={14}>{`${hodnoty.jas} %`}</Mono>
        </View>
        <Posuvnik label={cs.domov.jas} hodnota={hodnoty.jas} barva={barvy.pink}
          onZmena={(v) => setHodnoty((h) => ({ ...h, jas: v }))} onKonec={(v) => ulozit('jas', v)} />
        {pozn('jas')}
      </Karta>
      {hlasy.length > 1 ? (
        <Karta style={{ gap: 10 }}>
          <Telo tucne>{cs.domov.hlas}</Telo>
          <Volby moznosti={hlasy} hodnota={hodnoty.hlas} onVyber={(v) => { setHodnoty((h) => ({ ...h, hlas: v })); ulozit('hlas', v); }} />
          {pozn('hlas')}
        </Karta>
      ) : null}
      <Karta style={{ gap: 10 }}>
        <Telo tucne>{cs.domov.jazyk}</Telo>
        <Volby
          moznosti={(['cs', 'sk', 'en', 'uk'] as const).map((j) => ({ id: j, text: cs.domov.jazyky[j] }))}
          hodnota={hodnoty.jazyk}
          onVyber={(v) => { setHodnoty((h) => ({ ...h, jazyk: v })); ulozit('jazyk', v); }}
        />
        {pozn('jazyk')}
      </Karta>
    </ScrollView>
  );
}

export function MujHugo() {
  const m = useDomov((d) => d.medvidek);
  const n = useDomov((d) => d.nastaveni);
  const nacita = useDomov((d) => d.nacita);
  const spojeni = useDomov((d) => d.spojeni);
  const aktualni = useDomov((d) => d.aktualni);
  const [nastaveni, setNastaveni] = useState(false);
  const [hlaska, setHlaska] = useState<string | null>(null);
  const [hleda, setHleda] = useState(false);
  const bylDoma = useRef(false);
  const [skoncila, setSkoncila] = useState(false);

  useEffect(() => {
    if (m) bylDoma.current = true;
    else if (m === null && bylDoma.current) setSkoncila(true);
  }, [m]);

  if (nastaveni && m && n) return <Nastaveni n={n} onZpet={() => setNastaveni(false)} />;

  const offline = spojeni !== 'ano' && aktualni;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={nacita} onRefresh={() => void obnovit()} />}>
      {offline && spojeni === 'obnovuji' ? <Mono barva={barvy.peachLip}>{cs.domov.offlineData(kdy(aktualni))}</Mono> : null}

      {m === undefined ? (
        <>
          <Kostra vyska={230} />
          <Kostra vyska={64} />
        </>
      ) : m === null ? (
        <View style={{ alignItems: 'center', gap: 14, paddingTop: 30 }}>
          <Maskot nalada={skoncila ? 'hrdy' : 'spi'} velikost={120} />
          <Nadpis velikost={24} center>{skoncila ? cs.domov.skoncila : cs.domov.zadnaZapujcka}</Nadpis>
          {!skoncila ? <Telo center barva={barvy.fg2}>{cs.domov.zadnaZapujckaPopis}</Telo> : null}
        </View>
      ) : (
        <>
          <Karta barva={m.online ? barvy.lavPale : barvy.white} style={{ borderColor: m.online ? barvy.lavLight : barvy.line, alignItems: 'center', gap: 10, paddingVertical: 24 }}>
            <Maskot nalada={!m.online ? 'spi' : m.mluvi ? 'mluvi' : 'klid'} velikost={120} />
            <Nadpis velikost={28} center>{m.nazev}</Nadpis>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: m.online ? barvy.mint : barvy.greyLip }} />
              <Telo tucne velikost={16}>{m.online ? (m.mluvi ? cs.domov.mluvi : cs.domov.online) : cs.domov.offline}</Telo>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
              <Stitek text={cs.domov.doma(den(m.zapujcka.do))} />
              <Stitek text={m.posledni_rozhovor ? cs.domov.posledni(kdy(m.posledni_rozhovor)) : cs.domov.nikdy} />
              {m.baterie !== null ? <Stitek text={cs.domov.baterie(m.baterie)} /> : null}
            </View>
          </Karta>
          <Tlacitko
            text={hleda ? '…' : cs.domov.najit}
            varianta="pink"
            vyska={60}
            disabled={hleda}
            onPress={async () => {
              setHleda(true);
              try {
                const r = await najit();
                setHlaska(r.ok ? cs.domov.najitOk : cs.domov.najitOffline);
              } catch (e) {
                setHlaska(e instanceof ApiChyba ? e.message : cs.domov.najitOffline);
              } finally {
                setHleda(false);
              }
            }}
          />
          {hlaska ? <Telo center velikost={15} barva={barvy.fg2}>{hlaska}</Telo> : null}
          <Tlacitko text={cs.domov.nastaveni} varianta="bila" vyska={56} disabled={!n} onPress={() => setNastaveni(true)} />
        </>
      )}
    </ScrollView>
  );
}

function Stitek({ text }: { text: string }) {
  return (
    <View style={{ backgroundColor: barvy.white, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 2, borderColor: barvy.line }}>
      <Text style={{ fontFamily: pismo.teloTucne, fontSize: 13, color: barvy.ink }}>{text}</Text>
    </View>
  );
}
