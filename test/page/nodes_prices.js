'use strict';
section('nodes prices', async () => {
  // --- 9. price sources (Settings) ---
  // Static HTML: the card, two selects, the 5% note, per-source display,
  // Save.
  check('price sources: the Settings card has a "Bitcoin price source" heading (static HTML)',
    idx.indexOf('<h2>Bitcoin price source</h2>') !== -1, '');
  check('price sources: the card has two provider selects (static HTML)',
    idx.indexOf('id="set-price-source1"') !== -1 && idx.indexOf('id="set-price-source2"') !== -1, '');
  check('price sources: the note explains the 5% agreement rule (static HTML)',
    idx.indexOf('agree within <span id="price-sources-agreement">5%</span>') !== -1, '');
  check('price sources: the "?" pop-out names the primary-decides rule',
    appJs.indexOf('price decides') !== -1, '');
  check('price sources: the "?" pop-out names the single-source fallback',
    appJs.indexOf('the other is used alone') !== -1, '');
  check('price sources: the card has a per-source display with a status pill and a price value span (static HTML)',
    idx.indexOf('id="price-source1"') !== -1 && idx.indexOf('id="price-source2"') !== -1
    && idx.indexOf('id="price-source1-status"') !== -1 && idx.indexOf('id="price-source2-status"') !== -1
    && idx.indexOf('id="price-source1-price" class="node-check-detail"') !== -1 && idx.indexOf('id="price-source2-price" class="node-check-detail"') !== -1, '');
  check('price sources: the card has a Save button (static HTML)',
    idx.indexOf('id="btn-save-price-sources"') !== -1, '');
  // After load(): the selects are populated with the five providers
  // and default to CoinGecko + Coinbase.
  const s1opts = (els['set-price-source1'] && els['set-price-source1'].kids || []).map((o) => o.value);
  const s2opts = (els['set-price-source2'] && els['set-price-source2'].kids || []).map((o) => o.value);
  check('price sources: Primary price source offers all five providers plus Custom',
    JSON.stringify(s1opts) === JSON.stringify(['coingecko', 'coinbase', 'binance', 'kraken', 'bitstamp', 'custom']), JSON.stringify(s1opts));
  check('price sources: Secondary price source offers all five providers plus Custom',
    JSON.stringify(s2opts) === JSON.stringify(['coingecko', 'coinbase', 'binance', 'kraken', 'bitstamp', 'custom']), JSON.stringify(s2opts));
  check('price sources: Primary price source defaults to CoinGecko',
    els['set-price-source1'] && els['set-price-source1'].value === 'coingecko', els['set-price-source1'] && els['set-price-source1'].value);
  check('price sources: Secondary price source defaults to Coinbase',
    els['set-price-source2'] && els['set-price-source2'].value === 'coinbase', els['set-price-source2'] && els['set-price-source2'].value);
  // Each row: provider, pill, and the last price in muted text right of
  // the pill ("CoinGecko [OK] $98,200").
  check('price sources: Primary price source shows its provider name, and its price to the right of the pill (CoinGecko [OK] $98,200)',
    els['price-source1'] && els['price-source1'].textContent.indexOf('CoinGecko') !== -1 && els['price-source1'].textContent.indexOf('$') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent));
  check('price sources: Primary price source status pill reads OK (cached price)',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('price sources: Secondary price source shows its provider name, and its price to the right of the pill (Coinbase [OK] $98,200)',
    els['price-source2'] && els['price-source2'].textContent.indexOf('Coinbase') !== -1 && els['price-source2'].textContent.indexOf('$') === -1
    && els['price-source2-price'] && els['price-source2-price'].textContent === '$98,200',
    (els['price-source2'] && els['price-source2'].textContent) + ' / ' + (els['price-source2-price'] && els['price-source2-price'].textContent));
  check('price sources: Secondary price source status pill reads OK (cached price)',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'OK' && els['price-source2-status'].className === 'pill ok',
    els['price-source2-status'] && els['price-source2-status'].textContent + ' / ' + els['price-source2-status'].className);
  check('price sources: no per-source status pill shows a dash',
    els['price-source1-status'] && els['price-source1-status'].textContent !== '—' && els['price-source2-status'] && els['price-source2-status'].textContent !== '—',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  // Change persists: pick Kraken + Bitstamp, save, and the
  // settings (and the re-rendered selects) follow.
  els['set-price-source1'].value = 'kraken';
  els['set-price-source2'].value = 'bitstamp';
  // Changing a dropdown relabels the row at once, so the row and Test
  // connection always mean the same provider. (Setting .value fires no
  // change event, so the test fires it.)
  fireChange(els['set-price-source1']);
  fireChange(els['set-price-source2']);
  check('price sources: changing the Primary price source dropdown to Kraken updates the row label to Kraken immediately (before saving)',
    els['price-source1'] && els['price-source1'].textContent.indexOf('Kraken') !== -1 && els['price-source1'].textContent.indexOf('CoinGecko') === -1,
    els['price-source1'] && els['price-source1'].textContent);
  check('price sources: changing the Secondary price source dropdown to Bitstamp updates the row label to Bitstamp immediately (before saving)',
    els['price-source2'] && els['price-source2'].textContent.indexOf('Bitstamp') !== -1 && els['price-source2'].textContent.indexOf('Coinbase') === -1,
    els['price-source2'] && els['price-source2'].textContent);
  // A dropdown change resets that row to Not Tested (never a dash).
  check('price sources: changing the Primary price source dropdown resets its status pill to Not Tested',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Not Tested' && els['price-source1-status'].className === 'pill muted',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('price sources: changing the Secondary price source dropdown resets its status pill to Not Tested',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'Not Tested' && els['price-source2-status'].className === 'pill muted',
    els['price-source2-status'] && els['price-source2-status'].textContent + ' / ' + els['price-source2-status'].className);
  check('price sources: after a change the status pills show Not Tested, never a dash',
    els['price-source1-status'] && els['price-source1-status'].textContent !== '—' && els['price-source2-status'] && els['price-source2-status'].textContent !== '—',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stAfter = await (await fetch('/api/state')).json();
  check('price sources: saving Kraken + Bitstamp persists in /api/state',
    stAfter.settings && stAfter.settings.priceSources && stAfter.settings.priceSources.source1 === 'kraken' && stAfter.settings.priceSources.source2 === 'bitstamp',
    JSON.stringify(stAfter.settings && stAfter.settings.priceSources));
  check('price sources: after saving, the selects re-render as Kraken + Bitstamp',
    els['set-price-source1'] && els['set-price-source1'].value === 'kraken' && els['set-price-source2'] && els['set-price-source2'].value === 'bitstamp',
    's1=' + (els['set-price-source1'] && els['set-price-source1'].value) + ' s2=' + (els['set-price-source2'] && els['set-price-source2'].value));
  // After saving, the rows re-derive from the cache: Kraken and
  // Bitstamp have no cached reading yet, so both read Not Tested.
  check('price sources: after saving Kraken + Bitstamp both status pills read Not Tested (no cached reading)',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Not Tested'
    && els['price-source2-status'] && els['price-source2-status'].textContent === 'Not Tested',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  // Restore the defaults so the suite ends on the default sources.
  els['set-price-source1'].value = 'coingecko';
  els['set-price-source2'].value = 'coinbase';
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stRestored = await (await fetch('/api/state')).json();
  check('price sources: the defaults are restored (CoinGecko + Coinbase)',
    stRestored.settings && stRestored.settings.priceSources && stRestored.settings.priceSources.source1 === 'coingecko' && stRestored.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stRestored.settings && stRestored.settings.priceSources));
  // After restoring the sources, clear the price cache and run a release
  // check so the rows read live prices for them (a tick may have re-keyed
  // the cache meanwhile).
  const ccRestore = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('price sources: the price cache is cleared so the rows re-fetch for the restored sources', ccRestore.status === 200, 'status=' + ccRestore.status);
  const relRestore = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('price sources: a release check runs after the restore so the rows read live prices', relRestore.status === 200, 'status=' + relRestore.status);
  await rerender();
  check('price sources: after restoring the defaults both status pills read OK again',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK'
    && els['price-source2-status'] && els['price-source2-status'].textContent === 'OK',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));

  // --- 10. Test connection + Exchange Status ---
  // One Test connection button tests both sources; no per-source buttons.
  check('test button: the Settings card has exactly one "Test connection" button for the exchanges (static HTML)',
    idx.indexOf('id="btn-test-price-sources"') !== -1, '');
  // Test connection sits right of Save, as in the node card.
  check('test button: Test connection sits to the right of Save in the price sources card (static HTML)',
    idx.indexOf('id="btn-save-price-sources"') !== -1 && idx.indexOf('id="btn-test-price-sources"') !== -1
    && idx.indexOf('id="btn-save-price-sources"') < idx.indexOf('id="btn-test-price-sources"'), '');
  check('test button: the node card Save button is orange (class primary, static HTML)',
    idx.indexOf('id="btn-btc-save-nodes" class="primary"') !== -1, '');
  check('test button: the node card Test connection button is grey (no class primary, static HTML)',
    idx.indexOf('id="btn-btc-test-conn"') !== -1 && idx.indexOf('id="btn-btc-test-conn" class="primary"') === -1, '');
  check('test button: the price sources Save button is orange (class primary, static HTML)',
    idx.indexOf('id="btn-save-price-sources" class="primary"') !== -1, '');
  check('test button: the price sources Test connection button is grey (no class primary, static HTML)',
    idx.indexOf('id="btn-test-price-sources"') !== -1 && idx.indexOf('id="btn-test-price-sources" class="primary"') === -1, '');
  check('test button: there are NO per-source Test buttons (static HTML)',
    idx.indexOf('id="btn-test-price-source1"') === -1 && idx.indexOf('id="btn-test-price-source2"') === -1, '');
  check('test button: there is NO results line under the Test button (static HTML — the prices live on the rows)',
    idx.indexOf('id="price-sources-test"') === -1, '');
  check('test button: there are NO per-source result spans (static HTML)',
    idx.indexOf('id="price-source1-test"') === -1 && idx.indexOf('id="price-source2-test"') === -1, '');
  // It fetches both selected providers fresh and shows the prices on the
  // rows.
  els['btn-test-price-sources'].click();
  await waitForRender();
  check('test button: Test connection shows BOTH prices to the right of the pills ("CoinGecko [OK] $98,200" and "Coinbase [OK] $98,200")',
    els['price-source1'] && els['price-source1'].textContent.indexOf('CoinGecko') !== -1 && els['price-source1'].textContent.indexOf('$') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200'
    && els['price-source2'] && els['price-source2'].textContent.indexOf('Coinbase') !== -1 && els['price-source2'].textContent.indexOf('$') === -1
    && els['price-source2-price'] && els['price-source2-price'].textContent === '$98,200',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent) + ' / ' + (els['price-source2'] && els['price-source2'].textContent) + ' / ' + (els['price-source2-price'] && els['price-source2-price'].textContent));
  // A successful test sets both status pills to OK — the rows
  // never sit on '—' after a test.
  check('test button: after a successful test both status pills read OK',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok'
    && els['price-source2-status'] && els['price-source2-status'].textContent === 'OK' && els['price-source2-status'].className === 'pill ok',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  // It tests what the dropdowns hold (switch to Kraken: Kraken is tested).
  els['set-price-source1'].value = 'kraken';
  fireChange(els['set-price-source1']);
  els['btn-test-price-sources'].click();
  await waitForRender();
  check('test button: Test connection follows the displayed provider — after switching Primary price source to Kraken its row reads Kraken [OK] $98,200',
    els['price-source1'] && els['price-source1'].textContent.indexOf('Kraken') !== -1
    && els['price-source1'].textContent.indexOf('CoinGecko') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent));
  // Kraken went Not Tested on change, then OK after the test.
  check('test button: after testing the switched Primary price source (Kraken) its status pill reads OK',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('test button: the untouched Secondary price source pill still reads OK after the Kraken test',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'OK',
    els['price-source2-status'] && els['price-source2-status'].textContent);
  // A source tested OK stays OK after Save.
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stSavedKraken = await (await fetch('/api/state')).json();
  check('price sources: saving Kraken + Coinbase after testing persists in /api/state',
    stSavedKraken.settings && stSavedKraken.settings.priceSources && stSavedKraken.settings.priceSources.source1 === 'kraken' && stSavedKraken.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stSavedKraken.settings && stSavedKraken.settings.priceSources));
  check('price sources: after a test-then-save the tested Primary price source (Kraken) status pill STAYS OK (not Not Tested)',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('price sources: after a test-then-save the tested Secondary price source (Coinbase) status pill STAYS OK',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'OK' && els['price-source2-status'].className === 'pill ok',
    els['price-source2-status'] && els['price-source2-status'].textContent + ' / ' + els['price-source2-status'].className);
  // Changing the dropdown AFTER saving still resets that row
  // to Not Tested until it is tested again.
  els['set-price-source1'].value = 'bitstamp';
  fireChange(els['set-price-source1']);
  check('price sources: changing the Primary price source dropdown after saving resets its status pill to Not Tested',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Not Tested' && els['price-source1-status'].className === 'pill muted',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  // Restore the default sources for the rest of the suite.
  els['set-price-source1'].value = 'coingecko';
  els['set-price-source2'].value = 'coinbase';
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stRestored2 = await (await fetch('/api/state')).json();
  check('price sources: the defaults are restored after the save test (CoinGecko + Coinbase)',
    stRestored2.settings && stRestored2.settings.priceSources && stRestored2.settings.priceSources.source1 === 'coingecko' && stRestored2.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stRestored2.settings && stRestored2.settings.priceSources));
  // Restore the dropdown (unsaved — the saved sources are
  // still CoinGecko + Coinbase).
  els['set-price-source1'].value = 'coingecko';
  fireChange(els['set-price-source1']);
  // Custom price source (0.8.1): the dropdowns offer Custom, and
  // selecting it reveals the URL + JSON-path inputs for that row.
  check('custom price source: the card has URL + JSON-path inputs for both rows (static HTML)',
    idx.indexOf('id="set-price-source1-url"') !== -1 && idx.indexOf('id="set-price-source1-path"') !== -1
    && idx.indexOf('id="set-price-source2-url"') !== -1 && idx.indexOf('id="set-price-source2-path"') !== -1, '');
  check('custom price source: the custom inputs are hidden while a built-in is selected',
    els['price-source1-custom'] && els['price-source1-custom'].style.display === 'none'
    && els['price-source2-custom'] && els['price-source2-custom'].style.display === 'none',
    (els['price-source1-custom'] && els['price-source1-custom'].style.display) + ' / ' + (els['price-source2-custom'] && els['price-source2-custom'].style.display));
  els['set-price-source1'].value = 'custom';
  fireChange(els['set-price-source1']);
  check('custom price source: selecting Custom reveals the Primary row inputs',
    els['price-source1-custom'] && els['price-source1-custom'].style.display !== 'none',
    els['price-source1-custom'] && els['price-source1-custom'].style.display);
  check('custom price source: selecting Custom resets the Primary row to Not Tested with no price',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Not Tested'
    && els['price-source1'] && els['price-source1'].textContent === 'Custom',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-status'] && els['price-source1-status'].textContent));
  // The custom URL and path inputs are created lazily; create them before
  // filling.
  const customUrl = doc().getElementById('set-price-source1-url');
  const customPath = doc().getElementById('set-price-source1-path');
  customUrl.value = 'http://127.0.0.1:18275/api/v3/simple/price?ids=bitcoin&vs_currencies=usd';
  customPath.value = 'bitcoin.usd';
  els['btn-test-price-sources'].click();
  await waitForRender();
  check('custom price source: Test shows the custom price to the right of the pill (Custom [OK] $98,200)',
    els['price-source1'] && els['price-source1'].textContent.indexOf('Custom') !== -1 && els['price-source1'].textContent.indexOf('$') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent));
  check('custom price source: the tested Custom row pill reads OK',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok',
    els['price-source1-status'] && els['price-source1-status'].textContent);
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stCustom = await (await fetch('/api/state')).json();
  check('custom price source: saving stores the custom object in /api/state',
    stCustom.settings && stCustom.settings.priceSources
    && JSON.stringify(stCustom.settings.priceSources.source1) === JSON.stringify({ id: 'custom', url: 'http://127.0.0.1:18275/api/v3/simple/price?ids=bitcoin&vs_currencies=usd', path: 'bitcoin.usd' })
    && stCustom.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stCustom.settings && stCustom.settings.priceSources));
  check('custom price source: the tested Custom row STAYS OK with its price after saving',
    els['price-source1'] && els['price-source1'].textContent.indexOf('Custom') !== -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200'
    && els['price-source1-status'] && els['price-source1-status'].textContent === 'OK',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent) + ' / ' + (els['price-source1-status'] && els['price-source1-status'].textContent));
  // Restore the defaults so the failing-provider section sees them.
  els['set-price-source1'].value = 'coingecko';
  els['set-price-source2'].value = 'coinbase';
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stCustomRestored = await (await fetch('/api/state')).json();
  check('custom price source: the defaults are restored after the custom save test',
    stCustomRestored.settings && stCustomRestored.settings.priceSources && stCustomRestored.settings.priceSources.source1 === 'coingecko' && stCustomRestored.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stCustomRestored.settings && stCustomRestored.settings.priceSources));
  check('custom price source: the custom inputs hide again once a built-in is selected',
    els['price-source1-custom'] && els['price-source1-custom'].style.display === 'none',
    els['price-source1-custom'] && els['price-source1-custom'].style.display);
  // A failing provider shows the failure inline, with the
  // error — while the other source still shows its price.
  const failCg = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', fail: true }) });
  check('test button: the stub CoinGecko feed is set to fail', failCg.status === 200, 'status=' + failCg.status);
  els['btn-test-price-sources'].click();
  await waitForRender();
  check('test button: Test connection on a failing CoinGecko drops its price from the row (name only, price span empty)',
    els['price-source1'] && els['price-source1'].textContent.indexOf('CoinGecko') !== -1
    && els['price-source1'].textContent.indexOf('$') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '',
    (els['price-source1'] && els['price-source1'].textContent) + ' / price=[' + (els['price-source1-price'] && els['price-source1-price'].textContent) + ']');
  check('test button: Test connection still shows the working source price to the right of the pill (Coinbase [OK] $98,200) when CoinGecko fails',
    els['price-source2'] && els['price-source2'].textContent.indexOf('Coinbase') !== -1
    && els['price-source2-price'] && els['price-source2-price'].textContent === '$98,200',
    (els['price-source2'] && els['price-source2'].textContent) + ' / ' + (els['price-source2-price'] && els['price-source2-price'].textContent));
  // A failing test shows Failed (not the error text); the other row stays
  // OK.
  check('test button: after a failing test the failed row status pill reads Failed',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Failed' && els['price-source1-status'].className === 'pill bad',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('test button: after a failing test the working row status pill still reads OK',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'OK',
    els['price-source2-status'] && els['price-source2-status'].textContent);
  check('test button: no status pill shows a dash or an error reason after the failing test',
    els['price-source1-status'] && els['price-source1-status'].textContent.indexOf('—') === -1 && els['price-source1-status'].textContent.indexOf('answered') === -1
    && els['price-source2-status'] && els['price-source2-status'].textContent.indexOf('—') === -1,
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  const unFailCg = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', fail: false }) });
  check('test button: the stub CoinGecko feed is restored', unFailCg.status === 200, 'status=' + unFailCg.status);
  // Exactly one Exchange Status section; both sources agree, so OK.
  check('exchange status: the readiness card has exactly one "Exchange Status" section (static HTML)',
    (idx.match(/Exchange Status/g) || []).length === 1, 'count=' + (idx.match(/Exchange Status/g) || []).length);
  // Exchange rows use .node-lines like the node rows, so pills align
  // (proved by the width check).
  const nodeLinesCount = (idx.match(/class="node-lines"/g) || []).length;
  check('exchange status: the per-exchange rows use the same .node-lines container as the Node rows (2 blocks: Node + Exchange)',
    nodeLinesCount === 2, 'count=' + nodeLinesCount);
  const exLinesIdx = idx.lastIndexOf('class="node-lines"', idx.indexOf('id="readiness-exchange-1"'));
  check('exchange status: the exchange rows sit inside a .node-lines block (no closing div between it and row 1)',
    exLinesIdx !== -1 && idx.slice(exLinesIdx, idx.indexOf('id="readiness-exchange-1"')).indexOf('</div>') === -1, '');
  check('exchange status: the section is visible while a price rule exists',
    els['readiness-exchange-item'] && els['readiness-exchange-item'].style.display !== 'none',
    els['readiness-exchange-item'] && els['readiness-exchange-item'].style.display);
  // There is NO overall agreement pill next to the header:
  // the status (OK / Failed) lives only on each exchange row.
  check('exchange status: there is NO agreement pill next to the Exchange Status header (static HTML)',
    idx.indexOf('id="readiness-exchange-status"') === -1, '');
  check('exchange status: no header pill element exists in the DOM',
    !els['readiness-exchange-status'], els['readiness-exchange-status'] ? 'present' : 'absent');
  check('exchange status: each row has a price value span to the left of the pill (static HTML)',
    idx.indexOf('id="readiness-exchange-1-price" class="node-check-detail"') !== -1 && idx.indexOf('id="readiness-exchange-2-price" class="node-check-detail"') !== -1, '');
  // Per-exchange rows: each has its own pill and last price (left of the
  // pill); no overall pill on the header. The cache is still keyed to the
  // sources used above, so clear it and run a release check first.
  const ccWarm = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('exchange status: the price cache is cleared so the rows re-fetch for the restored sources', ccWarm.status === 200, 'status=' + ccWarm.status);
  const relWarm = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('exchange status: a release check runs after the cache clear so the rows read live prices', relWarm.status === 200, 'status=' + relWarm.status);
  await rerender();
  check('exchange status: the section has a row for CoinGecko (row 1), price to the left of the pill (CoinGecko checked … - $98,200 [OK])',
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent.indexOf('CoinGecko') !== -1
    && els['readiness-exchange-1'].textContent.indexOf('$') === -1
    && els['readiness-exchange-1-price'] && /^checked .+ - \$98,200$/.test(els['readiness-exchange-1-price'].textContent),
    (els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent) + ' / ' + (els['readiness-exchange-1-price'] && els['readiness-exchange-1-price'].textContent));
  check('exchange status: the CoinGecko row pill reads OK',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent === 'OK',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent);
  check('exchange status: the CoinGecko row pill uses the ok class',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].className === 'pill ok',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].className);
  check('exchange status: the section has a row for Coinbase (row 2), price to the left of the pill (Coinbase checked … - $98,200 [OK])',
    els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent.indexOf('Coinbase') !== -1
    && els['readiness-exchange-2'].textContent.indexOf('$') === -1
    && els['readiness-exchange-2-price'] && /^checked .+ - \$98,200$/.test(els['readiness-exchange-2-price'].textContent),
    (els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent) + ' / ' + (els['readiness-exchange-2-price'] && els['readiness-exchange-2-price'].textContent));
  check('exchange status: the Coinbase row pill reads OK',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].textContent === 'OK',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].textContent);
  check('exchange status: the Coinbase row pill uses the ok class',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].className === 'pill ok',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].className);
  // The price readiness line and subcard are trigger-only (no source
  // notes; those are in Exchange Status and dry runs).
  const rbPrice = readinessBlock('Dom Price');
  check('exchange status: the Dom Price readiness line is trigger-only (no source names)',
    !!rbPrice && rbPrice.state.indexOf('CoinGecko') === -1 && rbPrice.state.indexOf('Coinbase') === -1 && rbPrice.state.indexOf('·') === -1,
    rbPrice ? rbPrice.state : 'no block');
  check('exchange status: the Dom Price readiness line is its condition now ("Fires when BTC price ≥ $150,000") — the current price lives on the subcard, not the readiness line',
    !!rbPrice && rbPrice.state === 'Fires when BTC price \u2265 $150,000', rbPrice ? rbPrice.state : 'no block');
  const priceCard2 = cardByTitle('Dom Price');
  const partsPrice = priceCard2 && triggerParts(priceCard2);
  check('exchange status: the Dom Price trigger line is the Price type',
    !!partsPrice && partsPrice.k === 'Price', partsPrice ? partsPrice.k : 'no subcard');
  check('exchange status: the Dom Price trigger condition is the condition "Fires when BTC price ≥ $150,000"',
    !!partsPrice && partsPrice.cond === 'Fires when BTC price \u2265 $150,000', partsPrice ? partsPrice.cond : 'no subcard');
  check('exchange status: the Dom Price trigger state is only the current price "BTC price currently $98,200"',
    !!partsPrice && partsPrice.now === 'BTC price currently $98,200', partsPrice ? partsPrice.now : 'no subcard');
  check('exchange status: the Dom Price trigger state has no source note (no provider names, no parenthesis)',
    !!partsPrice && partsPrice.now.indexOf('CoinGecko') === -1 && partsPrice.now.indexOf('Coinbase') === -1
    && partsPrice.now.indexOf('(') === -1 && partsPrice.now.indexOf('·') === -1,
    partsPrice ? partsPrice.now : 'no subcard');
  // A dry run of the price tx shows the source detail in its line.
  const priceDry = priceCard2 && cardButton(priceCard2, 'Dry-run');
  check('dry-run source detail: the Dom Price card has a Dry-run button', !!priceDry, '');
  if (priceDry) priceDry.click();
  await new Promise((r) => setTimeout(r, 2500));
  // The detail shows the last dry run (its full note, with the price
  // sources, is in the Logs; the API tests check its text).
  const priceCard3 = cardByTitle('Dom Price');
  const drySec = priceCard3 && kidsWith(priceCard3, 'txv-sec').find((x) => elText(kidWith(kidWith(x, 'txv-sh'), 'txv-k')).indexOf('Last dry run') === 0);
  const dryLine = drySec ? elText(kidWith(drySec, 'txv-checks')) : '';
  check('dry-run source detail: the Dom Price detail shows its last dry run',
    dryLine.indexOf('Ready · checked on the primary node') !== -1, dryLine || 'no dry-run section');
  // Degraded: clear the price cache, then a release check shows one source
  // down.
  const failCg2 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', fail: true }) });
  check('exchange status: the stub CoinGecko feed is set to fail (degraded)', failCg2.status === 200, 'status=' + failCg2.status);
  const ccDeg = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('exchange status: the price cache is cleared so the release check re-fetches (degraded)', ccDeg.status === 200, 'status=' + ccDeg.status);
  const relDeg = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('exchange status: a release check runs after the caches are cleared (degraded)', relDeg.status === 200, 'status=' + relDeg.status);
  await rerender();
  // Degraded: the CoinGecko row reads Failed, Coinbase stays OK; the
  // readiness row never shows the error reason.
  check('exchange status: the CoinGecko row pill reads Failed when it is down',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent === 'Failed',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent);
  check('exchange status: the CoinGecko row pill uses the bad class when down',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].className === 'pill bad',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].className);
  check('exchange status: the CoinGecko row does NOT name the error when it is down (no "answered" / HTTP code text)',
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent.indexOf('answered') === -1
    && els['readiness-exchange-1'].textContent.indexOf('500') === -1,
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent);
  check('exchange status: the CoinGecko row drops its price when it is down (no price, checked time only)',
    els['readiness-exchange-1-price'] && els['readiness-exchange-1-price'].textContent.indexOf('$') === -1
    && /^checked /.test(els['readiness-exchange-1-price'].textContent),
    els['readiness-exchange-1-price'] && els['readiness-exchange-1-price'].textContent);
  check('exchange status: the CoinGecko row still names the exchange when it is down',
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent.indexOf('CoinGecko') !== -1,
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent);
  check('exchange status: the Coinbase row stays OK with its price in single-source mode',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].textContent === 'OK'
    && els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent.indexOf('Coinbase') !== -1
    && els['readiness-exchange-2-price'] && /^checked .+ - \$98,200$/.test(els['readiness-exchange-2-price'].textContent),
    (els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent) + ' / ' + (els['readiness-exchange-2-price'] && els['readiness-exchange-2-price'].textContent));
  const rbDeg = readinessBlock('Dom Price');
  check('exchange status: the Dom Price readiness line stays trigger-only in single-source mode',
    !!rbDeg && rbDeg.state.indexOf('CoinGecko') === -1 && rbDeg.state.indexOf('Coinbase') === -1,
    rbDeg ? rbDeg.state : 'no block');
  const unFailCg2 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', fail: false }) });
  check('exchange status: the stub CoinGecko feed is restored (degraded)', unFailCg2.status === 200, 'status=' + unFailCg2.status);
  // Error: the sources disagree by more than 5%. Same clear for
  // the cache, then a release check + re-render.
  const setDis1 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', usd: 100000 }) });
  check('exchange status: the stub CoinGecko is set to $100,000 (disagree)', setDis1.status === 200, 'status=' + setDis1.status);
  const setDis2 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coinbase', usd: 106000 }) });
  check('exchange status: the stub Coinbase is set to $106,000 (6% apart)', setDis2.status === 200, 'status=' + setDis2.status);
  const ccDis = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('exchange status: the price cache is cleared so the release check re-fetches (disagree)', ccDis.status === 200, 'status=' + ccDis.status);
  const relDis = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('exchange status: a release check runs after the caches are cleared (disagree)', relDis.status === 200, 'status=' + relDis.status);
  await rerender();
  // Disagree: each source is up, so each row pill stays OK and
  // shows its own price; there is still no overall pill.
  check('exchange status: the CoinGecko row still shows $100,000 and OK when the sources disagree',
    els['readiness-exchange-1-price'] && /^checked .+ - \$100,000$/.test(els['readiness-exchange-1-price'].textContent)
    && els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent === 'OK',
    (els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent) + ' / ' + (els['readiness-exchange-1-price'] && els['readiness-exchange-1-price'].textContent));
  check('exchange status: the Coinbase row still shows $106,000 and OK when the sources disagree',
    els['readiness-exchange-2-price'] && /^checked .+ - \$106,000$/.test(els['readiness-exchange-2-price'].textContent)
    && els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].textContent === 'OK',
    (els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent) + ' / ' + (els['readiness-exchange-2-price'] && els['readiness-exchange-2-price'].textContent));
  const rbDis = readinessBlock('Dom Price');
  check('exchange status: the Dom Price readiness line stays its condition when the sources disagree (no feed state on the line)',
    !!rbDis && rbDis.state === 'Fires when BTC price \u2265 $150,000', rbDis ? rbDis.state : 'no block');
  // Restore the stub so the suite ends on the default.
  const setBack1 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', usd: 98200 }) });
  check('exchange status: the stub CoinGecko is restored to $98,200', setBack1.status === 200, 'status=' + setBack1.status);
  const setBack2 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coinbase', usd: 98200 }) });
  check('exchange status: the stub Coinbase is restored to $98,200', setBack2.status === 200, 'status=' + setBack2.status);
  // Heal the price state the disagree test left: clear the price cache and
  // run a release check, before §14 starts a grace (which blocks re-
  // fetching).
  const ccOk = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('exchange status: the price cache is cleared so the release check re-fetches the restored prices', ccOk.status === 200, 'status=' + ccOk.status);
  const relOk = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('exchange status: a release check runs after the restore so the price state reads $98,200 again', relOk.status === 200, 'status=' + relOk.status);
  await rerender();

  // --- 10b. node details ---
  // Each node is a <details>: name and pill in the summary, four
  // label/value lines inside.
  for (const lbl of ['primary', 'secondary']) {
    check('node checks static: the ' + lbl + ' node is a <details> with a capability block (static HTML)',
      idx.indexOf('<details id="btc-' + lbl + '-details" class="node-details">') !== -1
      && idx.indexOf('id="btc-' + lbl + '-checks"') !== -1, '');
    check('node checks static: the ' + lbl + ' detail has Broadcast / Fee estimates / Block height / Output lookup value spans (static HTML)',
      idx.indexOf('id="btc-' + lbl + '-broadcast-value"') !== -1
      && idx.indexOf('id="btc-' + lbl + '-fees-value"') !== -1
      && idx.indexOf('id="btc-' + lbl + '-height-value"') !== -1
      && idx.indexOf('id="btc-' + lbl + '-outputLookup-value"') !== -1, '');
    check('node checks static: the ' + lbl + ' detail has no per-check pills (static HTML)',
      idx.indexOf('id="btc-' + lbl + '-broadcast"') === -1
      && idx.indexOf('id="btc-' + lbl + '-fees"') === -1
      && idx.indexOf('id="btc-' + lbl + '-height"') === -1, '');
  }
  check('node checks static: the capability labels read Broadcast / Fee estimates / Block height / Output lookup (static HTML)',
    (idx.match(/>Broadcast</g) || []).length >= 2 && (idx.match(/>Fee estimates</g) || []).length >= 2 && (idx.match(/>Block height</g) || []).length >= 2 && (idx.match(/>Output lookup</g) || []).length >= 2, '');
  // After the launcher's test both nodes are OK with measured values (tip
  // 900,000, fee 1 sat/vB), in Settings and on the Dashboard. OK nodes
  // stay closed.
  await rerender();
  for (const lbl of ['primary', 'secondary']) {
    check('node checks: the ' + lbl + ' pill reads OK after the connection test',
      els['btc-' + lbl + '-status'] && els['btc-' + lbl + '-status'].textContent === 'OK',
      els['btc-' + lbl + '-status'] && els['btc-' + lbl + '-status'].textContent);
    check('node checks: the ' + lbl + ' capability block is visible after the connection test',
      els['btc-' + lbl + '-checks'] && els['btc-' + lbl + '-checks'].style.display !== 'none',
      els['btc-' + lbl + '-checks'] && els['btc-' + lbl + '-checks'].style.display);
    check('node checks: the ' + lbl + ' Broadcast value reads Reachable',
      els['btc-' + lbl + '-broadcast-value'] && els['btc-' + lbl + '-broadcast-value'].textContent === 'Reachable',
      els['btc-' + lbl + '-broadcast-value'] && els['btc-' + lbl + '-broadcast-value'].textContent);
    check('node checks: the ' + lbl + ' Fee estimates value reads 1 sat/vB',
      els['btc-' + lbl + '-fees-value'] && els['btc-' + lbl + '-fees-value'].textContent === '1 sat/vB',
      els['btc-' + lbl + '-fees-value'] && els['btc-' + lbl + '-fees-value'].textContent);
    check('node checks: the ' + lbl + ' Block height value reads Height 900,000',
      els['btc-' + lbl + '-height-value'] && els['btc-' + lbl + '-height-value'].textContent === 'Height 900,000',
      els['btc-' + lbl + '-height-value'] && els['btc-' + lbl + '-height-value'].textContent);
    check('node checks: the ' + lbl + ' Output lookup value reads Full answers',
      els['btc-' + lbl + '-outputLookup-value'] && els['btc-' + lbl + '-outputLookup-value'].textContent === 'Full answers',
      els['btc-' + lbl + '-outputLookup-value'] && els['btc-' + lbl + '-outputLookup-value'].textContent);
    check('node checks: the Dashboard Node Status ' + lbl + ' pill reads OK too',
      els['readiness-' + lbl + '-status'] && els['readiness-' + lbl + '-status'].textContent === 'OK',
      els['readiness-' + lbl + '-status'] && els['readiness-' + lbl + '-status'].textContent);
    const det = doc().getElementById('btc-' + lbl + '-details');
    check('node checks: the ' + lbl + ' details stay closed for an OK node after the connection test',
      det && det.open !== true, det ? 'open=' + det.open : 'no details el');
  }
  // Behaviour: the details open and close on tap.
  const detP = doc().getElementById('btc-primary-details');
  await toggleDetails(detP, true);
  check('node checks: opening the primary details shows the checks', detP.open === true, 'open=' + detP.open);
  await toggleDetails(detP, false);
  check('node checks: closing the primary details hides them again', detP.open === false, 'open=' + detP.open);
  // Test connection must not close node details the owner opened.
  await toggleDetails(detP, true);
  check('node checks: the primary details open before the Test connection click', detP.open === true, 'open=' + detP.open);
  els['btn-btc-test-conn'].click();
  await new Promise((r) => setTimeout(r, 1500));
  check('node checks: the primary details stay open across a Test connection click (OK node)', detP.open === true, 'open=' + detP.open);
  check('node checks: the primary pill still reads OK after the Test connection click',
    els['btc-primary-status'] && els['btc-primary-status'].textContent === 'OK',
    els['btc-primary-status'] && els['btc-primary-status'].textContent);
  await toggleDetails(detP, false);

  // --- 10d. secondary-node toggle ---
  // Inline with the Secondary node heading; off hides the URL box without
  // clearing it and the pill reads Disabled. The readiness row reads
  // "Secondary Node" only while disabled. Save round-trips it.
  check('secondary toggle static: the toggle exists in the HTML',
    idx.indexOf('id="btc-secondary-enabled"') !== -1, '');
  check('secondary toggle static: the toggle is the same switch as the arm/disarm toggle (class "switch green")',
    idx.indexOf('class="switch green" id="btc-secondary-enabled-wrap"') !== -1, '');
  check('secondary toggle static: the toggle sits inline with the Secondary node heading (label, then switch, in the heading row)',
    idx.indexOf('class="node-subhead"') !== -1
    && idx.indexOf('class="node-subhead"') < idx.indexOf('<label for="btc-secondary-url">Secondary node</label>')
    && idx.indexOf('<label for="btc-secondary-url">Secondary node</label>') < idx.indexOf('id="btc-secondary-enabled"'), '');
  check('secondary toggle static: the heading row spreads label and switch apart (space-between, so the switch sits right-aligned)',
    /\.node-subhead\s*\{[^}]*justify-content:\s*space-between/.test(css), '');
  check('secondary toggle static: the toggle sits before the secondary URL box',
    idx.indexOf('id="btc-secondary-enabled"') !== -1 && idx.indexOf('id="btc-secondary-enabled"') < idx.indexOf('id="btc-secondary-url"'), '');
  check('secondary toggle static: the toggle sits outside the secondary fields wrapper (it never hides with them)',
    idx.indexOf('id="btc-secondary-enabled"') !== -1 && idx.indexOf('id="btc-secondary-enabled"') < idx.indexOf('id="btc-secondary-fields"'), '');
  check('secondary toggle static: the secondary fields wrapper exists in the HTML',
    idx.indexOf('id="btc-secondary-fields"') !== -1, '');
  await rerender();
  check('secondary toggle: the toggle starts checked (secondary on by default)',
    els['btc-secondary-enabled'] && els['btc-secondary-enabled'].checked === true, '');
  check('secondary toggle: the secondary fields show while enabled',
    els['btc-secondary-fields'] && els['btc-secondary-fields'].style.display !== 'none', '');
  check('secondary toggle: the Dashboard readiness row shows the node name (host) while enabled',
    els['readiness-secondary'] && els['readiness-secondary'].textContent === '127.0.0.1:18276',
    els['readiness-secondary'] && els['readiness-secondary'].textContent);
  check('secondary toggle: the readiness row shows the same host as the Settings row while enabled',
    els['readiness-secondary'] && els['btc-secondary']
    && els['readiness-secondary'].textContent === els['btc-secondary'].textContent,
    els['readiness-secondary'] && els['readiness-secondary'].textContent);
  check('secondary toggle: the Settings row still shows the configured host',
    els['btc-secondary'] && els['btc-secondary'].textContent === '127.0.0.1:18276',
    els['btc-secondary'] && els['btc-secondary'].textContent);
  // Uncheck: the fields hide immediately (values untouched).
  els['btc-secondary-enabled'].checked = false;
  fireChange(els['btc-secondary-enabled']);
  check('secondary toggle: unchecking hides the secondary fields',
    els['btc-secondary-fields'] && els['btc-secondary-fields'].style.display === 'none', '');
  check('secondary toggle: the toggle itself stays visible while disabled (it lives in the heading row, not the fields)',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].style.display !== 'none', '');
  check('secondary toggle: the switch title names the off state while disabled',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].title === 'Secondary node off — primary only',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].title);
  check('secondary toggle: hiding keeps the saved URL in the box',
    els['btc-secondary-url'] && els['btc-secondary-url'].value === 'http://127.0.0.1:18276',
    els['btc-secondary-url'] && els['btc-secondary-url'].value);
  els['btn-btc-save-nodes'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  const stSecOff = await (await fetch('/api/state')).json();
  check('secondary toggle: the toggle saves off (state secondaryEnabled false)',
    stSecOff.settings.secondaryEnabled === false, JSON.stringify(stSecOff.settings));
  check('secondary toggle: the secondary setting survives the disable (URL kept)',
    stSecOff.settings.secondaryApiUrl === 'http://127.0.0.1:18276', JSON.stringify(stSecOff.settings));
  check('secondary toggle: the Settings secondary pill reads Disabled',
    els['btc-secondary-status'] && els['btc-secondary-status'].textContent === 'Disabled',
    els['btc-secondary-status'] && els['btc-secondary-status'].textContent);
  check('secondary toggle: the Dashboard readiness secondary pill reads Disabled',
    els['readiness-secondary-status'] && els['readiness-secondary-status'].textContent === 'Disabled',
    els['readiness-secondary-status'] && els['readiness-secondary-status'].textContent);
  check('secondary toggle: the disabled readiness row falls back to "Secondary Node" (no real name)',
    els['readiness-secondary'] && els['readiness-secondary'].textContent === 'Secondary Node',
    els['readiness-secondary'] && els['readiness-secondary'].textContent);
  check('secondary toggle: the disabled readiness row shows no provider hostname',
    els['readiness-secondary'] && els['readiness-secondary'].textContent.indexOf('127.0.0.1') === -1,
    els['readiness-secondary'] && els['readiness-secondary'].textContent);
  // Re-enable: the fields return with their saved values intact.
  els['btc-secondary-enabled'].checked = true;
  fireChange(els['btc-secondary-enabled']);
  check('secondary toggle: re-checking shows the secondary fields again',
    els['btc-secondary-fields'] && els['btc-secondary-fields'].style.display !== 'none',
    els['btc-secondary-fields'] && els['btc-secondary-fields'].style.display);
  check('secondary toggle: the switch title names the on state again after re-enabling',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].title === 'Secondary node on — used if the primary fails',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].title);
  check('secondary toggle: the URL box still holds the saved secondary URL after re-enabling',
    els['btc-secondary-url'] && els['btc-secondary-url'].value === 'http://127.0.0.1:18276',
    els['btc-secondary-url'] && els['btc-secondary-url'].value);
  els['btn-btc-save-nodes'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  const stSecOn = await (await fetch('/api/state')).json();
  check('secondary toggle: the toggle saves back on',
    stSecOn.settings.secondaryEnabled === true, JSON.stringify(stSecOn.settings));
  // Re-test so the pills read OK again for the later sections.
  els['btn-btc-test-conn'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  check('secondary toggle: both pills read OK again after re-enabling + re-test',
    els['btc-primary-status'] && els['btc-primary-status'].textContent === 'OK'
    && els['btc-secondary-status'] && els['btc-secondary-status'].textContent === 'OK', '');
  check('secondary toggle: the readiness row shows the host name again after re-enabling',
    els['readiness-secondary'] && els['readiness-secondary'].textContent === '127.0.0.1:18276',
    els['readiness-secondary'] && els['readiness-secondary'].textContent);

  // --- 10e. RPC toggle per node ---
  // On shows the RPC fields instead of the mempool URL; Save sends them;
  // the password never comes back. No RPC node here, so no test is run.
  check('rpc toggle static: each node has an RPC switch and fields',
    ['primary', 'secondary'].every((n) => idx.indexOf('id="btc-' + n + '-rpc"') !== -1 && idx.indexOf('id="btc-' + n + '-rpc-fields"') !== -1), '');
  check('rpc toggle static: the secondary RPC row hides with the secondary fields',
    idx.indexOf('id="btc-secondary-fields"') < idx.indexOf('id="btc-secondary-rpc"'), '');
  check('rpc toggle: off by default, the URL box shows and the RPC fields are hidden',
    els['btc-primary-rpc'].checked === false && els['btc-primary-url'].style.display !== 'none'
    && els['btc-primary-rpc-fields'].style.display === 'none', '');
  els['btc-primary-rpc'].checked = true;
  fireChange(els['btc-primary-rpc']);
  check('rpc toggle: on hides the URL box and shows the RPC fields',
    els['btc-primary-url'].style.display === 'none' && els['btc-primary-rpc-fields'].style.display !== 'none', '');
  els['btc-primary-rpc-url'].value = '127.0.0.1:18299';
  els['btc-primary-rpc-user'].value = 'standby';
  els['btc-primary-rpc-password'].value = 'dom-secret';
  els['btn-btc-save-nodes'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  const stRpc = await (await fetch('/api/state')).json();
  check('rpc toggle: Save stores the RPC node, and the state never carries the password',
    stRpc.settings.primaryRpc && stRpc.settings.primaryRpc.enabled === true && stRpc.settings.primaryRpc.hasPassword === true
    && JSON.stringify(stRpc).indexOf('dom-secret') === -1, JSON.stringify(stRpc.settings.primaryRpc));
  check('rpc toggle: after the save the password box is empty and says a password is saved',
    els['btc-primary-rpc-password'].value === '' && /Saved/.test(els['btc-primary-rpc-password'].placeholder || ''),
    els['btc-primary-rpc-password'].placeholder);
  check('rpc toggle: the address reads back normalised',
    els['btc-primary-rpc-url'].value === 'http://127.0.0.1:18299', els['btc-primary-rpc-url'].value);
  check('rpc toggle: the node row names the RPC node',
    els['btc-primary'] && els['btc-primary'].textContent === '127.0.0.1:18299 \u00b7 RPC',
    els['btc-primary'] && els['btc-primary'].textContent);
  // With an RPC password saved, the unencrypted-backup notice says the file holds it.
  els['btn-backup-download'].click();
  els['backup-encrypt'].checked = false;
  fireChange(els['backup-encrypt']);
  check('rpc toggle: the unencrypted backup warns that it holds the RPC password',
    els['backup-rpc-warning'] && els['backup-rpc-warning'].style.display !== 'none', '');
  els['backup-encrypt'].checked = true;
  fireChange(els['backup-encrypt']);
  els['btn-backup-modal-cancel'].click();
  els['btc-primary-rpc'].checked = false;
  fireChange(els['btc-primary-rpc']);
  els['btn-btc-save-nodes'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  const stRpcOff = await (await fetch('/api/state')).json();
  check('rpc toggle: off saves back to the mempool node and forgets the login',
    stRpcOff.settings.primaryRpc.enabled === false && stRpcOff.settings.primaryRpc.user === ''
    && stRpcOff.settings.primaryRpc.hasPassword === false
    && els['btc-primary'].textContent === '127.0.0.1:18275', JSON.stringify(stRpcOff.settings.primaryRpc) + ' ' + els['btc-primary'].textContent);

  els['btn-backup-download'].click();
  els['backup-encrypt'].checked = false;
  fireChange(els['backup-encrypt']);
  check('rpc toggle: with no RPC password saved, the unencrypted backup has no RPC notice',
    els['backup-rpc-warning'] && els['backup-rpc-warning'].style.display === 'none', '');
  els['backup-encrypt'].checked = true;
  fireChange(els['backup-encrypt']);
  els['btn-backup-modal-cancel'].click();

  // --- 10f. show/hide on password boxes ---
  for (const id of ['btc-primary-rpc-password', 'login-password', 'backup-password', 'backup-password2', 'restore-password']) {
    check('password toggle: ' + id + ' has a show button', idx.indexOf('id="' + id + '-show"') !== -1, '');
  }
  els['btc-primary-rpc-password'].type = 'password';
  els['btc-primary-rpc-password-show'].click();
  check('password toggle: tapping shows the text',
    els['btc-primary-rpc-password'].type === 'text' && els['btc-primary-rpc-password-show'].title === 'Hide password',
    els['btc-primary-rpc-password'].type);
  els['btc-primary-rpc-password-show'].click();
  check('password toggle: tapping again hides it',
    els['btc-primary-rpc-password'].type === 'password' && els['btc-primary-rpc-password-show'].title === 'Show password',
    els['btc-primary-rpc-password'].type);
});
