// Design tokens for the whole app, taken from the team's "Product UI Styleguide" (clean SaaS monochrome + deep teal).
// This file is the ONE place colours, radius and shadows are defined:
//   - tailwind.config.js reads it, so Tailwind classes (bg-primary-600, text-gray-500, ...) use these values;
//   - the same plugin writes them as CSS variables (--primary-600, --gray-500, ...) for the plain .css files in
//     ../components, so teammates' pages match without using Tailwind.
// Change a value here and both Tailwind pages and CSS-file pages follow. See FRONTEND-STYLEGUIDE.md.

// Warm neutral greys (Gray 50 ... Gray 900 in the styleguide, filled in between).
export const gray = {
  50: '#F7F6F2', 100: '#EFEDE8', 200: '#E3E0DA', 300: '#D3D0C9', 400: '#A9A69F',
  500: '#8A8780', 600: '#66635E', 700: '#45433F', 800: '#2E2D2A', 900: '#1E1D1B', 950: '#121211',
};

// Deep teal "Primary Action". 600 = default, 500 = hover, 700 = active / pressed.
export const primary = {
  50: '#EAF3F3', 100: '#CFE3E3', 200: '#A3C9CA', 300: '#6FA7A9', 400: '#3F8487',
  500: '#1F676B', 600: '#0F5257', 700: '#0B4246', 800: '#08343A', 900: '#062A2E', 950: '#041C1F',
};

// Alert colours (Success / Info / Warning / Error): soft fill, matching border, dark text.
export const status = {
  success: { bg: '#EAF5EC', border: '#A9D6B2', text: '#1E6B34', icon: '#2E8B47' },
  info: { bg: '#E8F1F8', border: '#A9C8E2', text: '#1D4F7A', icon: '#2F74B0' },
  warning: { bg: '#FBF3DF', border: '#E8CD86', text: '#7A5410', icon: '#C98F12' },
  error: { bg: '#FBEBEA', border: '#EBB0AC', text: '#9B2C25', icon: '#C63B32' },
};

export const surface = {
  page: '#F2F0EB', //   app background
  card: '#FFFFFF', //   cards, tables, inputs
  subtle: gray[50], //  table headers, hover rows
};

export const radius = { none: '0px', sm: '4px', DEFAULT: '8px', md: '8px', lg: '12px', xl: '16px', full: '9999px' };

// Elevation levels 1-4 from the styleguide.
export const shadow = {
  1: '0 1px 2px rgba(30, 29, 27, 0.06)',
  2: '0 2px 6px rgba(30, 29, 27, 0.08)',
  3: '0 4px 12px rgba(30, 29, 27, 0.10)',
  4: '0 8px 24px rgba(30, 29, 27, 0.12)',
};

export const font = {
  sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
  mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
};

/** Every token as a CSS variable, e.g. { '--gray-500': '#8A8780', '--primary-600': '#0F5257', ... } */
export function cssVariables() {
  const vars = {};
  for (const [k, v] of Object.entries(gray)) vars[`--gray-${k}`] = v;
  for (const [k, v] of Object.entries(primary)) vars[`--primary-${k}`] = v;
  for (const [name, set] of Object.entries(status)) for (const [k, v] of Object.entries(set)) vars[`--${name}-${k}`] = v;
  for (const [k, v] of Object.entries(surface)) vars[`--surface-${k}`] = v;
  for (const [k, v] of Object.entries(shadow)) vars[`--shadow-${k}`] = v;
  vars['--radius'] = radius.DEFAULT;
  vars['--radius-lg'] = radius.lg;
  vars['--font-sans'] = font.sans.map((f) => (f.includes(' ') ? `'${f}'` : f)).join(', ');
  vars['--font-mono'] = font.mono.join(', ');
  vars['--focus-ring'] = `0 0 0 3px ${primary[100]}`;
  return vars;
}
