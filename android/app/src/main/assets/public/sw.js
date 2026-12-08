/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  importScripts("/push-sw.js?v=4");
  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "sisma-notif.mp3",
    "revision": "3debf55d5de2f46390ca4ae685724afe"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "4e99dd131b91698d248428cc9d09d4bc"
  }, {
    "url": "pwa-badge-96x96.png",
    "revision": "5bac2b7b06a58bb44e2f25f8806623c0"
  }, {
    "url": "pwa-512x512.png",
    "revision": "ecf7cb1bf364690b4cff46d6a9c33ecb"
  }, {
    "url": "pwa-192x192.png",
    "revision": "403ce3a395cb9d45c6d435359cb65e88"
  }, {
    "url": "push-sw.js",
    "revision": "b85d2cffd5c515db7d9a0c7627526f4d"
  }, {
    "url": "index.html",
    "revision": "2d2f5387a33b2cb93f294682982c55b7"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e35959b134926ebf389232b440abdc00"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-D2a2gi3w.js",
    "revision": null
  }, {
    "url": "assets/index-Csei2p95.js",
    "revision": null
  }, {
    "url": "assets/index-CGcX1eCf.css",
    "revision": null
  }, {
    "url": "assets/aistudio/sisma-logo.png",
    "revision": null
  }, {
    "url": "assets/aistudio/lv_0_20261207202202.mp3_2a348836.mpeg",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e35959b134926ebf389232b440abdc00"
  }, {
    "url": "push-sw.js",
    "revision": "b85d2cffd5c515db7d9a0c7627526f4d"
  }, {
    "url": "pwa-192x192.png",
    "revision": "403ce3a395cb9d45c6d435359cb65e88"
  }, {
    "url": "pwa-512x512.png",
    "revision": "ecf7cb1bf364690b4cff46d6a9c33ecb"
  }, {
    "url": "pwa-badge-96x96.png",
    "revision": "5bac2b7b06a58bb44e2f25f8806623c0"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "4e99dd131b91698d248428cc9d09d4bc"
  }, {
    "url": "sisma-notif.mp3",
    "revision": "3debf55d5de2f46390ca4ae685724afe"
  }, {
    "url": "manifest.webmanifest",
    "revision": "2ffaaa62c7a93478ddc5fe20212ef28d"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/ws\//, /^\/version\.json$/]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
