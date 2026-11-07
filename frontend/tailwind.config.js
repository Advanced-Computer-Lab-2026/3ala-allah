/** @type {import('tailwindcss').Config} */
import { cssVariables, font, gray, primary, radius, shadow, status } from './src/theme/tokens.js';

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        gray, //            every text-gray-*, bg-gray-*, border-gray-* now uses the styleguide's warm greys
        primary,
        blue: primary, //   older pages used blue for links/accents; they become the teal primary
        success: status.success,
        info: status.info,
        warning: status.warning,
        error: status.error,
      },
      borderRadius: radius,
      boxShadow: { 'elev-1': shadow[1], 'elev-2': shadow[2], 'elev-3': shadow[3], 'elev-4': shadow[4], DEFAULT: shadow[1] },
      fontFamily: { sans: font.sans, mono: font.mono },
    },
  },
  plugins: [
    ({ addBase }) => addBase({ ':root': cssVariables() }), // the same tokens as CSS variables for ../components/*.css
  ],
};
