/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        piac: {
          ivory: '#f7f1e7', paper: '#fffdf8', honey: '#f3e7cf',
          line: '#e3d5bd', graphite: '#211d1a', muted: '#6b5f52',
          burgundy: '#7a1f2b', 'burgundy-dark': '#5f1620',
          warning: '#8a5a00', danger: '#b42318',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['Georgia', "'Times New Roman'", 'serif'],
      },
      borderRadius: { piac: '18px', 'piac-lg': '24px' },
      boxShadow: {
        piac: '0 10px 30px rgba(90,60,30,.08)',
        'piac-lg': '0 24px 60px rgba(90,60,30,.14)',
      },
    },
  },
  plugins: [],
};
