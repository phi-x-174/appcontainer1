import Runtime, { init } from '@adobe/exc-app';

// Shell bridge: collect IMS context from Unified Shell, hand it to the
// assets app via window.__APPCONTAINER_SHELL__, then boot the app. If we are
// not inside Unified Shell (e.g. local dev without the shell wrapper), boot
// in standalone mode — the assets app falls back to mock mode by default and
// the config panel lets a tester paste a token.

async function boot() {
  await import('./scripts/aem.js');
}

window.onload = () => {
  try {
    init((runtime) => {
      const rt = Runtime();
      rt.on('ready', ({ imsOrg, imsToken, imsProfile, locale }) => {
        window.__APPCONTAINER_SHELL__ = { imsOrg, imsToken, imsProfile, locale };
        rt.done();
        boot();
      });
      rt.on('configuration', ({ imsOrg, imsToken, locale } = {}) => {
        const prev = window.__APPCONTAINER_SHELL__ || {};
        window.__APPCONTAINER_SHELL__ = { ...prev, imsOrg, imsToken, locale };
        window.dispatchEvent(new CustomEvent('appcontainer:shell-update'));
      });
      rt.solution = { icon: 'AdobeExperienceCloud', title: 'AEM Assets Dashboard' };
      rt.title = 'AEM Assets Dashboard';
    });
  } catch (err) {
    console.warn('[appcontainer] not running inside Unified Shell; booting standalone', err);
    boot();
  }
};
