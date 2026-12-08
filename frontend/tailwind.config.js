/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f2efff',
          100: '#eae6ff',
          200: '#d7cfff',
          300: '#bcb0fb',
          400: '#9c89f0',
          500: '#7662e8',
          600: '#5948cd',
          700: '#4938b2',
          800: '#3d318f',
          900: '#2c2469',
        },
      },
      keyframes: {
        'bounce-dot': {
          '0%, 80%, 100%': { transform: 'scale(0.6)', opacity: '0.4' },
          '40%': { transform: 'scale(1)', opacity: '1' },
        },
        'fade-in': {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'bounce-dot': 'bounce-dot 1.2s infinite ease-in-out both',
        'fade-in': 'fade-in 0.2s ease-out',
      },
    },
  },
  plugins: [],
};
