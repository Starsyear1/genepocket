import type { Config } from 'tailwindcss';

/**
 * Tailwind is used for layout/spacing atoms only. `preflight: false` is deliberate:
 * MUI's CssBaseline owns the global reset, and two competing resets fight over
 * `h1`/`body` margins and produce hard-to-debug 1px shifts.
 */
const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        'gp-canvas': 'var(--gp-bg-canvas)',
        'gp-surface': 'var(--gp-bg-surface)',
        'gp-surface-alt': 'var(--gp-bg-surface-alt)',
        'gp-border': 'var(--gp-border)',
        'gp-text': 'var(--gp-text-primary)',
        'gp-text-2': 'var(--gp-text-secondary)',
        'gp-primary': 'var(--gp-primary)',
      },
      fontFamily: {
        mono: 'var(--gp-font-mono)',
        ui: 'var(--gp-font-ui)',
      },
    },
  },
  plugins: [],
};

export default config;
