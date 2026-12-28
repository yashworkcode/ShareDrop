/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#eef8ff',
          100: '#d9efff',
          400: '#4da8ff',
          500: '#2d8cff',
          600: '#1671e6',
        }
      },
      boxShadow: {
        soft: '0 8px 30px rgba(0,0,0,0.12)',
      }
    },
  },
  plugins: [],
}
