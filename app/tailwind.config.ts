import type { Config } from 'tailwindcss';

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
      },
      fontFamily: {
        display: 'var(--font-display)',
        sans: 'var(--font-body)',
      },
      // Jedna škála rádiusů: sm = vstupy a štítky, DEFAULT = tlačítka, lg = karty, xl = dialogy
      borderRadius: { sm: '6px', DEFAULT: '10px', lg: '16px', xl: '22px' },
      boxShadow: { float: 'var(--shadow-float)' },
      minHeight: { touch: '44px' },
      minWidth: { touch: '44px' },
      maxWidth: { page: '1280px' },
    },
  },
  plugins: [],
} satisfies Config;
