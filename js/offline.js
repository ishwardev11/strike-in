// Keeps the app on the phone, brings in new versions, and offers to install it.

const CHECK_EVERY_MS = 60 * 60 * 1000;

/** On Android only Chrome installs dependably. Brave and others may just add a shortcut, or nothing. */
export function needsChrome({ userAgent, userAgentData }) {
  return /Android/.test(userAgent) && !userAgentData?.brands?.some(({ brand }) => brand === 'Google Chrome');
}

/**
 * `idle()` says whether the page can be reloaded without disturbing the player.
 * `onChange()` is called when anything below has changed.
 */
export function createOffline({ idle, onChange }) {
  const sw = navigator.serviceWorker;
  let saved = false, failed = !sw, registration = null, replaced = false, asked = false, prompt = null, checked = Date.now();
  const app = {
    get saved() { return saved; },
    get failed() { return failed; },
    get updateReady() { return replaced || Boolean(registration?.waiting && sw.controller); },
    get needsChrome() { return !app.installed && needsChrome(navigator); },
    get canInstall() { return prompt !== null && !app.needsChrome; },
    get installed() { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; },
    async version() { return (await caches.keys()).find((name) => name.startsWith('strike-in-'))?.slice(10) ?? ''; },

    /** Moves to the new version, which reloads the page. */
    update() {
      asked = true;
      if (replaced) location.reload();
      else registration?.waiting?.postMessage('use-now');
    },
    updateIfIdle() { if (app.updateReady && idle()) app.update(); },
    async install() {
      const offer = prompt;
      prompt = null; // it can only be used once
      await offer?.prompt();
      onChange();
    },
  };

  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; onChange(); });
  addEventListener('appinstalled', () => { prompt = null; onChange(); });
  if (!sw) return app;

  const updating = Boolean(sw.controller); // the first visit has nothing to replace
  sw.addEventListener('controllerchange', () => {
    if (!updating) return;
    replaced = true;
    // Another tab may have asked for this, so check before reloading.
    if (asked) location.reload(); else app.updateIfIdle();
    onChange();
  });
  const changed = () => { app.updateIfIdle(); onChange(); };
  sw.register('sw.js').then((r) => {
    registration = r;
    const watch = (worker) => worker?.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !r.active) failed = true;
      changed();
    });
    watch(r.installing);
    r.addEventListener('updatefound', () => watch(r.installing));
    changed();
  }).catch(() => { failed = true; onChange(); });
  sw.ready.then(() => {
    saved = true;
    navigator.storage?.persist?.().catch(() => {}); // asks the phone not to clear it when space is short
    onChange();
  });
  document.addEventListener('visibilitychange', () => {
    app.updateIfIdle();
    if (document.hidden || Date.now() - checked < CHECK_EVERY_MS) return;
    checked = Date.now();
    registration?.update().catch(() => {}); // no internet
  });
  return app;
}
