// Token Launch Radar — dashboard logic (Akun 3, model akun3-odds-3).
//
// Renders window.RADAR (written by main.ts as data.js beside this page) with
// no network: search, category / chain / watchlist / min-TVL filters, sorting,
// a detail drawer per protocol, and the already-trading view. Deep-linkable
// for the screenshots: ?detail=<slug>, ?q=, ?category=, ?chain=,
// ?watchlist=1, ?min-tvl=, ?sort=, ?tab=live|method.
(function () {
  'use strict';

  var D = window.RADAR;
  if (!D || !Array.isArray(D.rows)) {
    document.getElementById('board-body').innerHTML =
      '<tr><td colspan="12">No radar data loaded.</td></tr>';
    return;
  }

  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(window.location.search);

  function money(n) {
    if (n === null || n === undefined) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + String(Math.round(n));
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    var s = (v >= 0 ? '+' : '') + (Math.round(v * 10) / 10) + '%';
    return s;
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function oddsClass(o) { return o >= 0.6 ? 'high' : o >= 0.4 ? 'mid' : 'low'; }

  // ---- header stats -------------------------------------------------------
  $('stat-counted').textContent = String(D.total_counted);
  $('stat-rows').textContent = String(D.board_size);
  $('stat-cal').textContent = String(D.calibration.n);
  $('stat-board').textContent = String(D.board_size);
  $('stat-watch').textContent = D.watchlist_size + ' / ' + D.watchlist_size;
  $('stat-total').textContent = money(D.total_implied_usd);
  $('stat-top').textContent = D.rows.length ? D.rows[0].name : '—';
  var aucTxt = D.odds_validation.heldout_auc.toFixed(3);
  var brierTxt = D.odds_validation.heldout_brier.toFixed(3);
  $('stat-auc').textContent = aucTxt;
  $('stat-brier').textContent = brierTxt;
  $('lede-auc').textContent = aucTxt;
  $('lede-brier').textContent = brierTxt;
  $('snapshot-meta').textContent =
    'Snapshot ' + D.as_of + ' · ' + D.source + ' · watchlist floor ' +
    money(D.floor_usd) + ' TVL · ' + D.total_counted + ' counted, ' +
    D.board_size + ' rows (' + D.watchlist_size + ' watchlist + ' +
    D.early_size + ' early), ' + D.launched_count + ' already trading · model ' +
    D.model_version + ' · size curve fitted on ' + D.calibration.n +
    ' launched peers (R² ' + D.calibration.r2.toFixed(3) + ')';
  // ---- method tab: validation + fitted formula ---------------------------
  var cal = D.calibration;
  var ov = D.odds_validation;
  $('validation-text').textContent =
    'Size curve: fitted on ' + cal.n + ' launched peers (log10(mcap/TVL) = ' +
    cal.intercept.toFixed(3) + ' + ' + cal.slope.toFixed(3) + ' × log10(TVL/$5M)' +
    (cal.degree === 2 ? ' + ' + cal.quad.toFixed(3) + ' × log10(TVL/$5M)²' : '') + ', R² ' +
    cal.r2.toFixed(3) + '). Held-out random 80/20: MAE ' + cal.heldout_mae_log10.toFixed(3) +
    ' in log10 (median-ratio baseline ' + cal.heldout_baseline_mae_log10.toFixed(3) +
    ', i.e. median factor ×' + cal.heldout_median_factor.toFixed(1) + ' vs ×' +
    cal.heldout_baseline_median_factor.toFixed(1) + '). Walk-forward (train listed before 2025-06-01, n=' +
    cal.walkforward_train_n + '; test after, n=' + cal.walkforward_test_n + '): MAE ' +
    cal.walkforward_mae_log10.toFixed(3) + ' vs baseline ' + cal.walkforward_baseline_mae_log10.toFixed(3) +
    ' (median factor ×' + cal.walkforward_median_factor.toFixed(1) + ' vs ×' +
    cal.walkforward_baseline_median_factor.toFixed(1) + ')' +
    '. Launch odds (n=' + ov.n + ' non-wrapped protocols): held-out AUC ' + aucTxt +
    ', Brier ' + brierTxt + '; walk-forward (train n=' + ov.walkforward_train_n + ', test n=' +
    ov.walkforward_test_n + '): AUC ' + ov.walkforward_auc.toFixed(3) + ', Brier ' +
    ov.walkforward_brier.toFixed(3) + '. Rank ranges: 10th–90th percentile over ' +
    D.bootstrap.replicates + ' seeded bootstrap refits of the size curve. These numbers are computed from the same sealed snapshot at build time — they are the model checking itself, not an external score.';
  $('formula-text').textContent =
    'implied value = TVL × size multiple × growth multiple × maturity multiple × launch odds\n\n' +
    'size multiple     10^(' + cal.intercept.toFixed(4) + ' + ' + cal.slope.toFixed(4) +
    ' × log10(TVL / $5M)' + (cal.degree === 2 ? ' + ' + cal.quad.toFixed(4) + ' × log10(TVL / $5M)²' : '') +
    '), fitted on ' + cal.n + ' launched peers, clamped to [0.08, 0.70]\n' +
    'growth multiple   1 + clamp(7-day TVL change, −50%, +100%) ÷ 100 × 0.6\n' +
    'maturity multiple 0.75 + 0.25 × min(days listed, 1095) ÷ 1095 (unknown age: 365 days)\n' +
    'launch odds       ensemble (average) of a fitted logistic regression and a seeded extra-trees forest\n' +
    '                  over 15 features: log TVL (+square+cube), age (+square), 7-day momentum, chain\n' +
    '                  breadth, leave-one-out chain launched-rate and category launched-share, name\n' +
    '                  shape and keywords, TVL and age ranks inside the category — trained on the\n' +
    '                  non-wrapped protocols, validated held-out and walk-forward (see above)';

  // ---- filter options -----------------------------------------------------
  function fillOptions(select, values) {
    values.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v; o.textContent = v;
      select.appendChild(o);
    });
  }
  var categories = [], chains = [];
  D.rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  categories.sort(); chains.sort();
  fillOptions($('category'), categories);
  fillOptions($('chain'), chains);

  // ---- tabs ---------------------------------------------------------------
  var tabButtons = Array.prototype.slice.call(document.querySelectorAll('.tabs button'));
  function showTab(name) {
    tabButtons.forEach(function (b) {
      var on = b.getAttribute('data-tab') === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ['board', 'live', 'method'].forEach(function (t) {
      $('tab-' + t).hidden = t !== name;
    });
  }
  tabButtons.forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });

  // ---- board: filter + sort + render --------------------------------------
  var state = {
    q: params.get('q') || '',
    category: params.get('category') || '',
    chain: params.get('chain') || '',
    minTvl: Number(params.get('min-tvl') || 0) || 0,
    watchlistOnly: params.get('watchlist') === '1',
    sort: params.get('sort') || 'rank',
  };
  $('q').value = state.q;
  $('category').value = state.category;
  $('chain').value = state.chain;
  $('min-tvl').value = String(state.minTvl);
  $('watchlist-only').checked = state.watchlistOnly;
  $('sort').value = state.sort;

  var SORTS = {
    rank: function (a, b) { return a.rank - b.rank; },
    implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    growth: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
    age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); },
    odds: function (a, b) { return b.launch_odds - a.launch_odds; },
    farm: function (a, b) { return b.farm_expected_usd_per_hour - a.farm_expected_usd_per_hour; },
  };

  function verdictClass(v) {
    return v === 'Strong' ? 'strong' : v === 'Worth it' ? 'worth' : v === 'Marginal' ? 'marginal' : 'skip';
  }
  function farmPerHour(r) {
    var v = r.farm_expected_usd_per_hour;
    return (v < 0 ? '−$' : '$') + Math.abs(v).toFixed(v >= 100 || v <= -100 ? 0 : 1) + '/h';
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.watchlistOnly && !r.watchlist) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    rows.sort(SORTS[state.sort] || SORTS.rank);
    return rows;
  }

  function rowHtml(r) {
    var g = r.change_7d;
    var gCls = g === null ? '' : g >= 0 ? 'up' : 'down';
    var age = r.age_days === null ? '—' : r.age_days + 'd';
    return '<tr data-slug="' + esc(r.slug) + '">' +
      '<td class="num">' + r.rank + '</td>' +
      '<td><strong>' + esc(r.name) + '</strong>' +
        (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '<br>' +
        '<span style="color:var(--muted);font-size:12px">' + esc(r.slug) + '</span></td>' +
      '<td>' + esc(r.category || '—') + '</td>' +
      '<td>' + esc(r.chains[0] || '—') + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num ' + gCls + '">' + pct(g) + '</td>' +
      '<td class="num">' + age + '</td>' +
      '<td class="num"><strong>' + money(r.implied_value_usd) + '</strong></td>' +
      '<td class="num">#' + r.rank_lo + '–#' + r.rank_hi + '</td>' +
      '<td class="num"><span class="odds ' + oddsClass(r.launch_odds) + '">' +
        Math.round(r.launch_odds * 100) + '%</span></td>' +
      '<td class="num">' + farmPerHour(r) + '</td>' +
      '<td><span class="verdict ' + verdictClass(r.farm_verdict) + '">' + esc(r.farm_verdict) + '</span></td>' +
      '</tr>';
  }

  var selectedSlug = null;
  function renderBoard() {
    var rows = filtered();
    $('board-body').innerHTML = rows.map(rowHtml).join('') ||
      '<tr><td colspan="12">No protocols match these filters.</td></tr>';
    $('count').textContent = rows.length + ' of ' + D.board_size +
      ' protocols · sorted by ' + ($('sort').selectedOptions[0] || {}).textContent;
    Array.prototype.forEach.call($('board-body').querySelectorAll('tr[data-slug]'), function (tr) {
      tr.classList.toggle('selected', tr.getAttribute('data-slug') === selectedSlug);
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
    });
  }

  ['q', 'category', 'chain', 'min-tvl', 'sort'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      state.q = $('q').value;
      state.category = $('category').value;
      state.chain = $('chain').value;
      state.minTvl = Number($('min-tvl').value) || 0;
      state.sort = $('sort').value;
      renderBoard();
    });
  });
  $('watchlist-only').addEventListener('change', function () {
    state.watchlistOnly = $('watchlist-only').checked;
    renderBoard();
  });

  // ---- detail drawer ------------------------------------------------------
  function bySlug(slug) {
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) return D.rows[i];
    return null;
  }
  function openDetail(slug) {
    var r = bySlug(slug);
    if (!r) return;
    selectedSlug = slug;
    renderBoard();
    var base = r.tvl_usd * r.size_multiple;
    $('drawer-body').innerHTML =
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="sub">Rank #' + r.rank + ' · ' + esc(r.slug) + ' · ' +
        esc(r.category || 'no category') + ' · ' + esc(r.chains.join(', ')) +
        (r.watchlist ? ' · WATCHLIST' : '') + '</p>' +
      '<h3>Implied value: ' + money(r.implied_value_usd) + '</h3>' +
      '<p>The snapshot records no token for this protocol. The value below is this entry\u2019s own claim, from the snapshot\u2019s figures alone.</p>' +
      '<p>Bootstrap rank range (10th–90th percentile over ' + D.bootstrap.replicates +
      ' refits of the size curve): <strong>#' + r.rank_lo + '–#' + r.rank_hi + '</strong>.</p>' +
      '<table class="breakdown"><tbody>' +
      '<tr><td>TVL</td><td>' + money(r.tvl_usd) + '</td></tr>' +
      '<tr><td>× size multiple (log-tiered)</td><td>' + r.size_multiple.toFixed(2) + ' → ' + money(base) + '</td></tr>' +
      '<tr><td>× growth multiple (7-day ' + pct(r.change_7d) + ')</td><td>' + r.growth_multiplier.toFixed(2) + '</td></tr>' +
      '<tr><td>× maturity multiple (' + (r.age_days === null ? 'age unknown' : r.age_days + ' days listed') + ')</td><td>' + r.maturity_multiplier.toFixed(2) + '</td></tr>' +
      '<tr><td>× launch odds</td><td>' + Math.round(r.launch_odds * 100) + '%</td></tr>' +
      '<tr><td><strong>Implied launch value</strong></td><td><strong>' + money(r.implied_value_usd) + '</strong></td></tr>' +
      '</tbody></table>' +
      '<h3>Farm economics</h3>' +
      '<dl class="econ">' +
      '<div><dt>Capital to farm</dt><dd>$' + r.farm_capital_usd + '</dd></div>' +
      '<div><dt>Hold at least</dt><dd>' + r.farm_hold_days + ' days</dd></div>' +
      '<div><dt>Setup gas ≈</dt><dd>$' + (r.farm_capital_usd >= 200 ? 8 : 4) + '</dd></div>' +
      '<div><dt>Weekly gas ≈</dt><dd>$2</dd></div>' +
      '<div><dt>Farm time</dt><dd>' + r.farm_hours + ' h</dd></div>' +
      '<div><dt>Farm cost</dt><dd>$' + r.farm_cost_usd + '</dd></div>' +
      '<div><dt>Expected $/hour</dt><dd>' + farmPerHour(r) + '</dd></div>' +
      '<div><dt>Verdict</dt><dd><span class="verdict ' + verdictClass(r.farm_verdict) + '">' + esc(r.farm_verdict) + '</span></dd></div>' +
      '</dl>' +
      '<p>Farmer pool at a 5% launch allocation: <strong>' + money(r.farmer_pool_5pct_usd) +
      '</strong> — a scenario, not a promise, and never a prediction of whether or when a token is issued. ' +
      'The verdict prices the plan at a stated 1,000-farmer split of that pool, weighted by launch odds, minus gas, per hour of farm time — a way to compare rows, not a promise of earnings.</p>' +
      '<h3>Farm plan</h3>' +
      '<ol class="steps">' + r.farm_steps.map(function (s) {
        return '<li>' + esc(s) + '</li>';
      }).join('') + '</ol>' +
      '<p class="note">Listed ' + (r.listed_at || 'on an unknown date') + ' · 7-day TVL change ' +
      pct(r.change_7d) + ' · snapshot ' + esc(D.as_of) + '. “Records no token” is what the snapshot says — it is not proof the protocol has none.</p>';
    $('drawer').hidden = false;
  }
  $('drawer-close').addEventListener('click', function () {
    $('drawer').hidden = true;
    selectedSlug = null;
    renderBoard();
  });

  // ---- already-trading view -----------------------------------------------
  $('live-body').innerHTML = D.live.map(function (p) {
    var g = p.change_7d;
    var gCls = g === null ? '' : g >= 0 ? 'up' : 'down';
    return '<tr><td><strong>' + esc(p.name) + '</strong></td>' +
      '<td>' + esc(p.category || '—') + '</td>' +
      '<td>' + esc(p.chains.slice(0, 2).join(', ')) + '</td>' +
      '<td class="num">' + money(p.tvl_usd) + '</td>' +
      '<td class="num">' + money(p.mcap_usd) + '</td>' +
      '<td class="num ' + gCls + '">' + pct(g) + '</td></tr>';
  }).join('');

  // ---- initial state ------------------------------------------------------
  renderBoard();
  if (params.get('tab') === 'live' || params.get('tab') === 'method') showTab(params.get('tab'));
  var detail = params.get('detail');
  if (detail) openDetail(detail);
})();
