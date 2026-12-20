/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        neutral: {
          50: '#f5f8f6', 100: '#eef2ef', 200: '#d6ded8', 300: '#c2ccc6',
          400: '#9aa59e', 500: '#737f77', 600: '#58615c', 700: '#303a33',
          800: '#242d28', 900: '#121715', 950: '#0b0e0d',
        },
        cyan: {
          50: '#effdf5', 100: '#d5f8e3', 200: '#a9ebc7', 300: '#6cdaa0',
          400: '#25c47a', 500: '#20a66a', 600: '#187e50', 700: '#145a36',
          800: '#17432b', 900: '#123522', 950: '#0e2419',
        },
        gaming: {
          accent: "#00f0ff",
          purple: "#7928ca",
          card: "#12131a",
          border: "#1f2233",
          hover: "#252a3d",
        },
      },
      fontFamily: {
        display: ['Space Grotesk', 'Segoe UI', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
      borderRadius: { card: '14px', hero: '20px' },
    },
  },
  plugins: [],
};
