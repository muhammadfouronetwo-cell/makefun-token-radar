// Token Launch Radar dashboard. Reads window.RADAR (written by main.ts from
// the same board as board.json) and renders the board, filters and detail
// view. No network: every figure on the page comes from that one data file.
(function () {
  var R = window.RADAR;
  var rows = R.rows.slice();
  var state = { q: '', cat: '', chain: '', conf: '', sort: 'rank', watchOnly: false, limit: 40, selected: null };

  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function pct(x) {
    if (x === null || x === undefined) return '—';
    var cls = x >= 0 ? 'up' : 'down';
    return '<span class="' + cls + '">' + (x >= 0 ? '+' : '') + x.toFixed(1) + '%</span>';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  document.getElementById('snapshotMeta').textContent =
    'Snapshot as of ' + R.as_of + ' · ' + R.source + ' · watchlist floor ' + money(R.floor_usd) + ' TVL';

  var totalImplied = rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
  var high = rows.filter(function (r) { return r.confidence === 'High'; }).length;
  document.getElementById('stats').innerHTML =
    '<div class="stat"><b>' + R.counts.protocols + '</b><span>protocols in the snapshot</span></div>' +
    '<div class="stat"><b>' + R.counts.tokenless + '</b><span>pre-token protocols found</span></div>' +
    '<div class="stat"><b>' + R.counts.board + '</b><span>rows on this board (all ' + R.counts.watchlist + ' watchlist protocols included)</span></div>' +
    '<div class="stat"><b>' + money(totalImplied) + '</b><span>combined implied launch value</span></div>' +
    '<div class="stat"><b>' + high + '</b><span>high-confidence rows (TVL ≥ $50M, 6+ months tokenless)</span></div>' +
    '<div class="stat"><b>' + R.global_multiple.toFixed(2) + '×</b><span>global median mcap/TVL of traded tokens</span></div>';

  var mult = document.getElementById('multiples');
  mult.innerHTML = Object.keys(R.multiples).sort().map(function (k) {
    return '<span class="chip">' + esc(k) + ' <b>' + R.multiples[k].toFixed(2) + '×</b></span>';
  }).join('');

  var cats = Array.from(new Set(rows.map(function (r) { return r.category; }))).sort();
  var chains = Array.from(new Set(rows.flatMap(function (r) { return r.chains; }))).sort();
  document.getElementById('cat').innerHTML = '<option value="">All categories</option>' +
    cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  document.getElementById('chain').innerHTML = '<option value="">All chains</option>' +
    chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

  function filtered() {
    var out = rows.filter(function (r) {
      if (state.q && r.name.toLowerCase().indexOf(state.q) < 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.conf && r.confidence !== state.conf) return false;
      if (state.watchOnly && !r.on_watchlist) return false;
      return true;
    });
    if (state.sort === 'tvl') out.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    else if (state.sort === 'growth') out.sort(function (a, b) { return (b.change_7d || -999) - (a.change_7d || -999); });
    else if (state.sort === 'age') out.sort(function (a, b) { return b.age_days - a.age_days; });
    else out.sort(function (a, b) { return a.rank - b.rank; });
    return out;
  }

  function renderRows() {
    var list = filtered();
    document.getElementById('shown').textContent = list.length + ' of ' + rows.length + ' protocols shown';
    var html = list.slice(0, state.limit).map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td>' + r.rank + '</td>' +
        '<td class="name">' + esc(r.name) + (r.on_watchlist ? '<span class="badge">watchlist</span>' : '') + '</td>' +
        '<td>' + esc(r.category) + '</td>' +
        '<td class="num">' + money(r.implied_value_usd) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + r.multiple.toFixed(2) + '×</td>' +
        '<td class="conf-' + r.confidence + '">' + r.confidence + '</td>' +
        '<td class="num">' + money(r.farm_capital_usd) + '</td></tr>';
    }).join('');
    document.getElementById('rows').innerHTML = html || '<tr><td colspan="9">No protocol matches these filters.</td></tr>';
    document.getElementById('more').style.display = list.length > state.limit ? '' : 'none';
    Array.prototype.forEach.call(document.querySelectorAll('#rows tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { select(tr.getAttribute('data-slug')); });
    });
  }

  function bar(label, value, max, display) {
    var w = Math.max(2, Math.min(100, (value / max) * 100));
    return '<div class="fact"><span>' + label + '</span><b>' + display + '</b></div>' +
      '<div class="bar"><i style="width:' + w + '%"></i></div>';
  }

  function select(slug) {
    state.selected = slug;
    var r = rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    var maxImplied = rows[0].implied_value_usd;
    var html = '<h2>#' + r.rank + ' · ' + esc(r.name) + '</h2>' +
      '<div class="meta">' + esc(r.category) + ' · ' + esc(r.chains.join(', ')) +
      (r.on_watchlist ? ' · on the snapshot watchlist' : ' · below the watchlist floor, found by the radar') + '</div>' +
      bar('Implied launch value', r.implied_value_usd, maxImplied, money(r.implied_value_usd)) +
      bar('TVL', r.tvl_usd, rows.reduce(function (a, x) { return Math.max(a, x.tvl_usd); }, 0), money(r.tvl_usd)) +
      '<div class="fact"><span>Category multiple (median mcap/TVL of traded peers)</span><b>' + r.multiple.toFixed(2) + '×</b></div>' +
      '<div class="fact"><span>Momentum factor (7-day TVL ' + (r.change_7d === null ? 'n/a' : r.change_7d.toFixed(1) + '%') + ')</span><b>' + r.momentum.toFixed(2) + '×</b></div>' +
      '<div class="fact"><span>Maturity factor (' + r.age_days + ' days tracked, no token)</span><b>' + r.maturity.toFixed(2) + '×</b></div>' +
      '<div class="fact"><span>Confidence</span><b class="conf-' + r.confidence + '">' + r.confidence + '</b></div>' +
      '<div class="planbox"><b>Farm plan</b> — about ' + money(r.farm_capital_usd) + ' of working capital over ' + esc(r.farm_weeks) + '. Capital stays yours; the cost is fees, gas and time.' +
      '<ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
    document.getElementById('detail').innerHTML = html;
    renderRows();
  }

  document.getElementById('tradingRows').innerHTML = R.trading.map(function (t) {
    return '<tr><td class="name">' + esc(t.name) + '</td><td>' + esc(t.category) + '</td>' +
      '<td class="num">' + money(t.tvl_usd) + '</td><td class="num">' + money(t.mcap_usd) + '</td>' +
      '<td class="num">' + t.ratio.toFixed(2) + '×</td></tr>';
  }).join('');

  function bind(id, key, isCheck) {
    document.getElementById(id).addEventListener('input', function (e) {
      state[key] = isCheck ? e.target.checked : e.target.value.toLowerCase ? (key === 'q' ? e.target.value.toLowerCase() : e.target.value) : e.target.value;
      state.limit = 40;
      renderRows();
    });
  }
  bind('q', 'q'); bind('cat', 'cat'); bind('chain', 'chain'); bind('conf', 'conf'); bind('sort', 'sort'); bind('watchOnly', 'watchOnly', true);
  document.getElementById('more').addEventListener('click', function () { state.limit += 40; renderRows(); });

  // Deep links used by the screenshots: #detail=<slug>, #cat=<category>, #watch=1
  var hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (hash.get('cat')) { state.cat = hash.get('cat'); document.getElementById('cat').value = state.cat; }
  if (hash.get('watch')) { state.watchOnly = true; document.getElementById('watchOnly').checked = true; }
  renderRows();
  select(hash.get('detail') || rows[0].slug);
})();
