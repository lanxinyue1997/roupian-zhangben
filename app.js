/*
 * app.js —— 页面上的按钮点了之后做什么
 * 算钱交给 calc.js，存数据交给 store.js，这里只管“显示”和“响应点击”。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, I = window.Icons;
  S.load();

  var SESSION_NAME = { am: '早市', pm: '晚市' };
  // 采购分类：[编号, 名字, 图标]
  var PURCHASE_CATS = [
    ['meat', '肉', 'meat'], ['noodle', '粉面', 'noodle'], ['gas', '燃气', 'fire'],
    ['seasoning', '调料', 'salt'], ['pack', '打包盒', 'box'], ['other', '其他', 'pen']
  ];
  var CHEERS = ['今天辛苦了，再卖的都是额外的', '今天这锅汤没白熬', '太厉害了，收摊前再冲一把'];

  var state = {
    page: 'today',
    session: new Date().getHours() < 14 ? 'am' : 'pm',
    lastGoalReached: null,
    openSales: false,      // “今天卖的”有没有展开
    openBuys: false,       // “今天买的”有没有展开
    calc: { skuId: null, fixedMode: null, n: 40 }
  };

  // ---------- 小工具 ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hhmm(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function yuan(fen) { return (fen < 0 ? '-¥' + C.fmt(-fen) : '¥' + C.fmt(fen)); }
  function settings() { return S.get().settings; }
  function yuanInput(fen) { return fen ? C.fmt(fen) : ''; }
  function skusOf(mode) {
    var out = [];
    settings().products.forEach(function (p) {
      if (p.mode === mode) p.skus.forEach(function (s) { out.push({ product: p, sku: s }); });
    });
    return out;
  }
  function label(p, s) { return C.skuLabel(p, s); }

  // 底部小提示：出现 → 停一会儿 → 自动淡出
  var toastTimer;
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, ms || 1800);
  }
  function hideToast() { $('toast').classList.remove('show'); }

  // ---------- 单份成本：全 App 统一用账本实测 ----------
  var TIP_SHORT = '经营时间不足，成本仅预估。要至少 3 天营业、并且记了采购，算出来的成本才准，记得越久越准。';
  var TIP_NODATA = '还没有卖出和采购记录，成本暂时按 0 算，利润会偏高。记几天账就有了。';

  /** 最近 N 天（计算器里可以改）的实测成本；这段时间没卖过的规格用全部历史；再没有就按 0 */
  function costInfo() {
    var st = settings(), n = st.costWindowDays, recs = S.get().records;
    var m = C.measuredCosts(recs, st, n ? C.dateMinus(today(), n - 1) : '0000-00-00', today());
    var all = n ? C.measuredCosts(recs, st, '0000-00-00', today()) : m;
    var bySku = {}, known = {};
    st.products.forEach(function (p) {
      p.skus.forEach(function (s) {
        var v = m.bySku[s.id];
        if (v === null || v === undefined) v = all.bySku[s.id];
        known[s.id] = v !== null && v !== undefined;
        bySku[s.id] = known[s.id] ? v : 0;
      });
    });
    return { bySku: bySku, known: known, enough: m.enough, m: m };
  }

  /** 小感叹号：点一下弹出说明 */
  function tip(text) {
    return '<button class="tip" data-tip="' + esc(text) + '" aria-label="说明">!</button>';
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tip]');
    if (!t) return;
    e.stopPropagation(); e.preventDefault();
    toast(t.dataset.tip, 4500);
  }, true);
  function buzz() { if (navigator.vibrate) navigator.vibrate(25); }

  // 撒红包纸屑（红、金两色）
  function confetti() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var box = $('confetti'), colors = ['#c8302a', '#e7b85a', '#f08c7c', '#9e211c'];
    var html = '';
    for (var i = 0; i < 36; i++) {
      html += '<i style="left:' + (Math.random() * 98).toFixed(1) + '%;background:' + colors[i % colors.length] +
        ';animation-delay:' + (Math.random() * 0.7).toFixed(2) + 's;animation-duration:' + (2 + Math.random()).toFixed(2) + 's"></i>';
    }
    box.innerHTML = html;
    setTimeout(function () { box.innerHTML = ''; }, 3800);
  }

  // ---------- 底部弹出面板 ----------
  function openSheet(html) {
    hideToast();
    $('sheet').innerHTML = html;
    $('sheetMask').hidden = false;
  }
  function closeSheet() { $('sheetMask').hidden = true; $('sheet').innerHTML = ''; }
  $('sheetMask').addEventListener('click', function (e) { if (e.target === this) closeSheet(); });

  /** 通用“填金额”面板 */
  function openAmountSheet(opt) {
    openSheet(
      '<h3>' + esc(opt.title) + '</h3>' +
      (opt.hint ? '<div class="hint" style="margin-bottom:10px">' + esc(opt.hint) + '</div>' : '') +
      '<div class="field"><label>金额（元）</label>' +
      '<input id="amtInput" inputmode="decimal" placeholder="例如 85.5" autocomplete="off"></div>' +
      '<div class="chips">' + [10, 20, 50, 100, 200].map(function (v) {
        return '<button data-add="' + v + '">+' + v + '</button>';
      }).join('') + '<button data-add="0">清空</button></div>' +
      '<div class="inline2" style="margin-top:12px">' +
      '<button class="btn btn-ghost big" id="amtCancel">取消</button>' +
      '<button class="btn btn-red big" id="amtOk">记上</button></div>'
    );
    var input = $('amtInput');
    setTimeout(function () { input.focus(); }, 50);
    $('sheet').querySelectorAll('[data-add]').forEach(function (b) {
      b.onclick = function () {
        var add = Number(b.dataset.add);
        var cur = C.toFen(input.value);
        input.value = add === 0 ? '' : C.fmt((isNaN(cur) ? 0 : cur) + add * 100);
      };
    });
    $('amtCancel').onclick = closeSheet;
    $('amtOk').onclick = function () {
      var fen = C.toFen(input.value);
      if (isNaN(fen) || fen <= 0) { toast('请填一个大于 0 的金额'); return; }
      closeSheet();
      opt.onSave(fen);
    };
  }

  // =====================================================
  //  今日页
  // =====================================================
  function renderToday() {
    var d = new Date();
    $('todayLabel').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + '日一二三四五六'.charAt(d.getDay());
    var ci = costInfo();
    var day = C.summarizeDay(S.get().records, today(), settings(), { assumeSession: state.session, costBySku: ci.bySku });
    renderBoard(day, ci);
    renderSessionSeg();
    renderQuick(day);
    renderStock();
    renderPurchases();
    renderRecords();
  }

  function renderBoard(day, ci) {
    var st = settings();
    var p = C.progress(day, st, ci.bySku);
    var est = p.mode === 'est';
    var spent = est ? day.fixedFen + day.estCostFen : day.purchaseFen + day.fixedFen;
    var mu = mainUnit();
    var loss = p.profitFen < 0;

    // 估算时的说明（点小感叹号看）
    var estTip = '';
    if (est) {
      var why = '今天还没记买东西，花出去的钱是按账本算出的单份成本估的（卖出份数 × 单份成本）。今天买了东西，在下面记一笔，就变成真实数字。';
      if (!ci.known[st.mainSkuId]) why += TIP_NODATA;
      else if (!ci.enough) why += TIP_SHORT;
      estTip = '<span class="tag-est">估</span>' + tip(why);
    }

    // 红色大卡：今天赚了多少
    var html = '<div class="hero-card">' + I.mascot(84) +
      '<div class="hero-lbl">' + (loss ? '今天暂时亏' : '今天赚了') + (est ? estTip : '') + '</div>' +
      '<div class="hero-num"><small>¥</small>' + C.fmt(Math.abs(p.profitFen)) + '</div>' +
      '<div class="hero-two">' +
      '<div><span>收回来</span><b>' + yuan(day.revenueFen) + '</b></div>' +
      '<div><span>花出去' + (est ? '<span class="tag-est">估</span>' : '') + '</span><b>' + yuan(spent) + '</b></div>' +
      '</div></div>';

    // 每个商品卖了多少
    var chips = [], seen = {};
    st.products.forEach(function (pr) {
      seen[pr.id] = true;
      var x = day.byProduct[pr.id];
      chips.push({ name: pr.name, qty: x ? x.qty : 0, unit: pr.unit || '份' });
    });
    Object.keys(day.byProduct).forEach(function (id) {
      if (!seen[id]) chips.push({ name: day.byProduct[id].name, qty: day.byProduct[id].qty, unit: '份' });
    });
    html += '<div class="pchips">' + chips.map(function (c) {
      return '<div class="pchip"><div class="ci">' + I.svg(I.forProduct(c.name), 26) + '</div>' +
        '<div class="pq">' + c.qty + '<small>' + esc(c.unit) + '</small></div><div class="pn">' + esc(c.name) + '</div></div>';
    }).join('') +
      (chips.length > 1 ? '<div class="pchip total"><div class="ci">' + I.svg('stack', 24) + '</div>' +
        '<div class="pq">' + day.totalItems + '<small>份</small></div><div class="pn">合计</div></div>' : '') +
      '</div>';

    // 目标（整块可以点，点了改目标）
    var g = p.goal;
    var justReached = g && g.reached && state.lastGoalReached === false;
    if (!g) {
      html += '<button class="goal-box empty-goal" data-goal="1">' + I.svg('flag', 22) + '设个今天的目标，看着更有劲</button>';
    } else {
      var targetText = g.type === 'bowls' ? g.target + ' ' + esc(mu) : yuan(g.targetFen);
      var head = '<div class="goal-head"><span class="gt">' + I.svg('flag', 18) + '今天目标 ' + targetText +
        (g.todayOnly ? '（只限今天）' : '') + '</span><span class="edit">改' + I.svg('edit', 14) + '</span></div>';
      if (g.reached) {
        var more = g.type === 'bowls' ? g.done - g.target : -g.gapFen;
        var sub = more > 0
          ? (g.type === 'bowls' ? '已经多卖了 <b>' + more + '</b> ' + esc(mu) + '，' : '已经多赚了 <b>' + yuan(more) + '</b>，') + CHEERS[new Date().getDate() % CHEERS.length]
          : CHEERS[new Date().getDate() % CHEERS.length];
        html += '<button class="goal-box done' + (justReached ? ' pop' : '') + '" data-goal="1">' + head +
          '<div class="done-title">目标达成！</div><div class="done-sub">' + sub + '</div>' +
          '<div class="stamp">达成</div></button>';
      } else {
        var left = g.type === 'bowls'
          ? '还差<b>' + g.bowlsLeft + '</b>' + esc(mu)
          : '还差<b>' + yuan(g.gapFen) + '</b>' + (g.bowlsLeft === null ? '' : '，约 ' + g.bowlsLeft + ' ' + esc(mu));
        var pct = Math.round(g.ratio * 100);
        html += '<button class="goal-box" data-goal="1">' + head +
          '<div class="goal-left">' + left + '</div>' +
          '<div class="goal-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="goal-pct"><span>完成 ' + pct + '%</span><span>' +
          (g.type === 'bowls' ? '已卖 ' + g.done + ' ' + esc(mu) : '已赚 ' + yuan(Math.max(0, p.profitFen))) + '</span></div></button>';
      }
    }
    $('board').innerHTML = html;

    // 庆祝：从“没达成”变成“达成”的那一刻
    if (justReached) { confetti(); buzz(); }
    state.lastGoalReached = g ? g.reached : null;
  }

  // ----- 改目标 -----
  $('board').addEventListener('click', function (e) {
    if (e.target.closest('[data-goal]')) openGoalSheet();
  });

  function openGoalSheet() {
    var st = settings();
    var day = C.summarizeDay(S.get().records, today(), st, { assumeSession: state.session });
    var cur = day.goal || st.goal || { type: 'profit' };
    var g = { type: cur.type || 'profit', profitFen: cur.profitFen || 0, bowls: cur.bowls || 0 };
    var everyday = false;
    var mu = mainUnit();

    function draw() {
      var isB = g.type === 'bowls';
      var quick = isB ? [30, 50, 80, 100, 150] : [100, 200, 300, 500, 800];
      openSheet(
        '<h3>今天的目标</h3>' +
        '<div class="mode-switch">' +
        '<button data-gt="profit"' + (!isB ? ' class="on"' : '') + '>赚多少钱</button>' +
        '<button data-gt="bowls"' + (isB ? ' class="on"' : '') + '>卖多少' + esc(mu) + '</button></div>' +
        '<div class="field"><label>' + (isB ? '目标' + esc(mu) + '数（' + esc(mainProductName()) + '，各规格合计）' : '目标利润（元）') + '</label>' +
        '<input id="goalInput" inputmode="' + (isB ? 'numeric' : 'decimal') + '" value="' + (isB ? (g.bowls || '') : yuanInput(g.profitFen)) + '" autocomplete="off"></div>' +
        '<div class="chips">' + quick.map(function (v) { return '<button data-q="' + v + '">' + (isB ? v + ' ' + esc(mu) : '¥' + v) + '</button>'; }).join('') + '</div>' +
        '<button class="toggle' + (everyday ? ' on' : '') + '" id="goalEveryday"><span class="box"></span>以后每天都用这个目标</button>' +
        '<div class="inline2" style="margin-top:12px">' +
        '<button class="btn btn-ghost big" id="goalCancel">取消</button>' +
        '<button class="btn btn-red big" id="goalOk">确定</button></div>' +
        (day.goal ? '<button class="link-btn wide-link" id="goalReset">清除今天的目标，用回每日目标</button>' : '')
      );
      var input = $('goalInput');
      input.oninput = function () {
        if (isB) g.bowls = parseInt(this.value, 10) || 0;
        else { var f = C.toFen(this.value); g.profitFen = isNaN(f) ? 0 : f; }
      };
      $('sheet').querySelectorAll('[data-gt]').forEach(function (b) {
        b.onclick = function () { g.type = b.dataset.gt; draw(); };
      });
      $('sheet').querySelectorAll('[data-q]').forEach(function (b) {
        b.onclick = function () {
          var v = Number(b.dataset.q);
          if (isB) g.bowls = v; else g.profitFen = v * 100;
          input.value = String(v);
        };
      });
      $('goalEveryday').onclick = function () { everyday = !everyday; draw(); };
      $('goalCancel').onclick = closeSheet;
      if ($('goalReset')) $('goalReset').onclick = function () {
        S.get().records.forEach(function (r) { if (!r.deleted && r.type === 'goal' && r.date === today()) S.remove(r.id); });
        closeSheet(); toast('已用回每日目标'); renderToday();
      };
      $('goalOk').onclick = function () {
        if ((isB && !(g.bowls > 0)) || (!isB && !(g.profitFen > 0))) { toast('请填一个大于 0 的目标'); return; }
        if (everyday) { st.goal = { type: g.type, profitFen: g.profitFen, bowls: g.bowls }; S.save(); }
        // 今天也记一条，盖掉之前“只限今天”的目标
        S.add({ type: 'goal', date: today(), goalType: g.type, profitFen: g.profitFen, bowls: g.bowls });
        if (everyday) S.get().records.forEach(function (r) {
          if (!r.deleted && r.type === 'goal' && r.date === today()) S.remove(r.id);
        });
        closeSheet();
        toast(everyday ? '已设为每天的目标' : '今天的目标已更新');
        state.lastGoalReached = null;
        renderToday();
      };
    }
    draw();
  }

  // 主打商品的单位，比如“碗”
  function mainUnit() {
    var m = C.findSku(settings(), settings().mainSkuId);
    return (m && m.product.unit) || '碗';
  }
  function unitOfProduct(pid) {
    var p = settings().products.filter(function (x) { return x.id === pid; })[0];
    return (p && p.unit) || '份';
  }

  // 看板上用短名字：有规格就只说“中碗”，没规格就说商品名
  function mainShortName() {
    var m = C.findSku(settings(), settings().mainSkuId);
    if (!m) return '';
    return m.sku.name && m.sku.name !== '默认' ? m.sku.name : m.product.name;
  }
  function mainProductName() {
    var m = C.findSku(settings(), settings().mainSkuId);
    return m ? m.product.name : '';
  }

  function renderSessionSeg() {
    $('sessionSeg').querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.s === state.session);
    });
  }
  $('sessionSeg').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    state.session = b.dataset.s;
    state.lastGoalReached = null;
    renderToday();
  });

  function renderQuick(day) {
    var html = '', first = true;
    settings().products.forEach(function (p) {
      if (p.mode !== 'sell' || !p.skus.length) return;
      var cols = Math.min(p.skus.length, 3);
      html += '<div class="prod-row"><div class="prod-name">' + esc(p.name) + (first ? '<small>卖一份，点一下</small>' : '') + '</div>' +
        '<div class="plus-grid' + (p.skus.length === 1 ? ' one' : '') + '" style="grid-template-columns:repeat(' + cols + ',1fr)">';
      first = false;
      p.skus.forEach(function (s) {
        var sold = day.bySku[s.id] ? day.bySku[s.id].qty : 0;
        var nm = s.name && s.name !== '默认' ? s.name : (p.unit || '份');
        html += '<button class="plus" data-sku="' + s.id + '"><span class="pl">+1' + esc(nm) + '</span>' +
          '<span class="cnt">已卖 ' + sold + '</span></button>';
      });
      html += '</div></div>';
    });
    if (!html) html = '<div class="card empty">还没有“现卖现记”的商品，去「经营中台」添加。</div>';
    $('quickButtons').innerHTML = html;
  }

  function addSale(product, sku, qty) {
    S.add({
      type: 'sale', date: today(), session: state.session,
      productId: product.id, productName: product.name, skuId: sku.id, skuName: sku.name,
      qty: qty, priceFen: sku.priceFen, costFen: costInfo().bySku[sku.id] || 0
    });
    buzz();
    renderToday();
  }

  $('quickButtons').addEventListener('click', function (e) {
    var b = e.target.closest('.plus'); if (!b) return;
    var f = C.findSku(settings(), b.dataset.sku); if (!f) return;
    addSale(f.product, f.sku, 1);
    var nb = $('quickButtons').querySelector('[data-sku="' + f.sku.id + '"]');
    if (nb) nb.classList.add('bump');
    toast('+1 ' + label(f.product, f.sku));
  });

  $('btnUndo').addEventListener('click', function () {
    var r = S.undoLast(today(), state.session);
    if (!r) { toast('这一场还没有可以撤销的记录'); return; }
    toast('已撤销：' + describe(r));
    renderToday();
  });

  $('btnExtra').addEventListener('click', function () {
    openAmountSheet({
      title: '补记营业额（' + SESSION_NAME[state.session] + '）',
      hint: '忘了点、或者卖了别的东西，直接把金额补上。会加到今天的营业额里。',
      onSave: function (fen) {
        S.add({ type: 'extra', date: today(), session: state.session, amountFen: fen });
        toast('已补记 ' + yuan(fen)); renderToday();
      }
    });
  });

  // ----- 一次记好几份：三个滚动轮 -----
  var ITEM_H = 56;
  function makeWheel(el, items, index, onChange) {
    el.innerHTML = '<div class="pad"></div>' + items.map(function (t, i) {
      return '<div class="it" data-i="' + i + '">' + esc(t) + '</div>';
    }).join('') + '<div class="pad"></div>';
    var cur = -1, timer;
    function mark(i) {
      if (i === cur) return;
      cur = i;
      el.querySelectorAll('.it').forEach(function (x, k) { x.classList.toggle('sel', k === i); });
      onChange(i);
    }
    el.scrollTop = index * ITEM_H;
    mark(index);
    el.onscroll = function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (!el.isConnected) return; // 面板已经关了，就不管了
        var i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM_H)));
        mark(i);
      }, 60);
    };
    el.onclick = function (e) {
      var it = e.target.closest('.it'); if (!it) return;
      el.scrollTo({ top: Number(it.dataset.i) * ITEM_H, behavior: 'smooth' });
    };
    return { set: function (i) { el.scrollTop = i * ITEM_H; mark(i); } };
  }

  $('btnBatch').addEventListener('click', function () {
    var products = settings().products.filter(function (p) { return p.mode === 'sell' && p.skus.length; });
    if (!products.length) { toast('还没有“现卖现记”的商品'); return; }
    var mainF = C.findSku(settings(), settings().mainSkuId);
    var pIndex = Math.max(0, products.indexOf(mainF && mainF.product));
    var sel = { qty: 2, p: products[pIndex], s: null };

    openSheet(
      '<h3>一次记好几份（' + SESSION_NAME[state.session] + '）</h3>' +
      '<div class="wheels">' +
      '<div class="wheel-col"><div class="wl">数量</div><div class="wheel" id="wQty"></div></div>' +
      '<div class="wheel-col"><div class="wl">商品</div><div class="wheel" id="wProd"></div></div>' +
      '<div class="wheel-col"><div class="wl">规格</div><div class="wheel" id="wSku"></div></div>' +
      '<div class="wheel-frame"></div></div>' +
      '<div class="field" style="margin-top:12px"><label>或者直接输入数量</label>' +
      '<input id="qtyInput" inputmode="numeric" placeholder="例如 12" autocomplete="off"></div>' +
      '<button class="btn btn-red big wide" id="batchOk"></button>' +
      '<button class="btn btn-ghost big wide" id="batchCancel">取消</button>'
    );

    var qtyItems = []; for (var i = 1; i <= 99; i++) qtyItems.push(String(i));
    function refreshBtn() {
      if (!sel.s || !$('batchOk')) return;
      $('batchOk').textContent = '记上 ' + sel.qty + ' ' + (sel.p.unit || '份') + ' ' + label(sel.p, sel.s) + ' = ' + yuan(sel.qty * sel.s.priceFen);
    }
    function buildSkuWheel() {
      var idx = Math.max(0, sel.p.skus.findIndex(function (s) { return s.id === settings().mainSkuId; }));
      makeWheel($('wSku'), sel.p.skus.map(function (s) { return s.name || '默认'; }), idx, function (i) {
        sel.s = sel.p.skus[i]; refreshBtn();
      });
    }
    var qtyWheel = makeWheel($('wQty'), qtyItems, sel.qty - 1, function (i) {
      sel.qty = i + 1; if ($('qtyInput')) $('qtyInput').value = ''; refreshBtn();
    });
    makeWheel($('wProd'), products.map(function (p) { return p.name; }), pIndex, function (i) {
      if (sel.p === products[i] && sel.s) return;
      sel.p = products[i]; buildSkuWheel(); refreshBtn();
    });
    $('qtyInput').oninput = function () {
      var n = parseInt(this.value, 10);
      if (n > 0) {
        sel.qty = n;
        if (n <= 99) { qtyWheel.set(n - 1); this.value = String(n); sel.qty = n; }
        refreshBtn();
      }
    };
    $('batchCancel').onclick = closeSheet;
    $('batchOk').onclick = function () {
      var typed = parseInt($('qtyInput').value, 10);
      if (typed > 0) sel.qty = typed;
      closeSheet();
      addSale(sel.p, sel.s, sel.qty);
      toast('已记上 ' + sel.qty + ' ' + (sel.p.unit || '份') + ' ' + label(sel.p, sel.s));
    };
  });

  // ----- 收摊盘点（茶叶蛋这类） -----
  function renderStock() {
    var list = skusOf('stock');
    var card = $('stockCard');
    if (!list.length) { card.hidden = true; return; }
    card.hidden = false;
    var html = '<div class="card-title">' + I.svg('egg', 20) + '收摊盘点<small>' + SESSION_NAME[state.session] + '</small></div>' +
      '<div class="muted small">出摊时填带了几个，收摊时填剩几个，自动算卖了多少。</div>';
    list.forEach(function (x) {
      var r = S.getStock(today(), state.session, x.sku.id);
      var brought = r ? r.brought : '', left = r ? r.left : '';
      var sold = r ? Math.max(0, r.brought - r.left) : 0;
      html += '<div class="stock-row"><b>' + esc(label(x.product, x.sku)) + '</b> <span class="muted">' + yuan(x.sku.priceFen) + '/个</span>' +
        '<div class="stock-inputs">' +
        '<div><label>带了几个</label><input inputmode="numeric" data-stock="' + x.sku.id + '" data-f="brought" value="' + (brought === '' ? '' : brought) + '"></div>' +
        '<div><label>剩下几个</label><input inputmode="numeric" data-stock="' + x.sku.id + '" data-f="left" value="' + (left === '' ? '' : left) + '"></div>' +
        '</div><div style="margin-top:6px">卖了 <b>' + sold + '</b> 个 = <b>' + yuan(sold * x.sku.priceFen) + '</b>' +
        (r && r.left > r.brought ? ' <span style="color:var(--red)">剩下的比带的还多？检查一下</span>' : '') + '</div></div>';
    });
    card.innerHTML = html;
  }
  $('stockCard').addEventListener('change', function (e) {
    var inp = e.target.closest('[data-stock]'); if (!inp) return;
    var f = C.findSku(settings(), inp.dataset.stock); if (!f) return;
    var row = inp.closest('.stock-row');
    var b = parseInt(row.querySelector('[data-f=brought]').value, 10) || 0;
    var l = parseInt(row.querySelector('[data-f=left]').value, 10) || 0;
    S.setStock(today(), state.session, {
      skuId: f.sku.id, productId: f.product.id, productName: f.product.name, skuName: f.sku.name,
      brought: b, left: l, priceFen: f.sku.priceFen, costFen: costInfo().bySku[f.sku.id] || 0
    });
    renderToday();
  });

  // ----- 采购 -----
  $('purchaseButtons').innerHTML = PURCHASE_CATS.map(function (c) {
    return '<button class="cat" data-cat="' + c[0] + '"><span class="ci">' + I.svg(c[2], 26) + '</span>' + c[1] + '</button>';
  }).join('');
  $('purchaseButtons').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]'); if (!b) return;
    openPurchaseSheet(b.dataset.cat);
  });

  function openPurchaseSheet(cat) {
    var st = settings();
    var name = catName(cat);
    var isOther = cat === 'other';
    // 肉和粉默认算给主打商品，其他默认“通用”（大家分摊）
    var mainF = C.findSku(st, st.mainSkuId);
    var forPid = (cat === 'meat' || cat === 'noodle') && mainF ? mainF.product.id : '';
    // 以前在“其他”里填过的物品，做成快捷按钮
    var recent = [];
    if (isOther) {
      S.get().records.slice().reverse().forEach(function (r) {
        if (!r.deleted && r.type === 'purchase' && r.category === 'other' && r.note && recent.indexOf(r.note) < 0 && recent.length < 6) recent.push(r.note);
      });
    }
    openSheet(
      '<h3>记一笔：' + name + '</h3>' +
      (cat === 'gas' ? '<div class="hint" style="margin-bottom:10px">燃气一罐能用好几天，在买的那天记一次就行，选「通用」，账本会自动分摊到每碗的成本里。</div>' : '') +
      '<div class="field"><label>' + (isOther ? '买了什么（必填，方便以后核对）' : '备注（可不填，比如“猪后腿 5 斤”）') + '</label>' +
      '<input type="text" id="noteInput" placeholder="' + (isOther ? '例如 一次性筷子' : '') + '" autocomplete="off"></div>' +
      (recent.length ? '<div class="chips">' + recent.map(function (n) { return '<button data-note="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="field"><label>金额（元）</label><input id="amtInput" inputmode="decimal" placeholder="例如 85.5" autocomplete="off"></div>' +
      '<div class="chips">' + [10, 20, 50, 100, 200].map(function (v) { return '<button data-add="' + v + '">+' + v + '</button>'; }).join('') +
      '<button data-add="0">清空</button></div>' +
      '<div class="field"><label>这笔是给哪个商品买的？</label><div class="chips" id="forChips">' +
        '<button data-for=""' + (forPid === '' ? ' class="on"' : '') + '>通用（大家分摊）</button>' +
        st.products.map(function (p) { return '<button data-for="' + p.id + '"' + (forPid === p.id ? ' class="on"' : '') + '>' + esc(p.name) + '</button>'; }).join('') +
        '<button data-for="__once" class="once">一次性成本</button>' +
        '</div><div class="hint" id="onceHint" hidden>摊车、广告这类一次性花的钱：不算进今天的利润和单份成本，会算进账本的总账和回本进度。</div></div>' +
      '<div class="inline2" style="margin-top:12px">' +
      '<button class="btn btn-ghost big" id="amtCancel">取消</button>' +
      '<button class="btn btn-red big" id="amtOk">记上</button></div>'
    );
    var input = $('amtInput'), note = $('noteInput');
    setTimeout(function () { (isOther ? note : input).focus(); }, 50);
    $('sheet').querySelectorAll('[data-note]').forEach(function (b) { b.onclick = function () { note.value = b.dataset.note; input.focus(); }; });
    $('sheet').querySelectorAll('[data-add]').forEach(function (b) {
      b.onclick = function () {
        var add = Number(b.dataset.add), cur = C.toFen(input.value);
        input.value = add === 0 ? '' : C.fmt((isNaN(cur) ? 0 : cur) + add * 100);
      };
    });
    $('forChips').onclick = function (e) {
      var b = e.target.closest('[data-for]'); if (!b) return;
      forPid = b.dataset.for;
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
      $('onceHint').hidden = forPid !== '__once';
    };
    $('amtCancel').onclick = closeSheet;
    $('amtOk').onclick = function () {
      var fen = C.toFen(input.value), n = note.value.trim();
      if (isOther && !n) { toast('请写一下买了什么'); note.focus(); return; }
      if (isNaN(fen) || fen <= 0) { toast('请填一个大于 0 的金额'); return; }
      var pr = st.products.filter(function (p) { return p.id === forPid; })[0];
      var once = forPid === '__once';
      S.add({ type: 'purchase', date: today(), category: cat, amountFen: fen, note: n,
              productId: pr ? pr.id : '', productName: pr ? pr.name : '', oneTime: once });
      closeSheet();
      toast('已记：' + name + (n ? '·' + n : '') + ' ' + yuan(fen) + (once ? '（一次性）' : ''));
      renderToday();
    };
  }

  function catName(cat) {
    var c = PURCHASE_CATS.filter(function (x) { return x[0] === cat; })[0];
    return c ? c[1] : cat;
  }
  function purchaseText(r) {
    return catName(r.category) + (r.note ? '·' + r.note : '');
  }

  // 列表：最近 3 条直接显示，其余的折叠起来，点小三角展开/收起
  var FOLD_AT = 3;
  function foldList(items, open, key) {
    var shown = open ? items : items.slice(0, FOLD_AT);
    var rest = items.length - FOLD_AT;
    var html = shown.join('');
    if (rest > 0) {
      html += '<button class="fold' + (open ? ' open' : '') + '" data-fold="' + key + '">' +
        (open ? '收起' : '还有 ' + rest + ' 条') + I.svg('down', 18) + '</button>';
    }
    return html;
  }
  function delBtn(id) { return '<button class="x" data-del="' + id + '" aria-label="删除">' + I.svg('x', 18) + '</button>'; }

  function renderPurchases() {
    var list = S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === today(); }).reverse();
    var box = $('purchaseList');
    if (!list.length) { box.innerHTML = '<div class="empty" style="padding:14px 0">今天还没记。买了肉、粉这些，点上面的图标记一笔。</div>'; return; }
    var total = 0, once = 0;
    var items = list.map(function (r) {
      if (r.oneTime) once += r.amountFen; else total += r.amountFen;
      return '<div class="list-item"><div class="li-main"><span class="li-t">' + esc(purchaseText(r)) +
        (r.productName ? '<span class="ptag">' + esc(r.productName) + '</span>' : '') +
        (r.oneTime ? '<span class="ptag once">一次性</span>' : '') + '</span>' +
        '<span class="li-s">' + hhmm(r.ts) + '</span></div>' +
        '<span class="amt">' + yuan(r.amountFen) + '</span>' + delBtn(r.id) + '</div>';
    });
    box.innerHTML = '<div class="list-head"><b>今天买的</b><span>今天已花<b>' + yuan(total) + '</b></span></div>' +
      foldList(items, state.openBuys, 'buys') +
      (once ? '<div class="sum-line">另有一次性支出 ' + yuan(once) + '，不算进今天的利润</div>' : '');
  }

  // ----- 今天卖的 -----
  function describe(r) {
    if (r.type === 'sale') return r.qty + ' ' + unitOfProduct(r.productId) + ' ' + r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '');
    if (r.type === 'extra') return '补记营业额';
    return '';
  }
  function renderRecords() {
    var list = S.get().records.filter(function (r) {
      return !r.deleted && r.date === today() && (r.type === 'sale' || r.type === 'extra');
    }).reverse();
    var box = $('recordList');
    if (!list.length) { box.innerHTML = '<div class="empty" style="padding:14px 0">还没开张，点上面的红按钮记第一笔。</div>'; return; }
    var items = list.map(function (r) {
      var amt = r.type === 'sale' ? r.qty * r.priceFen : r.amountFen;
      return '<div class="list-item"><div class="li-main"><span class="li-t">' + esc(describe(r)) + '</span>' +
        '<span class="li-s">' + I.svg(r.session === 'am' ? 'sun' : 'moon', 13, 2.2) + SESSION_NAME[r.session] + ' ' + hhmm(r.ts) + '</span></div>' +
        '<span class="amt">' + yuan(amt) + '</span>' + delBtn(r.id) + '</div>';
    });
    box.innerHTML = '<div class="list-head"><b>今天卖的</b><span>共 ' + list.length + ' 笔</span></div>' +
      foldList(items, state.openSales, 'sales');
  }

  // 删除（卖的和买的共用）：不弹确认框，直接删，底部提示“已删除 xxx”后自动淡出
  document.getElementById('page-today').addEventListener('click', function (e) {
    var f = e.target.closest('[data-fold]');
    if (f) {
      if (f.dataset.fold === 'sales') { state.openSales = !state.openSales; renderRecords(); }
      else { state.openBuys = !state.openBuys; renderPurchases(); }
      return;
    }
    var b = e.target.closest('[data-del]'); if (!b) return;
    var r = S.get().records.find(function (x) { return x.id === b.dataset.del; });
    if (!r) return;
    var text = r.type === 'purchase' ? purchaseText(r) + ' ' + yuan(r.amountFen)
      : r.type === 'extra' ? '补记营业额 ' + yuan(r.amountFen) : describe(r);
    S.remove(r.id);
    toast('已删除 ' + text, 2200);
    renderToday();
  });

  // =====================================================
  //  计算器页
  // =====================================================
  function renderCalc() {
    var list = skusOf('sell');
    var page = $('page-calc');
    if (!list.length) { page.innerHTML = '<div class="card">还没有“现卖现记”的商品，先去「经营中台」添加。</div>'; return; }
    var c = state.calc;
    if (!c.skuId || !C.findSku(settings(), c.skuId)) c.skuId = settings().mainSkuId || list[0].sku.id;

    page.innerHTML =
      '<div class="card"><div class="card-title">' + I.svg('calc', 20) + '卖多少能赚多少</div>' +
      '<div class="field"><label>按哪个规格算</label><select id="cSku">' +
      list.map(function (x) {
        return '<option value="' + x.sku.id + '"' + (x.sku.id === c.skuId ? ' selected' : '') + '>' +
          esc(label(x.product, x.sku)) + '（' + yuan(x.sku.priceFen) + '）</option>';
      }).join('') + '</select></div>' +

      '<div class="field"><label>卖几碗</label><div class="inline2" style="grid-template-columns:2fr 1fr;align-items:center">' +
      '<input type="range" id="cRange" min="0" max="150" value="' + Math.min(c.n, 150) + '">' +
      '<input id="cN" inputmode="numeric" value="' + c.n + '"></div></div>' +
      '<div id="cResult"></div></div>' +
      '<div class="card" id="cBreak"></div>' +
      '<div class="card" id="cMeasured"></div>' +
      '<div class="hint" style="margin-top:0">这一页是<b>出摊前的估算</b>。' +
      '首页看板用的是<b>今天真实花的钱</b>：材料已经买回来了，多卖一碗，收回的就是整碗的售价，所以首页的“还差几碗”通常比这里少。</div>';

    $('cSku').onchange = function () { c.skuId = this.value; updateCalc(); };
    $('page-calc').addEventListener('input', function (e) {
      if (e.target.id === 'cSpend') { c.spend = e.target.value; updateBreak(); }
    });
    $('cRange').oninput = function () { c.n = Number(this.value); $('cN').value = c.n; updateCalc(); };
    $('cN').oninput = function () {
      var n = parseInt(this.value, 10); if (!(n >= 0)) return;
      c.n = n; $('cRange').value = Math.min(n, 150); updateCalc();
    };
    $('cMeasured').addEventListener('click', onMeasuredClick);
    renderMeasured();
    updateCalc();
  }

  function updateCalc() {
    var c = state.calc, st = settings(), ci = costInfo();
    var f = C.findSku(st, c.skuId); if (!f) return;
    var price = f.sku.priceFen, cost = ci.bySku[f.sku.id], known = ci.known[f.sku.id];
    var margin = price - cost;
    var profit = C.profitFor(c.n, price, cost, 0);
    var t = !known ? tip(TIP_NODATA) : (!ci.enough ? tip(TIP_SHORT) : '');

    $('cResult').innerHTML =
      '<div class="center muted">卖 ' + c.n + ' 碗，能赚</div>' +
      '<div class="big-result' + (profit < 0 ? ' neg' : '') + '">' + yuan(profit) + '</div>' +
      '<div class="formula">' + c.n + ' 碗 × 每碗赚 ' + yuan(margin) +
      '<br>每碗赚 = 售价 ' + yuan(price) + ' − 单碗成本 ' + yuan(cost) + t + '</div>';
    updateBreak();
  }

  /** 两个“回本”：今天进货的钱卖几碗收回来；设备钱还要卖几碗赚回来 */
  function updateBreak() {
    var c = state.calc, st = settings(), ci = costInfo();
    var f = C.findSku(st, c.skuId); if (!f) return;
    var price = f.sku.priceFen, margin = price - ci.bySku[f.sku.id];
    var nm = label(f.product, f.sku);
    if (c.spend === undefined) {
      var todayBuy = C.summarizeDay(S.get().records, today(), st).purchaseFen;
      c.spend = todayBuy ? C.fmt(todayBuy) : '';
    }
    var spend = C.toFen(c.spend);
    var box = $('cBreak');
    if (!$('cSpend')) {
      box.innerHTML = '<div class="card-title">' + I.svg('cart', 20) + '进货的钱，卖几碗能收回来？</div>' +
        '<div class="field"><label>进货花了多少（元）<span class="small">，默认是今天记的采购</span></label>' +
        '<input id="cSpend" inputmode="decimal" placeholder="例如 300" value="' + esc(c.spend) + '"></div>' +
        '<div id="cSpendRes"></div><div id="cPayback"></div>';
    }
    var html = '';
    if (isNaN(spend) || spend <= 0) html = '<div class="muted small">填一下进货花的钱，马上告诉你要卖几碗。</div>';
    else {
      var n = C.ceilDiv(spend, price);
      html = '<div class="big-result">' + n + ' 碗</div>' +
        '<div class="formula">进货 ' + yuan(spend) + ' ÷ ' + esc(nm) + '售价 ' + yuan(price) + ' = ' + (spend / price).toFixed(1) + '，向上取整 = ' + n + ' 碗' +
        '<br><span class="muted small">材料已经买回来了，卖一碗就收回一碗的售价。</span></div>';
    }
    $('cSpendRes').innerHTML = html;

    var pb = C.payback(S.get().records, st, today(), ci.bySku);
    var ph = '';
    if (pb.investFen > 0) {
      ph = '<div class="card-title" style="margin-top:20px">' + I.svg('store', 20) + '设备钱还要卖几碗赚回来？</div>';
      if (pb.reached) ph += '<div class="cheer">设备的钱已经全部赚回来了！</div>';
      else if (margin <= 0) ph += '<div class="hint">每碗不赚钱，算不出来。</div>';
      else {
        var left = Math.max(0, pb.leftFen), nb = C.ceilDiv(left, margin);
        ph += '<div class="big-result">' + nb + ' 碗</div>' +
          '<div class="formula">还差 ' + yuan(left) + '（设备 ' + yuan(pb.equipmentFen) + (pb.oneTimeFen ? ' + 一次性支出 ' + yuan(pb.oneTimeFen) : '') +
          ' − 已经赚回 ' + yuan(Math.max(0, pb.earnedFen)) + '）÷ 每碗赚 ' + yuan(margin) + '</div>';
      }
    }
    $('cPayback').innerHTML = ph;
  }

  function renderMeasured() {
    var st = settings(), ci = costInfo(), m = ci.m, n = st.costWindowDays;
    var html = '<div class="card-title">' + I.svg('chart', 20) + '单份成本是怎么算出来的</div>' +
      '<div class="small muted">不用自己估。按这段时间<b>实际买了多少东西</b>和<b>实际卖了多少</b>，反推每份真正花了多少，调料、包材、燃气这些零碎都算进去了。</div>' +
      '<div class="chips" id="mRange">' + [[7, '最近7天'], [14, '最近14天'], [30, '最近30天'], [0, '全部']].map(function (x) {
        return '<button data-r="' + x[0] + '"' + (n === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>';
      }).join('') + '</div>';

    if (m.days === 0) {
      html += '<div class="hint">这段时间还没有营业记录。记几天账、把买东西的钱也记上，这里就会自动算出来。</div>';
      $('cMeasured').innerHTML = html; return;
    }
    html += '<div class="mstats">' +
      '<div><b>' + m.days + '</b><span>营业天数</span></div>' +
      '<div><b>' + yuan(m.revenueFen) + '</b><span>营业额</span></div>' +
      '<div><b>' + yuan(m.purchaseFen) + '</b><span>日常采购</span></div>' +
      '<div><b>' + (m.revenueFen > 0 ? Math.round(m.purchaseFen * 100 / m.revenueFen) : 0) + '%</b><span>成本占比</span></div></div>';
    var cats = Object.keys(m.byCategory);
    if (cats.length) html += '<div class="small muted" style="margin:6px 0">' + cats.map(function (k) { return catName(k) + ' ' + yuan(m.byCategory[k]); }).join('　') + '</div>';
    if (m.oneTimeFen) html += '<div class="small muted">这段时间还有一次性支出 ' + yuan(m.oneTimeFen) + '，不算进单份成本。</div>';
    if (!ci.enough) html += '<div class="hint">经营时间不足，下面的成本仅预估。至少要 3 天营业、并且记了采购才比较准，建议看 14 天。</div>';

    html += '<table class="mtable"><tr><th>规格</th><th>售价</th><th>单份成本</th><th>每份赚</th></tr>';
    st.products.forEach(function (p) {
      p.skus.forEach(function (s) {
        var inWin = m.bySku[s.id] !== null && m.bySku[s.id] !== undefined;
        var known = ci.known[s.id], cost = ci.bySku[s.id];
        html += '<tr><td>' + esc(label(p, s)) + '</td><td>' + yuan(s.priceFen) + '</td><td><b>' +
          (known ? yuan(cost) : '<span class="muted">还没数据</span>') + '</b>' +
          (known && !inWin ? tip('最近这段时间没卖过，用的是全部记录算出来的成本。') : '') +
          (known && s.priceFen > 0 ? '<div class="small muted">占售价 ' + Math.round(cost * 100 / s.priceFen) + '%</div>' : '') +
          '</td><td>' + (known ? yuan(s.priceFen - cost) : '') + '</td></tr>';
      });
    });
    html += '</table>' +
      '<div class="small muted">怎么算的：标了“给哪个商品买”的钱算给那个商品，“通用”的按各商品营业额比例分摊；' +
      '每个商品的成本率 = 分到的采购钱 ÷ 它的营业额，每个规格的成本 = 售价 × 成本率（大碗卖得贵，算它用料也多）。' +
      '摊车、招牌这类一次性支出不在这里算，它们算进账本的总账和回本进度。</div>';
    $('cMeasured').innerHTML = html;
  }

  function onMeasuredClick(e) {
    var r = e.target.closest('[data-r]');
    if (!r) return;
    settings().costWindowDays = Number(r.dataset.r);
    S.save();
    renderMeasured(); updateCalc();
  }

  // =====================================================
  //  经营中台（设置）
  // =====================================================
  function renderShop() {
    var st = settings(), ci = costInfo();
    var html = '<div class="hint" style="margin:0 0 12px">在这里改的东西会<b>自动保存</b>，不用找保存按钮。单份成本不用填，记几天采购后账本会自动算出来。</div>';

    // 货架
    html += '<div class="card"><div class="card-title">' + I.svg('shop', 20) + '货架：卖什么、多少钱</div>';
    st.products.forEach(function (p, pi) {
      html += '<div class="prod-card">' +
        '<div class="prod-card-h"><span class="ci">' + I.svg(I.forProduct(p.name), 22) + '</span><b>' + esc(p.name) + '</b></div>' +
        '<div class="inline2" style="grid-template-columns:2fr 1fr"><div class="field"><label>商品名称</label><input type="text" data-act="pname" data-p="' + pi + '" value="' + esc(p.name) + '"></div>' +
        '<div class="field"><label>单位</label><input type="text" data-act="punit" data-p="' + pi + '" value="' + esc(p.unit || '') + '" placeholder="碗/笼/个"></div></div>' +
        '<label class="small muted">怎么记账</label><div class="mode-switch">' +
        '<button data-act="pmode" data-p="' + pi + '" data-v="sell"' + (p.mode === 'sell' ? ' class="on"' : '') + '>现卖现记（+1）</button>' +
        '<button data-act="pmode" data-p="' + pi + '" data-v="stock"' + (p.mode === 'stock' ? ' class="on"' : '') + '>收摊盘点</button></div>';

      p.skus.forEach(function (s, si) {
        var isMain = st.mainSkuId === s.id;
        var unit = p.mode === 'stock' ? '个' : '份';
        html += '<div class="sku-row"><div class="sku-head">' +
          '<input type="text" data-act="sname" data-p="' + pi + '" data-s="' + si + '" value="' + esc(s.name) + '" placeholder="规格，如 中碗 / 默认">' +
          (p.mode === 'sell' ? '<button class="star' + (isMain ? ' on' : '') + '" data-act="main" data-p="' + pi + '" data-s="' + si + '">' + (isMain ? '★ 主打' : '设为主打') + '</button>' : '') +
          '</div>' +
          '<div class="inline2" style="margin-top:8px">' +
          '<div class="field"><label>售价（元/' + unit + '）</label><input inputmode="decimal" data-act="sprice" data-p="' + pi + '" data-s="' + si + '" value="' + yuanInput(s.priceFen) + '"></div>' +
          '<div class="field"><label>单' + unit + '成本（实测）</label><div class="cost-result">' +
          (ci.known[s.id] ? yuan(ci.bySku[s.id]) + (ci.enough ? '' : tip(TIP_SHORT)) : '<span class="muted small">还没数据</span>' + tip(TIP_NODATA)) +
          '</div></div></div>';
        if (p.skus.length > 1) html += '<button class="link-btn" data-act="sdel" data-p="' + pi + '" data-s="' + si + '">删除这个规格</button>';
        html += '</div>';
      });
      html += '<div style="display:flex;justify-content:space-between">' +
        '<button class="link-btn" data-act="sadd" data-p="' + pi + '">＋ 添加规格</button>' +
        (st.products.length > 1 ? '<button class="link-btn" style="color:var(--muted)" data-act="pdel" data-p="' + pi + '">删除这个商品</button>' : '') +
        '</div></div>';
    });
    html += '<button class="btn btn-gold wide" data-act="padd">＋ 添加商品</button></div>';

    // 设备 + 目标
    var g = st.goal;
    html += '<div class="card"><div class="card-title">' + I.svg('store', 20) + '开张投入</div>' +
      '<div class="field"><label>开张时买设备花的钱（元），用来算回本进度</label><input inputmode="decimal" data-act="equip" value="' + yuanInput(st.equipmentFen) + '"></div>' +
      '<div class="small muted">以后再买摊车、打广告这类，在「今日」记采购时选「一次性成本」，会自动算进回本进度。</div></div>' +
      '<div class="card"><div class="card-title">' + I.svg('flag', 20) + '每天的目标</div>' +
      '<div class="mode-switch">' +
      '<button data-act="gtype" data-v="profit"' + (g.type === 'profit' ? ' class="on"' : '') + '>赚多少钱</button>' +
      '<button data-act="gtype" data-v="bowls"' + (g.type === 'bowls' ? ' class="on"' : '') + '>卖多少碗</button></div>' +
      (g.type === 'bowls'
        ? '<div class="field"><label>每天目标' + esc(mainUnit()) + '数（' + esc(mainProductName()) + '，各种规格合计）</label><input inputmode="numeric" data-act="gbowls" value="' + (g.bowls || '') + '"></div>'
        : '<div class="field"><label>每天目标利润（元）</label><input inputmode="decimal" data-act="gprofit" value="' + yuanInput(g.profitFen) + '"></div>') +
      '</div>' +
      '<div class="card" id="backupCard"></div>';

    $('page-shop').innerHTML = html;
    renderBackup();
  }

  function fixMainSku() {
    var st = settings();
    var f = C.findSku(st, st.mainSkuId);
    if (f && f.product.mode === 'sell') return;
    var first = skusOf('sell')[0];
    st.mainSkuId = first ? first.sku.id : null;
  }

  // 打字时：只更新数据和旁边的计算结果，不重画整页（不然输入框会跳）
  $('page-shop').addEventListener('input', function (e) {
    var el = e.target, act = el.dataset.act; if (!act) return;
    var st = settings();
    var p = st.products[el.dataset.p], s = p && p.skus[el.dataset.s];
    var v = el.value, fen = C.toFen(v);
    var bad = false;
    if (act === 'pname') p.name = v.trim() || '未命名';
    else if (act === 'punit') p.unit = v.trim() || '份';
    else if (act === 'sname') s.name = v.trim();
    else if (act === 'sprice') { if (isNaN(fen) || fen < 0) bad = true; else s.priceFen = fen; }
    else if (act === 'scost') { if (isNaN(fen) || fen < 0) bad = true; else s.costFen = fen; }
    else if (act === 'scalc') {
      if (el.dataset.num) { var n = Number(v || 0); if (!(n >= 0)) bad = true; else s.calc.bowlsPerJin = n; }
      else if (isNaN(fen) || fen < 0) bad = true; else s.calc[el.dataset.f] = fen;
    }
    else if (act === 'fixed') {
      if (isNaN(fen) || fen < 0) bad = true;
      else { st.fixed[el.dataset.k][el.dataset.f] = fen; $('fixsum-' + el.dataset.k).textContent = '合计 ' + yuan(C.sessionFixedFen(st.fixed[el.dataset.k])); }
    }
    else if (act === 'equip') { if (isNaN(fen) || fen < 0) bad = true; else st.equipmentFen = fen; }
    else if (act === 'gprofit') { if (isNaN(fen) || fen < 0) bad = true; else st.goal.profitFen = fen; }
    else if (act === 'gbowls') { var b = parseInt(v || '0', 10); if (!(b >= 0)) bad = true; else st.goal.bowls = b; }
    el.style.borderColor = bad ? 'var(--red)' : '';
    if (bad) return;
    S.save();
  });

  // 点按钮：改结构（加/删商品、切换方式），改完重画整页
  $('page-shop').addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el || el.tagName === 'INPUT') return;
    var act = el.dataset.act, st = settings();
    var pi = Number(el.dataset.p), si = Number(el.dataset.s);
    var p = st.products[pi], s = p && p.skus[si];
    if (act === 'pmode') {
      p.mode = el.dataset.v;
      if (p.mode === 'stock' && p.skus.length === 1 && !p.skus[0].name) p.skus[0].name = '默认';
    } else if (act === 'main') st.mainSkuId = s.id;
    else if (act === 'cmode') s.costMode = el.dataset.v;
    else if (act === 'sadd') p.skus.push(S.defaultSku('', 0));
    else if (act === 'sdel') { if (!confirm('删除规格「' + (s.name || '未命名') + '」？\n以前记过的账不受影响。')) return; p.skus.splice(si, 1); }
    else if (act === 'padd') st.products.push({ id: S.uid('p_'), name: '新商品', mode: 'sell', unit: '份', skus: [S.defaultSku('默认', 0)] });
    else if (act === 'pdel') { if (!confirm('删除商品「' + p.name + '」？\n以前记过的账不受影响。')) return; st.products.splice(pi, 1); }
    else if (act === 'gtype') st.goal.type = el.dataset.v;
    else return;
    fixMainSku();
    S.save();
    renderShop();
  });


  // =====================================================
  //  备份
  // =====================================================
  function daysSinceBackup() {
    var ts = S.get().lastBackupTs;
    return ts ? Math.floor((Date.now() - ts) / 86400000) : null;
  }
  function needBackup() {
    var d = daysSinceBackup();
    return S.get().records.length > 0 && (d === null || d >= 7);
  }

  function renderBackup() {
    var d = daysSinceBackup();
    var html = '<div class="card-title">' + I.svg('save', 20) + '备份数据</div>' +
      '<div style="margin-bottom:8px">上次备份：<b>' + (d === null ? '还没备份过' : d === 0 ? '今天' : d + ' 天前') + '</b></div>' +
      (needBackup() ? '<div class="hint warn" style="margin-bottom:10px">账本只存在这部手机里，清理浏览器、换手机就会丢。建议<b>每周导出一次</b>，发到微信「文件传输助手」存着。</div>' : '') +
      '<div class="inline2"><button class="btn btn-red big" id="btnExport">导出备份</button>' +
      '<button class="btn btn-ghost big" id="btnImport">导入备份</button></div>' +
      '<input type="file" id="importFile" accept=".json,application/json" hidden>' +
      '<div class="small muted" style="margin-top:8px">导入时可以选“合并”：家里几部手机都在记账的话，互相导入一下就能把账凑到一起。</div>' +
      '<button class="link-btn wide-link" style="color:var(--muted);margin-top:10px" id="btnClear">清空所有记账记录（重新开始）</button>';
    $('backupCard').innerHTML = html;
    $('btnExport').onclick = doExport;
    $('btnClear').onclick = function () {
      if (!confirm('清空所有记账记录？\n商品、价格、目标这些设置会保留。\n建议先点「导出备份」存一份。')) return;
      if (!confirm('再确认一次：清空后不能恢复（除非有备份）。')) return;
      S.clearRecords();
      toast('已清空，可以重新开始记账了', 3000);
      renderShop();
    };
    $('btnImport').onclick = function () { $('importFile').click(); };
    $('importFile').onchange = function () {
      var file = this.files[0]; if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { askImport(String(reader.result)); };
      reader.readAsText(file);
      this.value = '';
    };
  }

  function doExport() {
    var text = S.exportText();
    var name = '摆摊账本备份-' + today() + '.json';
    var phone = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var file = typeof File === 'function' ? new File([text], name, { type: 'application/json' }) : null;
    function download() {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      toast('备份文件已保存：' + name, 3000);
    }
    // 手机上优先弹出“分享”，可以直接发到微信
    if (phone && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).then(function () { toast('备份已发出'); })
        .catch(function (err) { if (!err || err.name !== 'AbortError') download(); });
    } else {
      download();
    }
    renderBackup();
  }

  function askImport(text) {
    var b = S.parseBackup(text);
    if (b.error) { toast(b.error, 3000); return; }
    openSheet(
      '<h3>导入备份</h3>' +
      '<div class="hint" style="margin-bottom:12px">这个备份里有 <b>' + b.count + '</b> 条记录' +
      (b.first ? '，从 ' + b.first + ' 到 ' + b.last : '') + '。</div>' +
      '<button class="btn btn-red big wide" id="impMerge">合并（推荐）</button>' +
      '<div class="small muted" style="margin:4px 2px 10px">手机里的账和备份里的账放在一起，重复的不会多算。设置保持手机里的。</div>' +
      '<button class="btn btn-danger big wide" id="impReplace">完全替换</button>' +
      '<div class="small muted" style="margin:4px 2px 10px">手机里现在的账和设置全部换成备份里的。</div>' +
      '<button class="btn btn-ghost big wide" id="impCancel">取消</button>'
    );
    $('impCancel').onclick = closeSheet;
    $('impMerge').onclick = function () {
      var r = S.importBackup(b.data, 'merge');
      closeSheet(); toast('合并好了：新增 ' + r.added + ' 条，更新 ' + r.updated + ' 条', 3000); renderShop();
    };
    $('impReplace').onclick = function () {
      if (!confirm('确定把手机里现在的账全部换成备份里的？\n这一步不能撤销。')) return;
      S.importBackup(b.data, 'replace');
      closeSheet(); toast('已换成备份里的数据', 3000); renderShop();
    };
  }

  // 给账本页（ledger.js）用的工具
  window.App = {
    $: $, esc: esc, yuan: yuan, today: today, settings: settings, toast: toast, hhmm: hhmm,
    costInfo: costInfo, catName: catName, purchaseText: purchaseText, unitOfProduct: unitOfProduct,
    mainUnit: mainUnit, tip: tip, ic: I.svg, mascot: I.mascot, TIP_SHORT: TIP_SHORT, needBackup: needBackup, daysSinceBackup: daysSinceBackup,
    show: function (p) { show(p); }
  };

  // =====================================================
  //  底部导航
  // =====================================================
  function show(page) {
    state.page = page;
    hideToast();
    ['today', 'calc', 'ledger', 'shop'].forEach(function (k) { $('page-' + k).hidden = k !== page; });
    $('tabbar').querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.dataset.page === page); });
    if (page === 'today') { state.lastGoalReached = null; renderToday(); }
    if (page === 'calc') renderCalc();
    if (page === 'shop') renderShop();
    if (page === 'ledger' && window.Ledger) window.Ledger.render();
    window.scrollTo(0, 0);
  }
  $('tabbar').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (b) show(b.dataset.page);
  });

  // 手机锁屏再打开时（可能已经过了零点），刷新一下
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.page === 'today') renderToday();
  });

  renderToday();
})();
