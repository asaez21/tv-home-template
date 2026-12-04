import type { CapacitorConfig } from '@capacitor/cli';

// Android TV / Fire TV wrapper: shows the built web app (dist/) full screen.
const config: CapacitorConfig = {
  appId: 'com.tvhome.app',
  appName: 'TV Home',
  webDir: 'dist',
  // no logging of every call between the page and Android: the app list alone is ~0.8 MB of text
  loggingBehavior: 'none',
  android: {
    // Remote-only device: no zoom, keep the WebView focused for the D-pad.
    allowMixedContent: false,
    captureInput: false,
    webContentsDebuggingEnabled: true
  }
};

export default config;
