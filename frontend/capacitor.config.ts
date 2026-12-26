import type { CapacitorConfig } from '@capacitor/cli'

/** The Android and iOS app: the same pages, built by `npm run mobile`. See docs/mobile-app.md. */
const config: CapacitorConfig = {
  // Can never change once the app is in a store.
  appId: 'in.benefitshare.app',
  appName: 'BenefitShare',
  webDir: 'dist',
  backgroundColor: '#f8f6f0',
  // Pages of others (WhatsApp, government websites) open in the phone's browser, never inside the app.
  plugins: {
    // Hidden as soon as the first page is there (src/phone/phoneApp.ts), after 5 seconds at the latest.
    SplashScreen: { launchShowDuration: 5000 },
    // Dark clock and battery signs on our light header; the pages keep clear of them (safe-area-inset).
    SystemBars: { style: 'LIGHT', insetsHandling: 'native', initialViewportFitValueHint: 'cover' },
  },
}

export default config
