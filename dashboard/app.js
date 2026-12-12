// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, a filterable table, a per-protocol detail view with both models' own inputs and
// the protocol's farm plan, and the fitted models themselves. No network: every byte it shows is in
// data.js.
//
// Two models, both fitted from the snapshot at run time and recomputed here from the same rounded
// coefficients board.json was scored with, so the page's arithmetic and the board's data are
// visibly the same: impliedOf(row) must equal row.implied_value_usd and oddsOf(row) must equal
// row.launch_odds. The detail view says so, and says when it does not.
//
//   implied = round(exp(intercept + slope x ln(TVL) + chain_coef x ln(1 + chains))
//                   x category_factor x growth_mult x maturity_mult)
//   odds    = logistic(coef . [1, ln(TVL/$1M), ln(1 + age), growth, ln(1 + chains),
//                              log-odds of the category's live-token rate])
//   expected value = odds x implied
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    watchlistOnly: false,
    tab: 'pre-token',
    sort: 'implied',
    dir: -1,
    selected: null,
  };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtOdds(o) {
    return Math.round(o * 100) + '%';
  }

  // The value model, exactly as main.ts scores it: a Huber-robust size curve over the snapshot's
  // live-token peers, a shrunk category peer factor, and small growth and maturity nudges.
  function impliedOf(row, model) {
    var growth = Math.min(
      model.growth_cap,
      Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d),
    );
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity =
      model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var base = Math.exp(
      model.intercept + model.slope * Math.log(Math.max(row.tvl_usd, 1)) + model.chain_coef * Math.log1p((row.chains || []).length),
    );
    var factor = model.category_factors[row.category || 'Other'];
    if (factor === undefined) factor = 1;
    return Math.max(1, Math.round(base * factor * growthMult * maturity));
  }

  // The launch-odds model, exactly as main.ts scores it: a ridge logistic regression separating the
  // snapshot's live-token protocols from its pre-token ones.
  function oddsOf(row, odds, model) {
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var growth =
      Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d)) / 100;
    var rate = odds.category_live_rate[row.category || 'Other'];
    if (rate === undefined) rate = odds.base_live_rate;
    var clamped = Math.min(0.98, Math.max(0.02, rate));
    var x = [
      1,
      Math.log(Math.max(row.tvl_usd, 1) / 1000000),
      Math.log1p(Math.max(age, 0)),
      growth,
      Math.log1p((row.chains || []).length),
      Math.log(clamped / (1 - clamped)),
    ];
    var z = 0;
    for (var i = 0; i < x.length; i++) z += odds.coef[i] * x[i];
    return Math.round((1 / (1 + Math.exp(-z))) * 10000) / 10000;
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('w') === '1') state.watchlistOnly = true;
    if (params.get('tab') === 'live') state.tab = 'live';
    if (params.get('sort')) state.sort = params.get('sort');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlistOnly) params.set('w', '1');
    if (state.tab === 'live') params.set('tab', 'live');
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; }
      else if (key === 'ev') { av = a.expected_value_usd; bv = b.expected_value_usd; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'DefiLlama protocol index'),
        el('span', null, el('b', { text: DATA.model_version }), ' model')
      )
    );
  }

  function lede() {
    var byEv = DATA.rows.slice().sort(function (a, b) { return a.ev_rank - b.ev_rank; }).slice(0, 3);
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.board_size + ' pre-token protocols, ranked by fitted implied value' }),
        el('p', null,
          'The watchlist is the floor: all ', el('b', { text: String(DATA.watchlist_size) }),
          ' protocols with at least ', el('b', { text: '$' + Math.round(DATA.floor_usd / 1e6) + 'M' }),
          ' of TVL and no token on record. The radar adds ', el('b', { text: String(DATA.early_size) }),
          ' rankable pre-token protocols below that floor and flags ', el('b', { text: String(DATA.above_floor_size) }),
          ' above it that the watchlist rule left out. Two fitted models score every row: ',
          el('b', { text: 'implied value' }), ', what a token would be worth priced like its live-token peers, and ',
          el('b', { text: 'launch odds' }), ', how likely a protocol like this is to have a token at all. ',
          'Expected value is the two multiplied. Neither is a promise.'
        ),
        el('div', { class: 'spot' }, byEv.map(function (r) {
          return el('div', { class: 'spot-card' },
            el('span', { text: 'Expected value #' + r.ev_rank + ' · implied #' + r.rank }),
            el('b', { text: r.name }),
            el('i', { text: fmtUsd(r.expected_value_usd) + ' expected · ' + fmtUsd(r.implied_value_usd) + ' implied · ' + fmtOdds(r.launch_odds) + ' odds' })
          );
        }))
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Above floor, not watchlist' }), el('b', { text: String(DATA.above_floor_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Value model held-out error' }), el('b', { text: DATA.heldout.fitted_median_abs_log_err + ' vs ' + DATA.heldout.baseline_median_abs_log_err + ' flat' })),
        el('div', { class: 'fact' }, el('span', { text: 'Launch-odds held-out AUC' }), el('b', { text: String(DATA.odds.heldout_auc) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chainCounts = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCounts[c] = (chainCounts[c] || 0) + 1; }); });
    var chains = Object.keys(chainCounts).filter(function (c) { return chainCounts[c] >= 3; }).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c + ' (' + chainCounts[c] + ')', selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var watch = el('input', { type: 'checkbox', id: 'watchlist-only', checked: state.watchlistOnly ? 'checked' : null, 'aria-label': 'Watchlist only' });
    watch.addEventListener('change', function () { state.watchlistOnly = watch.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    // One-click starting points for a reader who does not yet know the board: each preset is
    // only a combination of the same search/filter/sort state the controls below expose, so
    // the URL hash still describes exactly what is on screen.
    var presets = [
      ['Top expected value', function () { state.sort = 'ev'; state.dir = -1; state.category = 'all'; state.watchlistOnly = false; }],
      ['Watchlist only', function () { state.watchlistOnly = true; state.sort = 'implied'; state.dir = -1; }],
      ['RWA', function () { state.category = 'RWA'; state.watchlistOnly = false; }],
      ['Derivatives', function () { state.category = 'Derivatives'; state.watchlistOnly = false; }],
      ['Reset', function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; state.sort = 'implied'; state.dir = -1; }],
    ];
    var presetRow = el('div', { class: 'presets', 'aria-label': 'Board presets' },
      el('span', { class: 'sub', text: 'Start:' }),
      presets.map(function (p) {
        return el('button', { type: 'button', class: 'chip', text: p[0], onclick: function () { p[1](); writeHash(); render(); } });
      }),
      el('button', { type: 'button', class: 'chip', text: 'Export CSV', onclick: exportCsv })
    );
    return el('div', null, presetRow, el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('label', { class: 'check', for: 'watchlist-only' }, watch, 'Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    ));
  }

  // The filtered board as a spreadsheet file, built in the page from the same rows on screen:
  // a reader farming from this radar keeps their shortlist next to their farm log.
  function exportCsv() {
    var head = ['rank', 'name', 'slug', 'category', 'chains', 'tvl_usd', 'change_7d', 'age_days', 'implied_value_usd', 'launch_odds', 'expected_value_usd', 'ev_rank', 'rank_low', 'rank_high', 'watchlist', 'above_floor'];
    function cell(v) {
      var s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var lines = [head.join(',')].concat(sortedRows(rows()).map(function (r) {
      return [r.rank, r.name, r.slug, r.category || 'Other', (r.chains || []).join(';'), r.tvl_usd, r.change_7d, r.age_days,
        r.implied_value_usd, r.launch_odds, r.expected_value_usd, r.ev_rank, r.rank_low, r.rank_high, r.watchlist, r.above_floor].map(cell).join(',');
    }));
    var blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv' });
    var a = el('a', { href: URL.createObjectURL(blob), download: 'token-radar-board.csv' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } writeHash(); render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('div', { class: 'rowline' },
            el('b', { text: r.name }),
            r.watchlist ? el('span', { class: 'badge', text: 'Watchlist' }) : null,
            r.above_floor ? el('span', { class: 'badge warn', text: 'Above floor' }) : null
          ),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar odds', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.round(r.launch_odds * 100) + '%' })),
          el('span', { class: 'num', text: fmtOdds(r.launch_odds) })
        )),
        el('td', { class: 'num ev', text: fmtUsd(r.expected_value_usd) }),
        el('td', { class: 'num sub', text: '#' + r.rank_low + '–' + r.rank_high })
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Odds is the fitted chance a token exists; expected value is odds x implied; the last column is the rank range across ' + DATA.bootstrap_reps + ' bootstrap refits. Select a row for its models and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            sortHeader('odds', 'Launch odds'),
            sortHeader('ev', 'Expected value'),
            el('th', { scope: 'col', text: 'Rank range' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.tvl_usd > 0 && r.mcap_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a' }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and they are the peers both models are fitted on.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  // A scatter of the board itself: ln(TVL) against ln(implied value), watchlist rows marked. The
  // slope of the cloud is the fitted size curve made visible; rows off the cloud are where the
  // category factor, growth and maturity moved them. Built as markup, no network, no library.
  function scatter() {
    var w = 640, h = 260, pad = 34;
    var xs = DATA.rows.map(function (r) { return Math.log(r.tvl_usd); });
    var ys = DATA.rows.map(function (r) { return Math.log(r.implied_value_usd); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
    var parts = ['<svg viewBox="0 0 ' + w + ' ' + h + '" class="scatter" role="img" aria-label="Scatter of TVL against implied value for every board row">'];
    parts.push('<line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - 8) + '" y2="' + (h - pad) + '" class="axis"/>');
    parts.push('<line x1="' + pad + '" y1="8" x2="' + pad + '" y2="' + (h - pad) + '" class="axis"/>');
    DATA.rows.forEach(function (r, i) {
      var cx = pad + ((xs[i] - x0) / (x1 - x0)) * (w - pad - 14);
      var cy = h - pad - ((ys[i] - y0) / (y1 - y0)) * (h - pad - 14);
      var cls = r.watchlist ? 'dot watch' : r.above_floor ? 'dot above' : 'dot';
      parts.push(
        '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (r.watchlist ? 4 : 2.6) + '" class="' + cls + '">' +
        '<title>#' + r.rank + ' ' + esc(r.name) + ': ' + fmtUsd(r.tvl_usd) + ' TVL, ' + fmtUsd(r.implied_value_usd) +
        ' implied, ' + fmtOdds(r.launch_odds) + ' odds</title></circle>'
      );
    });
    parts.push('</svg>');
    var wrap = el('div');
    wrap.innerHTML = parts.join('');
    return el('figure', { class: 'chart' }, wrap,
      el('figcaption', { class: 'sub', text: 'Every board row: TVL (log scale) against implied value (log scale). Large dots are the watchlist; red dots are above the floor but not on it; the cloud\u2019s slope below 1 is the fitted size curve \u2014 giants trade at a smaller multiple of TVL than small protocols.' }));
  }

  function modelPanel() {
    var m = DATA.model;
    var o = DATA.odds;
    var h = DATA.heldout;
    var peers = Object.keys(m.category_factors).map(function (c) {
      return { category: c, factor: m.category_factors[c], n: m.category_peer_n[c] || 0, rate: o.category_live_rate[c] };
    }).sort(function (a, b) { return b.n - a.n || (a.category < b.category ? -1 : 1); }).slice(0, 8);
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How the two models are fitted' }),
      el('p', { class: 'sub', text: 'One function scores every row, and both models are fitted from this snapshot, not chosen by hand. No protocol name is special-cased, and no row is hand-picked.' }),
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'formula' },
        'implied = round( exp(' + m.intercept + ' + ' + m.slope + ' x ln(tvl_usd) + ' + m.chain_coef + ' x ln(1 + chains)) x category_factor x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )'
      ),
      el('p', { class: 'sub', text: 'The size curve is a Huber-robust regression of ln(market cap) on ln(TVL) and chain count over the snapshot\u2019s ' + m.n_fit + ' live-token protocols (CEX excluded): the wild outliers that drag a plain least-squares fit are down-weighted instead of obeyed. Its slope of ' + m.slope + ' says big protocols trade at a much smaller multiple of TVL than small ones, so a flat multiple would overvalue the giants. Each category\u2019s factor is the median of its live peers\u2019 market cap against the curve, shrunk toward 1 with weight n / (n + 8) and clamped to [0.6, 1.8]; log-space shrinkage was re-tested against it on the held-out folds below and lost on median error, so the linear shrink stayed and both are scored in the table. A category with no live peer gets 1. Growth and maturity are small nudges on purpose: fitted on the live peers, seven-day growth carries almost no signal about market cap, so it may tilt a value but never drive it. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days.' }),
      scatter(),
      el('h3', { text: 'Held out, not fitted' }),
      el('p', { class: 'sub', text: 'A deterministic 5-fold check over the same ' + h.n_fit + ' live-token protocols (folds by slug order, each fold refitted on the other four fifths) scores the value core against simpler cores. Log error is the honest unit here: 1.0 means the prediction is off by a factor of e.' }),
      el('table', { class: 'peers' },
        el('caption', { class: 'sub', text: 'Held-out absolute log error by model core; lower is better.' }),
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Model core' }),
          el('th', { scope: 'col', class: 'num', text: 'Median' }),
          el('th', { scope: 'col', class: 'num', text: 'Mean' })
        )),
        el('tbody', null, h.candidates.map(function (c) {
          return el('tr', null,
            el('td', { text: c.name }),
            el('td', { class: 'num', text: String(c.median_abs_log_err) }),
            el('td', { class: 'num', text: String(c.mean_abs_log_err) })
          );
        }))
      ),
      el('h3', { text: 'Launch odds' }),
      el('p', { class: 'sub', text: 'A ridge logistic regression separates the snapshot\u2019s live-token protocols from its pre-token ones (' + o.n_fit + ' protocols, CEX excluded) on size, age, seven-day growth, chain spread and the category\u2019s own live-token rate. Held out the same way, it ranks a random live-token protocol above a random pre-token one with AUC ' + o.heldout_auc + ' (0.5 is a coin flip). Expected value \u2014 odds x implied \u2014 is shown for every row and can be sorted on, because the biggest implied value with poor odds is not the best farm. The category table below shows both models\u2019 category evidence side by side: how its live peers price against the curve, and how often its protocols have a token at all.' }),
      el('table', { class: 'peers' },
        el('caption', { class: 'sub', text: 'Category evidence: the largest live-peer groups first.' }),
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Category' }),
          el('th', { scope: 'col', class: 'num', text: 'Live peers' }),
          el('th', { scope: 'col', class: 'num', text: 'Peer factor' }),
          el('th', { scope: 'col', class: 'num', text: 'Live-token rate' })
        )),
        el('tbody', null, peers.map(function (p) {
          return el('tr', null,
            el('td', { text: p.category }),
            el('td', { class: 'num', text: String(p.n) }),
            el('td', { class: 'num', text: String(p.factor) }),
            el('td', { class: 'num', text: p.rate === undefined ? 'n/a' : fmtOdds(p.rate) })
          );
        }))
      ),
      el('p', { class: 'sub', text: 'Rank ranges by bootstrap: the curve and the peer factors are refitted on ' + DATA.bootstrap_reps + ' resamples (drawn with replacement, seeded) of the live-token peers, and every row is rescored under each refit. A row\u2019s rank range is its 10th-to-90th percentile across those refits: a narrow range holds its place whatever the peer sample, a wide one says the peers do not pin it down.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function nearestPeers(row) {
    var same = DATA.peers.filter(function (p) { return (p.category || 'Other') === (row.category || 'Other'); });
    var pool = same.length >= 3 ? same : DATA.peers;
    return pool.slice().sort(function (a, b) {
      return Math.abs(Math.log(a.tvl_usd / row.tvl_usd)) - Math.abs(Math.log(b.tvl_usd / row.tvl_usd));
    }).slice(0, 3);
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var recomputed = impliedOf(row, DATA.model);
    var recomputedOdds = oddsOf(row, DATA.odds, DATA.model);
    var peers = nearestPeers(row);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' · Expected value #' + row.ev_rank + (row.watchlist ? ' · Watchlist' : row.above_floor ? ' · Above floor, not watchlist' : ' · Early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value and launch odds' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Size-curve base' }), el('b', { class: 'num', text: fmtUsd(row.size_base_usd) })),
        el('div', null, el('span', { text: 'Category peer factor' }), el('b', { class: 'num', text: 'x ' + row.category_factor })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: 'x ' + row.growth_multiplier })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: 'x ' + row.maturity_multiplier })),
        el('div', null, el('span', { text: 'Rank across ' + DATA.bootstrap_reps + ' bootstrap refits' }), el('b', { class: 'num', text: '#' + row.rank_low + ' – #' + row.rank_high })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value if a token launches' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        el('div', null, el('span', { text: 'Launch odds (fitted)' }), el('b', { class: 'num', text: fmtOdds(row.launch_odds) })),
        el('div', { class: 'total' }, el('span', { text: 'Expected value (odds x implied)' }), el('b', { class: 'num', text: fmtUsd(row.expected_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same functions score every protocol. The page recomputes this row as ' + fmtUsd(recomputed) + ' implied and ' + fmtOdds(recomputedOdds) + ' odds' + (recomputed === row.implied_value_usd && recomputedOdds === row.launch_odds ? ', the same numbers board.json carries.' : ', which differ from the board: the data would be stale.') + ' These are estimates, not a price or a launch date: implied value says what the token would be worth priced like its live-token peers, and odds says how often protocols like this one turn out to have a token in this snapshot.' }),
      el('h3', { text: 'How much the estimate moves' }),
      el('p', { class: 'sub', text: 'The same model, one input changed at a time, recomputed in this page. A value that survives these is a sturdier farm than one that needs every input to stay kind; the bootstrap rank range above says the same thing across peer samples.' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL 20% lower' }), el('b', { class: 'num', text: fmtUsd(impliedOf(Object.assign({}, row, { tvl_usd: Math.round(row.tvl_usd * 0.8) }), DATA.model)) })),
        el('div', null, el('span', { text: 'TVL 20% higher' }), el('b', { class: 'num', text: fmtUsd(impliedOf(Object.assign({}, row, { tvl_usd: Math.round(row.tvl_usd * 1.2) }), DATA.model)) })),
        el('div', null, el('span', { text: 'Seven-day growth flat (0%)' }), el('b', { class: 'num', text: fmtUsd(impliedOf(Object.assign({}, row, { change_7d: 0 }), DATA.model)) })),
        el('div', null, el('span', { text: 'No category factor (x 1)' }), el('b', { class: 'num', text: fmtUsd(Math.round(row.implied_value_usd / row.category_factor)) })),
        el('div', null, el('span', { text: 'Category evidence behind the factor' }), el('b', { class: 'num', text: (DATA.model.category_peer_n[row.category || 'Other'] || 0) + ' live peers' }))
      ),
      el('h3', { text: 'Nearest live-token peers by TVL' }),
      el('table', { class: 'peers' },
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Peer' }),
          el('th', { scope: 'col', class: 'num', text: 'TVL' }),
          el('th', { scope: 'col', class: 'num', text: 'Market cap' }),
          el('th', { scope: 'col', class: 'num', text: 'Mcap / TVL' })
        )),
        el('tbody', null, peers.map(function (p) {
          return el('tr', null,
            el('td', { text: p.name + ' (' + (p.category || 'Other') + ')' }),
            el('td', { class: 'num', text: fmtUsd(p.tvl_usd) }),
            el('td', { class: 'num', text: fmtUsd(p.mcap_usd) }),
            el('td', { class: 'num', text: (p.mcap_usd / p.tvl_usd).toFixed(2) + 'x' })
          );
        }))
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('p', { class: 'sub', text: 'Eight steps, derived from this protocol\u2019s own record: its category sets the action, its TVL and launch odds set the capital, its age sets the hold, its chains set the gas and the second-network step. The last step totals the budget. The same text is what board.json carries for this row.' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    // The dark hero band carries the claim and the evidence for it; the board below stays a
    // light, dense table a reader can scan. One deliberate contrast, not a theme toggle.
    var hero = el('div', { class: 'hero' });
    hero.appendChild(header());
    hero.appendChild(lede());
    shell.appendChild(hero);
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    shell.appendChild(el('footer', { class: 'foot' },
      el('span', { text: 'Source: DefiLlama protocol index, snapshot ' + DATA.as_of + '. A protocol is shown as pre-token when its record carries no token; that is what the record says, not proof it has none.' }),
      el('span', { text: 'Implied values and launch odds are this entry\u2019s models, fitted from the snapshot\u2019s own protocols. They are not a price, a prediction of a launch, or financial advice. Farm plans spend real capital at real risk; size them accordingly.' })
    ));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
    // '/' jumps to search from anywhere on the board, the way a reader expects.
    if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
      var q = document.getElementById('q');
      if (q) { e.preventDefault(); q.focus(); q.select(); }
    }
  });
})();
