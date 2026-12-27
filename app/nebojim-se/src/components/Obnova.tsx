import { Component, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cs } from '../i18n/cs';
import { barvy, rozmer } from '../theme';

type Akce = { text: string; onPress: () => void };

function Volba({ text, onPress, vedlejsi }: Akce & { vedlejsi?: boolean }) {
  const [fokus, setFokus] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      onPress={onPress}
      onFocus={() => setFokus(true)}
      onBlur={() => setFokus(false)}
      style={({ pressed }) => [
        styl.volba,
        { backgroundColor: vedlejsi ? (pressed ? barvy.peachLight : barvy.cream) : (pressed ? barvy.lavText : barvy.lavLip) },
        fokus && styl.fokus,
      ]}
    >
      <Text style={[styl.text, { color: vedlejsi ? barvy.chyba : barvy.white }]}>{text}</Text>
    </Pressable>
  );
}

/** I při chybě písma nebo animace musí jít přečíst celou zprávu a pokračovat. */
export function Obnova({ nadpis, popis, akce, smazat }: {
  nadpis: string;
  popis?: string;
  akce?: Akce;
  smazat?: () => void;
}) {
  const c = cs.rodic.pripojeni;
  return (
    <SafeAreaView style={styl.plocha}>
      <ScrollView contentContainerStyle={styl.obsah}>
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styl.nadpis}>{nadpis}</Text>
        {popis ? <Text style={styl.popis}>{popis}</Text> : null}
        {akce ? <Volba {...akce} /> : null}
        {smazat ? (
          <Volba
            text={c.smazat}
            vedlejsi
            onPress={() => Alert.alert(c.smazat, c.smazatPotvrdit, [
              { text: cs.obecne.zpet, style: 'cancel' },
              { text: c.smazat, style: 'destructive', onPress: smazat },
            ])}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

export class Hranice extends Component<{ children: ReactNode; priChybe: () => void }> {
  state = { chyba: false };

  static getDerivedStateFromError() {
    return { chyba: true };
  }

  componentDidCatch() {
    this.props.priChybe();
  }

  render() {
    if (!this.state.chyba) return this.props.children;
    return (
      <Obnova
        nadpis={cs.obecne.chybaObrazovky}
        popis={cs.obecne.navrat}
        akce={{ text: cs.obecne.zpetKHugovi, onPress: () => this.setState({ chyba: false }) }}
      />
    );
  }
}

const styl = StyleSheet.create({
  plocha: { flex: 1, backgroundColor: barvy.cream },
  obsah: { flexGrow: 1, justifyContent: 'center', padding: rozmer.okraj, gap: 12, maxWidth: 480, width: '100%', alignSelf: 'center' },
  nadpis: { fontSize: 24, fontWeight: '600', color: barvy.ink },
  popis: { fontSize: 18, color: barvy.fg2, marginBottom: 12 },
  volba: {
    minHeight: rozmer.dotyk, padding: 12, justifyContent: 'center',
    borderRadius: rozmer.radiusTlacitko, borderWidth: 2, borderColor: 'transparent',
  },
  fokus: { borderColor: barvy.plumLip },
  text: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
});
