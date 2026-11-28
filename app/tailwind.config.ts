import type { Config } from 'tailwindcss';
import plugin from 'tailwindcss/plugin';

// Barvy jen přes CSS proměnné z src/client/styles/tokens.css (vlastní: design lane).
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/client/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: { 1: v('surface-1'), 2: v('surface-2'), 3: v('surface-3') },
        border: { DEFAULT: v('border'), strong: v('border-strong') },
        text: { DEFAULT: v('text'), muted: v('text-muted') },
        accent: { DEFAULT: v('accent'), hover: v('accent-hover'), fg: v('accent-fg'), soft: v('accent-soft'), ink: v('accent-ink') },
        coral: v('coral'),
        led: {
          klid: v('led-klid'),
          posloucha: v('led-posloucha'),
          premysli: v('led-premysli'),
          mluvi: v('led-mluvi'),
          chyba: v('led-chyba'),
          offline: v('led-offline'),
        },
        ok: { DEFAULT: v('ok'), ink: v('ok-ink') },
        warn: { DEFAULT: v('warn'), ink: v('warn-ink') },
        danger: { DEFAULT: v('danger'), ink: v('danger-ink'), fg: v('danger-fg') },
        info: { DEFAULT: v('info'), ink: v('info-ink') },
        ring: v('ring'),
        graf: { pred: v('graf-pred'), po: v('graf-po') },
      },
      fontFamily: {
        display: 'var(--font-display)',
        sans: 'var(--font-body)',
      },
      // Základ je 14 px (počítač) / 16 px (tablet); pomocné texty nejsou menší než 12 px
      fontSize: {
        xs: ['0.8571rem', { lineHeight: '1.25rem' }],
        sm: ['0.9286rem', { lineHeight: '1.35rem' }],
      },
      // Nic kulatějšího než 6 px: vstupy a tlačítka 4, panely 6
      borderRadius: { sm: '2px', DEFAULT: '4px', md: '4px', lg: '6px', xl: '6px' },
      boxShadow: { float: 'var(--shadow-float)' },
      minHeight: { touch: '44px' },
      minWidth: { touch: '44px' },
      maxWidth: { page: '1600px' },
    },
  },
  plugins: [
    // `coarse:` = dotyková obrazovka (tablet): větší cíle, ≥ 44 px
    plugin(({ addVariant }) => {
      addVariant('coarse', '@media (pointer: coarse)');
    }),
  ],
} satisfies Config;
