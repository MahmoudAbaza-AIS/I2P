import { definePreset } from '@primeng/themes';
import Aura from '@primeng/themes/aura';

/**
 * PrimeNG Aura preset aligned with the Advansys IS palette.
 * Primary 500 is the action blue observed on the Advansys IS website (#0049ed).
 * Primary 900 is the navy used for Advansys IS headings and navigation (#001d51).
 */
export const AdvansysPreset = definePreset(Aura, {
  semantic: {
    primary: {
      50: '#eef3ff',
      100: '#d9e4ff',
      200: '#b3c9ff',
      300: '#80a6ff',
      400: '#7aa7ff',
      500: '#0049ed',
      600: '#003dca',
      700: '#0031a6',
      800: '#002681',
      900: '#001d51',
      950: '#001238',
    },
    focusRing: {
      width: '2px',
      style: 'solid',
      color: '{primary.color}',
      offset: '2px',
      shadow: 'none',
    },
    colorScheme: {
      light: {
        primary: {
          color: '{primary.500}',
          contrastColor: '#ffffff',
          hoverColor: '{primary.600}',
          activeColor: '{primary.900}',
        },
        highlight: {
          background: '{primary.50}',
          focusBackground: '{primary.100}',
          color: '{primary.900}',
          focusColor: '{primary.900}',
        },
      },
      dark: {
        primary: {
          color: '{primary.400}',
          contrastColor: '#07142e',
          hoverColor: '#9bbdff',
          activeColor: '#bcd2ff',
        },
      },
    },
  },
});
