// Keeps the whole app on the phone, so it opens without internet.
//
// Every file is checked against its fingerprint before it is kept, so the phone never
// holds a mixture of two versions. `npm run stamp` rewrites the list below.
/* files */
const VERSION = '185ebe7';
const FILES = {
  "app.css": "sha256-lbRlKVdxo10i42P5r7l9dkRyIhyaAjP/N9v31K+AzlE=",
  "app.webmanifest": "sha256-VWxGiSOLQN1F8skJsma+/xsSUW2lIXevB34+UqZty3o=",
  "fonts/barlow-condensed-500.woff2": "sha256-Rg8UHsj2yaFRa/0r2f5xZWJG16nQSglV+vUxWNiXDEw=",
  "fonts/barlow-condensed-600.woff2": "sha256-IVqTxpb0QgNKRvuzgpWPdT/aYOMEkGg67qayNfy7K2Y=",
  "fonts/barlow-condensed-700.woff2": "sha256-N4elpBkXFjDmiQz6R8TaBnR00AXND/jcEewJD9w+4rg=",
  "icon.svg": "sha256-JQeho5RgqpG6RhLdTVxkE6sQLON9ZZRPpTMsqKK8Bgc=",
  "icons/icon-192.png": "sha256-IKl7RlN0wAo031i5U2ufgZTQ00Svy6waA9VWGFOdE74=",
  "icons/icon-512.png": "sha256-Fccrrh3B30ub1wE2hbXWNv6K+Tu2MmAet+UYETXiVfk=",
  "icons/maskable-512.png": "sha256-W2MWtGwlvq023iwlIw1dPvBg6rfJeJYSLTsy7HkxaCg=",
  "./": "sha256-sJCJyv7siFK73QJkAC1WBmmaGSNqMG44haYiGhfsxwc=",
  "js/audio/capture-worklet.js": "sha256-xigUYlpFOe/oyoHMTeQsWAr6R2/PnzgNPUSbELUdFeM=",
  "js/audio/engine-worker.js": "sha256-a//xsgQuBkWpbAuxAlgdRU8lCHd4Be4TGXVBotmkscQ=",
  "js/audio/microphone.js": "sha256-hJnoTtpRGFd50cunHO0s5cc1S5uXX6jutCZVeUj8/Pc=",
  "js/audio/watch.js": "sha256-cpBp/bn3Vmd9D5gyWKkGkp3AzAlZrHPBfi9v4cC/PYI=",
  "js/audio/wav.js": "sha256-k6ZWJS6OMuaLJhuSAILURWbVAOctTf+Gwn3Q1HhQiUI=",
  "js/engine/calibrator.js": "sha256-lkfnhMF3KA7CPZAsiY1T4jChoGX/uHsOoIqvMFZfmsE=",
  "js/engine/detector.js": "sha256-zDTalQYUiyRGMTNLe0oKoIhvsszZd3kPKzcX3+PwgGs=",
  "js/engine/drift.js": "sha256-qZKXhRYoKNAbMj71q7eQDXXPf4WqDXCrH6QzZXkGliU=",
  "js/engine/drones.js": "sha256-lOGBlHa01NpppkdJM5xLsAx7gU/OGJ5stvaashbFDKo=",
  "js/engine/engine.js": "sha256-enVYkw8Vt80kt/Jy+iyaZphlsss/BOcpQryePPFT2oM=",
  "js/engine/history.js": "sha256-87RFaqyCgpL8wW+x5SFImaT1fDKkRPHaaao+ngeZO0I=",
  "js/engine/kept-drones.js": "sha256-jODi2lgyMb4wB1NtnqGnKShK9TnbtGHciU5T+NMYH/k=",
  "js/engine/louder.js": "sha256-zf+HHfqYeM7FTpm4Jp33MQ+doBfmUqL3xTfGyDNzqEU=",
  "js/engine/practice.js": "sha256-1sbly9j3VHC1LxSRYIEvh0tjiji4wjzdKxjTmFu+uxY=",
  "js/engine/recent.js": "sha256-6oAOIppZ/Zi/lruhJsQXfVhRq1joIZj7zxRJfIve3bI=",
  "js/engine/scale.js": "sha256-BkNfksTmi+k/W9MVnzJMRJifPGtyExRAEV8tNLW2zEM=",
  "js/engine/steadiness.js": "sha256-UjdVxXmgTiQZSJWjmFzjFhnRLknxk/HnNlqzQS5Hw/s=",
  "js/engine/tracker.js": "sha256-5ePwCnJ+LyI8sXGDP5qmuw4bJ4hQjtOJ9+h6UTDDPzI=",
  "js/engine/tuner.js": "sha256-nK1s8xJEHBD2blW9G1fQN+XpfOuRG+bFLBgKRK/jvfs=",
  "js/main.js": "sha256-Cpz+Fx4S3s6hB/xuD4iZqLh46hJHl6/6KmgjC2Mnvf8=",
  "js/offline.js": "sha256-LxNFD4YeLwfR22LIWxxlpG3Y/rBwET3WOc+4CJO0mM4=",
  "js/platform.js": "sha256-pT3llEGhsP79oeVWNA7imTjLkH+3iEQ55k2LEWOZZTM=",
  "js/settings.js": "sha256-79i4cQzL/W44xBdWhPq0GU6xYTb/R2ZGJYigXvm6o5U=",
  "js/ui/drone-cards.js": "sha256-KZSKmY7BDHqtr8oQQTsfE9O/pmGO3GjeK33vRdqGq+Q=",
  "js/ui/kept-row.js": "sha256-76MWMWP96/xr+QnUncww6scu5zDoegNxCQo24ExO7ec=",
  "js/ui/pitch-line.js": "sha256-cY87sIZm5xhhQpSScvDRFRhnvMXL5xkhqWWf58rd7aw=",
  "js/ui/screen.js": "sha256-Mlv62PkTANNWomESAwojHc+6VqzCQUxLi6sXdUqGIsw=",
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
