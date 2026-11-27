import type { Config } from 'tailwindcss';

// Barvy jen přes CSS proměnné z src/client/styles/tokens.css (vlastní: Claude-2 / design systém).
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/client/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: { 1: v('surface-1'), 2: v('surface-2') },
        border: v('border'),
        text: { DEFAULT: v('text'), muted: v('text-muted') },
        accent: { DEFAULT: v('accent'), fg: v('accent-fg') },
        led: {
          klid: v('led-klid'),
          posloucha: v('led-posloucha'),
          premysli: v('led-premysli'),
          mluvi: v('led-mluvi'),
          chyba: v('led-chyba'),
          offline: v('led-offline'),
        },
        ok: v('ok'),
        warn: v('warn'),
        danger: v('danger'),
      },
      borderRadius: { sm: '6px', DEFAULT: '10px', lg: '16px', xl: '22px' },
      minHeight: { touch: '44px' },
      minWidth: { touch: '44px' },
    },
  },
  plugins: [],
} satisfies Config;
