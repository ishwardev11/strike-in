// Keeps the whole app on the phone, so it opens without internet.
//
// Every file is checked against its fingerprint before it is kept, so the phone never
// holds a mixture of two versions. `npm run stamp` rewrites the list below.
/* files */
const VERSION = '93e7a69';
const FILES = {
  "app.css": "sha256-0tq5sHzIFDJaj/s5Qtt22t4O74I2tjL0OlFqcs1Kwvw=",
  "app.webmanifest": "sha256-VWxGiSOLQN1F8skJsma+/xsSUW2lIXevB34+UqZty3o=",
  "fonts/barlow-condensed-500.woff2": "sha256-Rg8UHsj2yaFRa/0r2f5xZWJG16nQSglV+vUxWNiXDEw=",
  "fonts/barlow-condensed-600.woff2": "sha256-IVqTxpb0QgNKRvuzgpWPdT/aYOMEkGg67qayNfy7K2Y=",
  "fonts/barlow-condensed-700.woff2": "sha256-N4elpBkXFjDmiQz6R8TaBnR00AXND/jcEewJD9w+4rg=",
  "icon.svg": "sha256-JQeho5RgqpG6RhLdTVxkE6sQLON9ZZRPpTMsqKK8Bgc=",
  "icons/icon-192.png": "sha256-IKl7RlN0wAo031i5U2ufgZTQ00Svy6waA9VWGFOdE74=",
  "icons/icon-512.png": "sha256-Fccrrh3B30ub1wE2hbXWNv6K+Tu2MmAet+UYETXiVfk=",
  "icons/maskable-512.png": "sha256-W2MWtGwlvq023iwlIw1dPvBg6rfJeJYSLTsy7HkxaCg=",
  "./": "sha256-LHOl0YxlR7pzgHEyb1EU69MOvMxpbuzSL/hUjNEaB8M=",
  "js/audio/capture-worklet.js": "sha256-MxEJDufcumXOUlpl5GtyN8ODfT5uIkYaW6p6iTnOUVc=",
  "js/audio/engine-worker.js": "sha256-4lxqKsqfO3Up5M2oRcn+hwwf8xJyjxBY4gChnJ2byEw=",
  "js/audio/microphone.js": "sha256-S/KCG0zhc0sYJdDiascUobFQr0Hq9xPMafFpeeHOv2U=",
  "js/audio/wav.js": "sha256-k6ZWJS6OMuaLJhuSAILURWbVAOctTf+Gwn3Q1HhQiUI=",
  "js/engine/calibrator.js": "sha256-lkfnhMF3KA7CPZAsiY1T4jChoGX/uHsOoIqvMFZfmsE=",
  "js/engine/detector.js": "sha256-b8nuCLCIDXVnYqd5CTc5v9a3J44j4H7TnFjXwp2N5IY=",
  "js/engine/drift.js": "sha256-n20R4cGddQGE9D42olua37nHAyTh2fGaiX+9upIov3U=",
  "js/engine/drones.js": "sha256-lOGBlHa01NpppkdJM5xLsAx7gU/OGJ5stvaashbFDKo=",
  "js/engine/engine.js": "sha256-Hm8bUeGmGLzvML9a9P0Ix8S7ne1+9nmmmDMqaBVCaOc=",
  "js/engine/history.js": "sha256-87RFaqyCgpL8wW+x5SFImaT1fDKkRPHaaao+ngeZO0I=",
  "js/engine/practice.js": "sha256-1sbly9j3VHC1LxSRYIEvh0tjiji4wjzdKxjTmFu+uxY=",
  "js/engine/recent.js": "sha256-6oAOIppZ/Zi/lruhJsQXfVhRq1joIZj7zxRJfIve3bI=",
  "js/engine/scale.js": "sha256-BkNfksTmi+k/W9MVnzJMRJifPGtyExRAEV8tNLW2zEM=",
  "js/engine/steadiness.js": "sha256-UjdVxXmgTiQZSJWjmFzjFhnRLknxk/HnNlqzQS5Hw/s=",
  "js/engine/tracker.js": "sha256-5ePwCnJ+LyI8sXGDP5qmuw4bJ4hQjtOJ9+h6UTDDPzI=",
  "js/engine/tuner.js": "sha256-3JGvSmBptyJZmlbBV/KmoYTIGIsV2g8OBnq1Z5e4o0c=",
  "js/main.js": "sha256-+OyKX5PAX7/kbqG1GsP4LdPVUxCt5ZbwzzIikW9aJ/k=",
  "js/offline.js": "sha256-rTtyFRlXx/V3jEn8lqtL2QPxyMMDUSlJws5Diomcj/U=",
  "js/settings.js": "sha256-79i4cQzL/W44xBdWhPq0GU6xYTb/R2ZGJYigXvm6o5U=",
  "js/ui/drone-cards.js": "sha256-6kom9WbZm+N7lJwf/rOKFO8DWNtwwTtIU4JP4uQ87xk=",
  "js/ui/pitch-line.js": "sha256-cY87sIZm5xhhQpSScvDRFRhnvMXL5xkhqWWf58rd7aw=",
  "js/ui/screen.js": "sha256-d9zFFfoMmhEzqvw6N1ktur2UaaM16M/aTbBuYG7AZ4A=",
  "js/ui/sheet.js": "sha256-Yt5UFB1HArGulOjiRsMK+4bubWhkki2uCYqerQCPeFc="
};
/* end */

const CACHE = `strike-in-${VERSION}`;
const PAGES = ['./', './index.html'].map((page) => new URL(page, location).pathname);

addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(
    Object.entries(FILES).map(([path, integrity]) => new Request(path, { cache: 'reload', integrity })),
  )));
});

addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('strike-in-') && name !== CACHE) await caches.delete(name);
    }
    await clients.claim();
  })());
});

// A new version waits until the page says nobody is using the tuner.
addEventListener('message', ({ data }) => { if (data === 'use-now') skipWaiting(); });

addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const wanted = PAGES.includes(url.pathname) ? './' : request;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(wanted, { ignoreSearch: true, ignoreVary: true }) ?? fetch(request);
  })());
});
