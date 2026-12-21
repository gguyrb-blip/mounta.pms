import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './lib/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        sann: {
          bg:         '#F8F6F2',
          'bg-2':     '#FAEEE1',
          card:       '#FFFFFF',
          ink:        '#4A342E',
          muted:      '#8B8178',
          line:       '#ECDFCF',
          'line-2':   '#F4E5D3',
          beige:      '#ECDFCF',
          terra:      '#B23D1D',
          'terra-2':  '#8E2F12',
          'terra-soft':'#F8D9C8',
          success:    '#5C7A4F',
          warning:    '#C68F3E',
          danger:     '#A8453B',
        },
      },
      fontFamily: {
        sans:  ['var(--ff-sans)', 'system-ui', 'sans-serif'],
        mono:  ['var(--ff-mono)', 'ui-monospace', 'monospace'],
        serif: ['var(--ff-serif)', 'Georgia', 'serif'],
      },
      borderRadius: {
        xs: '8px', sm: '12px', md: '16px',
        lg: '20px', xl: '28px', '2xl': '36px',
      },
      boxShadow: {
        sm: '0 1px 2px rgba(74,52,46,.06), 0 1px 1px rgba(74,52,46,.04)',
        md: '0 8px 24px -8px rgba(74,52,46,.12), 0 2px 6px rgba(74,52,46,.05)',
        lg: '0 24px 60px -20px rgba(74,52,46,.22), 0 4px 12px rgba(74,52,46,.06)',
      },
    },
  },
  plugins: [],
}

export default config
