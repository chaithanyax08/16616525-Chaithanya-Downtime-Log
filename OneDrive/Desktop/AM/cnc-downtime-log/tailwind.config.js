/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#162d32',
        paper: '#f3f5f2',
        signal: '#e18a3b',
        moss: '#3e806c',
        rust: '#b95243',
      },
      fontFamily: {
        display: ['Bahnschrift', 'Arial Narrow', 'sans-serif'],
        body: ['Segoe UI', 'sans-serif'],
      },
    },
  },
  plugins: [],
};