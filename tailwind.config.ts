import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        fondo: '#0B1220',
        superficie: '#121B2B',
        borde: '#26344A',
        texto: '#E6EDF7',
        texto2: '#9FB0C8',
        acento: '#38BDF8',
        bajo: '#34D399',
        moderado: '#FACC15',
        alto: '#FB923C',
        critico: '#F43F5E',
        'sin-datos': '#94A3B8',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
