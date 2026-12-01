'use strict';
// Hide BTC amounts: every amount reads as dots (fmtBtc and fmtSats in
// core.js) except fees and the BTC price. One setting for every device:
// the eye button in the top bar flips it, and Settings > Safety holds it
// with the eye button's switch and Hide again after.

// The eye button: shown unless switched off in Settings; orange while
// amounts are hidden.
function renderAmountsControls() {
  var st = (S && S.settings) || {};
  var eye = $('btn-amounts');
  if (!eye) return;
  var hidden = !!st.hideAmounts;
  eye.style.display = st.amountsEyeButton === false ? 'none' : '';
  eye.classList.toggle('on', hidden);
  eye.title = hidden ? 'Show amounts' : 'Hide amounts';
  eye.setAttribute('aria-label', eye.title);
  eye.setAttribute('aria-pressed', hidden ? 'true' : 'false');
}

// The Settings card, from the saved settings.
function renderAmountsCard() {
  var st = (S && S.settings) || {};
  $('set-hide-amounts').checked = !!st.hideAmounts;
  $('set-amounts-eye').checked = st.amountsEyeButton !== false;
  $('set-hide-again').value = String(st.hideAgainMinutes || 0);
  renderAmountsControls();
}

async function setAmountsHidden(hidden) {
  try {
    await api('PUT', '/api/settings', { hideAmounts: hidden });
    await load();
  } catch (e) { /* the page keeps what it showed */ }
}

$('btn-amounts').addEventListener('click', function () { setAmountsHidden(!amountsHidden()); });

async function sendAmounts() {
  S.settings = await api('PUT', '/api/settings', {
    hideAmounts: $('set-hide-amounts').checked,
    amountsEyeButton: $('set-amounts-eye').checked,
    hideAgainMinutes: parseInt($('set-hide-again').value, 10) || 0,
  });
}
$('btn-save-amounts').addEventListener('click', async function () {
  try {
    await sendAmounts();
    setMsg($('amounts-msg'), 'Saved.', true);
    await load();
  } catch (e) { setMsg($('amounts-msg'), e.message, false); }
});

// Hide again after: once amounts have been shown that long, hide them
// (every device follows the saved setting).
var amountsHiding = false;
function checkHideAgain() {
  var st = S && S.settings;
  if (!st || st.hideAmounts || !st.hideAgainMinutes || !st.amountsShownAt || amountsHiding) return;
  var at = new Date(st.amountsShownAt).getTime();
  if (!isFinite(at) || Date.now() - at < st.hideAgainMinutes * 60000) return;
  // Hiding redraws the page: wait for a safe moment (checked every 5 s).
  if (!safeToRestructure()) return;
  amountsHiding = true;
  setAmountsHidden(true).then(function () { amountsHiding = false; });
}
setInterval(checkHideAgain, 5000);
