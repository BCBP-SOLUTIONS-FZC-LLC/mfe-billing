// One Tailwind config for every app (web-shell's is the master; the others are copies, kept identical).
// It names the Aura tokens and shadows; their values are only in web-shell's src/shared/ui/index.css.
/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        brand: {
          pink: '#d92672',
          'pink-bright': '#d92672',
          navy: '#090a0f',
        },
        aura: {
          canvas: 'var(--aura-canvas)',
          surface: 'var(--aura-surface)',
          'surface-elevated': 'var(--aura-surface-elevated)',
          border: 'var(--aura-border)',
          text: 'var(--aura-text)',
          muted: 'var(--aura-text-muted)',
          placeholder: 'var(--aura-placeholder)',
          primary: 'var(--aura-primary)',
          'primary-soft': 'var(--aura-primary-soft)',
          secondary: 'var(--aura-secondary)',
          'secondary-soft': 'var(--aura-secondary-soft)',
          tertiary: 'var(--aura-tertiary)',
          'tertiary-soft': 'var(--aura-tertiary-soft)',
          'accent-coral': 'var(--aura-accent-coral)',
          'accent-coral-soft': 'var(--aura-accent-coral-soft)',
          'accent-amber': 'var(--aura-accent-amber)',
          'accent-amber-soft': 'var(--aura-accent-amber-soft)',
          hover: 'var(--aura-hover)',
          input: 'var(--aura-input)',
          // Text in the brand and message colours, AA on the surfaces (the master CSS defines the variables).
          ink: 'var(--aura-primary-ink)',
          'primary-ink': 'var(--aura-primary-ink)',
          'on-soft': 'var(--aura-primary-on-soft)',
          danger: 'var(--aura-danger-ink)',
          warning: 'var(--aura-warning-ink)',
          'error-ink': 'var(--aura-error-ink)',
        },
      },
      boxShadow: {
        'login-card': '0 16px 48px rgba(0, 0, 0, 0.2), 0 4px 14px rgba(0, 0, 0, 0.08)',
        'login-btn': '0 4px 16px rgba(217, 38, 114, 0.38)',
        // The product reference's card shadow: soft, indigo-tinted, no border.
        // Defined once, as --shell-card-shadow, in web-shell's master CSS (the fallback is the same value).
        dash: 'var(--shell-card-shadow, 0 10px 30px rgba(30, 27, 75, 0.06), 0 2px 6px rgba(30, 27, 75, 0.04))',
      },
    },
  },
  plugins: [],
}
