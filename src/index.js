// Build-free bootstrap. We talk to the Unified Shell runtime via its
// browser global (window['exc-module-runtime'], aka EMR) instead of the
// @adobe/exc-app npm package — that package is CommonJS and would require
// bundling. exc-runtime.js (loaded in <head>) injects runtime.<hash>.js
// which sets the EMR global and invokes window.EXC_MR_READY when ready.

(function bootShell() {
  function wireRuntime() {
    var emr = window['exc-module-runtime'];
    if (!emr) return;
    var runtime = emr.default();

    runtime.on('ready', function (ctx) {
      ctx = ctx || {};
      window.__APPCONTAINER_SHELL__ = {
        imsOrg: ctx.imsOrg,
        imsToken: ctx.imsToken,
        imsProfile: ctx.imsProfile,
        locale: ctx.locale,
      };
      window.__UNIFIED_SHELL__ = true;
      runtime.done();
      bootApp();
    });

    runtime.on('configuration', function (ctx) {
      ctx = ctx || {};
      var prev = window.__APPCONTAINER_SHELL__ || {};
      window.__APPCONTAINER_SHELL__ = {
        imsOrg:   ctx.imsOrg   != null ? ctx.imsOrg   : prev.imsOrg,
        imsToken: ctx.imsToken != null ? ctx.imsToken : prev.imsToken,
        locale:   ctx.locale   != null ? ctx.locale   : prev.locale,
        imsProfile: ctx.imsProfile != null ? ctx.imsProfile : prev.imsProfile,
      };
      window.dispatchEvent(new CustomEvent('appcontainer:shell-update'));
    });

    runtime.solution = { icon: 'AdobeExperienceCloud', title: 'AEM Assets Dashboard' };
    runtime.title = 'AEM Assets Dashboard';
  }

  function bootApp() {
    import('./scripts/aem.js').catch(function (err) {
      console.error('[appcontainer] failed to load app', err);
    });
  }

  if (window['exc-module-runtime']) {
    wireRuntime();
    return;
  }

  // Inside Unified Shell, exc-runtime.js injects runtime.<hash>.js asynchronously.
  // It invokes window.EXC_MR_READY (if a function) once the EMR global is set.
  var inShell = /experience(-stage|-qa)?\.adobe\.com/.test(document.referrer) ||
                window.parent !== window;
  if (inShell) {
    window.EXC_MR_READY = wireRuntime;
    // Fallback: if the shell never arrives, boot standalone after a grace period.
    setTimeout(function () {
      if (!window['exc-module-runtime']) {
        console.warn('[appcontainer] Unified Shell runtime did not arrive; booting standalone');
        bootApp();
      }
    }, 4000);
  } else {
    console.info('[appcontainer] no Unified Shell detected; booting standalone');
    bootApp();
  }
})();
