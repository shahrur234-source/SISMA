/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __APP_BUILD_ID__: string;

interface Window {
  __sismaHandleBackPress?: () => boolean;
  __sismaLoginBackPress?: () => boolean;
  __sismaModuleBackPress?: () => boolean;
}
