/** Krátké zvuky a Hugův hlas. Vše přibalené v aplikaci (funguje offline), ztlumení v úložišti. */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import * as Haptics from 'expo-haptics';
import { Linking } from 'react-native';
import { ziskat } from '../store/store';
import { hlas } from './hlas';

const zdroje = {
  pop: require('../../assets/sounds/pop.wav'),
  ding: require('../../assets/sounds/ding.wav'),
  hmm: require('../../assets/sounds/hmm.wav'),
  fanfara: require('../../assets/sounds/fanfara.wav'),
  bublina: require('../../assets/sounds/bublina.wav'),
  nadech: require('../../assets/sounds/nadech.wav'),
  vydech: require('../../assets/sounds/vydech.wav'),
  cvak: require('../../assets/sounds/cvak.wav'),
};
export type Zvuk = keyof typeof zdroje;

const prehravace = new Map<Zvuk, AudioPlayer>();
let hlasovy: AudioPlayer | null = null;
let promluva = 0;

export async function pripravitZvuk() {
  try {
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' });
  } catch {
    // výchozí režim stačí
  }
}

export function zahrat(z: Zvuk) {
  if (ziskat().ztlumeno) return;
  try {
    let p = prehravace.get(z);
    if (!p) {
      p = createAudioPlayer(zdroje[z]);
      p.volume = 0.7;
      prehravace.set(z, p);
    }
    p.seekTo(0);
    p.play();
  } catch {
    // zvuk není podstatný
  }
}

export const hmat = {
  lehce: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  stredne: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  uspech: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  pozor: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}),
};

/** Hugo řekne větu: nahraný hlas, když je přibalený, jinak hlas telefonu v češtině. */
export function rict(id: string, text: string) {
  umlcet();
  if (ziskat().ztlumeno) return;
  const soubor = hlas[id];
  if (soubor) {
    try {
      if (!hlasovy) hlasovy = createAudioPlayer(soubor);
      else hlasovy.replace(soubor);
      hlasovy.seekTo(0);
      hlasovy.play();
      return;
    } catch {
      // spadne na syntézu
    }
  }
  const poradove = promluva;
  void ceskyHlas().then((voice) => {
    if (poradove !== promluva || ziskat().ztlumeno) return;
    // vždy čeština: konkrétní český hlas, když ho telefon má; jinak aspoň jazyk cs-CZ
    Speech.speak(text, { language: 'cs-CZ', voice: voice ?? undefined, rate: 0.95, pitch: 1.1 });
  }).catch(() => {});
}

/* ------------------------------------------------------------------ český hlas telefonu */

let vybranyHlas: Promise<string | null> | null = null;

/** Najde český hlas syntézy (offline > online, kvalitnější první). null = telefon žádný nemá. */
export function ceskyHlas(): Promise<string | null> {
  if (!vybranyHlas) {
    vybranyHlas = Speech.getAvailableVoicesAsync()
      .then((hlasy) => {
        const cz = hlasy.filter((h) => /^cs([-_]|$)/i.test(h.language));
        if (cz.length === 0) return null;
        const skore = (h: Speech.Voice) =>
          (h.quality === Speech.VoiceQuality.Enhanced ? 1 : 0) + (/network|online/i.test(h.identifier) ? 0 : 2);
        cz.sort((a, b) => skore(b) - skore(a));
        return cz[0].identifier;
      })
      .catch(() => null);
  }
  return vybranyHlas;
}

/** Pro nastavení: má telefon český hlas? (Když ne, rodič ho doinstaluje v nastavení Androidu.) */
export async function maCeskyHlas(): Promise<boolean> {
  vybranyHlas = null;
  return (await ceskyHlas()) !== null;
}

export function otevritNastaveniHlasu() {
  // Android: Nastavení → Systém → Jazyky → Převod textu na řeč
  Linking.sendIntent('com.android.settings.TTS_SETTINGS').catch(() => Linking.openSettings());
}

export function umlcet() {
  promluva++;
  Speech.stop().catch(() => {});
  try {
    hlasovy?.pause();
  } catch {
    // nic
  }
}
