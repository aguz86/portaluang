/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      /* Breakpoint selaras kelas device (src/utils/device.ts):
         phone-lg 430, tablet 600, 3xl 1920; sm/md/lg/xl/2xl bawaan. */
      screens: {
        'phone-lg': '430px',
        tablet: '600px',
        '3xl': '1920px',
      },
      /* Readable type scale (Sam: dashboard text too small).
         xs 13px, sm 15px, base 17px, lg 19px, xl 22px. */
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.125rem' }],
        sm: ['0.9375rem', { lineHeight: '1.375rem' }],
        base: ['1.0625rem', { lineHeight: '1.625rem' }],
        lg: ['1.1875rem', { lineHeight: '1.75rem' }],
        xl: ['1.375rem', { lineHeight: '1.875rem' }],
        '2xl': ['1.625rem', { lineHeight: '2.125rem' }],
        '3xl': ['1.9375rem', { lineHeight: '2.375rem' }],
      },
      fontFamily: {
        sans: ['"Microsoft YaHei"', '"Microsoft YaHei UI"', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        display: ['"Microsoft YaHei"', '"Microsoft YaHei UI"', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        serif: ['"Microsoft YaHei"', '"Microsoft YaHei UI"', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', '"Liberation Mono"', 'monospace'],
      },
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
