/*
 * app.js —— 页面上的按钮点了之后做什么
 * 算钱交给 calc.js，存数据交给 store.js，这里只管“显示”和“响应点击”。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, I = window.Icons;
  S.load();

  // 版本号：和 sw.js 里的 VERSION 一起改（calc.test.js 会检查两边一致）
  var VERSION = 'v22';
  // 出错时记下来（跟着备份文件一起导出），家里人说“坏了”时能查到是哪里
  function logErr(msg, where) {
    S.logError({ ts: Date.now(), ver: VERSION, msg: String(msg || '').slice(0, 300), where: String(where || '').slice(0, 200), page: (state && state.page) || '' });
  }
  window.addEventListener('error', function (e) { logErr(e.message, (e.filename || '').split('/').pop() + ':' + e.lineno); });
  window.addEventListener('unhandledrejection', function (e) { logErr(e.reason && (e.reason.message || e.reason), 'promise'); });

  var SESSION_NAME = { am: '早市', noon: '午市', pm: '晚市' };
  var St = window.Stall;      // 出摊、收摊、地点、没出摊（stall.js）
  // 采购分类：[编号, 名字, 图标]
  var PURCHASE_CATS = [
    ['meat', '肉', 'meat'], ['noodle', '粉面', 'noodle'], ['gas', '燃气', 'fire'],
    ['seasoning', '调料', 'salt'], ['pack', '打包盒', 'box'], ['other', '其他', 'pen']
  ];
  // 家里人自己加的分类：book = out 家里支出 / in 家里收入 / buy 摊上进货。不用了只是藏起来，老账还认得
  function customCats(book, all) {
    return (settings().customCats || []).filter(function (c) { return c.book === book && (all || !c.hidden); })
      .map(function (c) { return [c.id, c.name, c.icon, 's']; });
  }
  /** 摊上进货的分类：自带的 + 自己加的，「其他」永远在最后 */
  function buyCats(all) {
    var n = PURCHASE_CATS.length;
    return PURCHASE_CATS.slice(0, n - 1).concat(customCats('buy', all), [PURCHASE_CATS[n - 1]]);
  }
  function buyCat(id) {
    return buyCats(true).filter(function (c) { return c[0] === id; })[0] || PURCHASE_CATS[PURCHASE_CATS.length - 1];
  }
  var CHEERS = ['今天辛苦了，再卖的都是额外的', '今天这锅汤没白熬', '太厉害了，收摊前再冲一把'];

  var state = {
    page: 'today',
    lastGoalReached: null,
    openSales: false,      // “今天卖的”有没有展开
    openBuys: false,       // “今天买的”有没有展开
    openProd: null,        // 经营中台里展开的是哪个商品
    persisted: null,       // 浏览器有没有同意“长期保存”（null = 不知道/不支持）
    bannerOff: null,       // 首页备份提醒被关掉的日期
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
  /** 今日页记的是哪天的账：正在出摊就是出摊那天（晚市摆过零点也算当天），否则是今天 */
  function bizToday() { return St.bizDate(); }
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
  // act = { label: '撤销', fn: 点了之后做什么 }：提示条上带一个按钮
  var toastTimer, toastAct = null;
  function toast(msg, ms, act) {
    var t = $('toast');
    toastAct = act || null;
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (act ? '<button type="button" class="toast-act">' + esc(act.label) + '</button>' : '');
    t.classList.toggle('act', !!act);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, ms || 1800);
  }
  function hideToast() { var t = $('toast'); t.classList.remove('show'); t.classList.remove('act'); toastAct = null; }
  $('toast').addEventListener('click', function (e) {
    if (!e.target.closest('.toast-act') || !toastAct) return;
    var fn = toastAct.fn; hideToast(); fn();
  });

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

  /** 小感叹号：点一下，在它下面弹出白底说明框；点框外面任何地方就关掉 */
  function tip() {
    var text = [].slice.call(arguments).filter(Boolean).join('\n');
    return text ? '<button class="tip" data-tip="' + esc(text) + '" aria-label="说明" aria-expanded="false">!</button>' : '';
  }
  var pop = null, popFor = null, swallowUntil = 0;
  function closePop() {
    if (!pop) return;
    pop.remove(); pop = null;
    if (popFor) popFor.setAttribute('aria-expanded', 'false');
    popFor = null;
  }
  function openPop(btn) {
    closePop();
    pop = document.createElement('div');
    pop.className = 'pop'; pop.setAttribute('role', 'tooltip');
    pop.textContent = btn.dataset.tip;
    document.body.appendChild(pop);
    var r = btn.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var w = pop.offsetWidth, h = pop.offsetHeight, cx = r.left + r.width / 2;
    var left = Math.min(Math.max(12, cx - w / 2), vw - w - 12);
    var below = r.bottom + 10 + h <= vh - 8 || r.top - 10 - h < 8;   // 下面放不下才放到上面
    pop.style.left = left + 'px';
    pop.style.top = (below ? r.bottom + 10 : r.top - 10 - h) + 'px';
    pop.style.setProperty('--ax', Math.min(Math.max(16, cx - left), w - 16) + 'px');
    if (!below) pop.classList.add('up');
    popFor = btn; btn.setAttribute('aria-expanded', 'true');
  }
  // 手指一按下就关（有的手机点空白处不会触发 click）；这一下点击不再触发下面的按钮，免得误记账
  document.addEventListener('pointerdown', function (e) {
    if (!pop || pop.contains(e.target) || e.target.closest('[data-tip]')) return;
    closePop(); swallowUntil = Date.now() + 700;
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tip]');
    if (t) {
      e.stopPropagation(); e.preventDefault();
      if (popFor === t) closePop(); else openPop(t);
      return;
    }
    if (pop && pop.contains(e.target)) return;
    if (pop || Date.now() < swallowUntil) { closePop(); swallowUntil = 0; e.stopPropagation(); e.preventDefault(); }
  }, true);
  window.addEventListener('scroll', closePop, true);
  window.addEventListener('resize', closePop);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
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
      (opt.when ? St.whenChips() : '') +
      '<div class="inline2" style="margin-top:12px">' +
      '<button class="btn btn-ghost big" id="amtCancel">取消</button>' +
      '<button class="btn btn-red big" id="amtOk">记上</button></div>'
    );
    var input = $('amtInput'), getWhen = opt.when ? St.bindWhen() : null;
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
      if (opt.onSave(fen, getWhen ? getWhen() : null) === false) return;
      closeSheet();
    };
  }

  // =====================================================
  //  今日页
  // =====================================================
  function renderToday() {
    var bd = bizToday(), p = bd.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    $('todayLabel').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + '日一二三四五六'.charAt(d.getDay());
    var ci = costInfo();
    var day = C.summarizeDay(S.get().records, bd, settings(), { costBySku: ci.bySku, now: Date.now() });
    renderBanner();
    renderPurchaseButtons();
    St.renderBar();
    renderQuick(day);
    renderRecords();
    renderBoard(day, ci);
    renderStock();
    renderPurchases();
    St.askStale(false);
  }

  // 首页顶上的备份提醒：晚上 6 点后今天记过账还没备份，或者 7 天没备份，就出来
  function renderBanner() {
    var box = $('backupBanner'), now = new Date(), td = today();
    // 出摊中不出来，免得把卖货按钮挤下去；收摊后再提醒
    if (St.current()) { box.hidden = true; box.innerHTML = ''; return; }
    var ts = S.get().lastBackupTs;
    var doneToday = ts && (function (d) {
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    })(new Date(ts));
    var hasToday = S.get().records.some(function (r) {
      return !r.deleted && r.date === td && (r.type === 'sale' || r.type === 'extra' || r.type === 'stock' || r.type === 'purchase');
    });
    var evening = hasToday && now.getHours() >= 18 && !doneToday;
    var show = (evening || needBackup()) && state.bannerOff !== td;
    if (!show) { box.hidden = true; box.innerHTML = ''; return; }
    var d = daysSinceBackup();
    // 分两行写，免得手机上把“存一份”这种词拆开
    var text = evening ? '收摊了？<br>把今天的账存一份' : (d === null ? '账本还没备份过，<br>存一份更安心' : '已经 ' + d + ' 天没备份了，<br>存一份更安心');
    box.hidden = false;
    box.innerHTML = '<span class="bn-ic">' + I.svg('save', 22) + '</span><span>' + text + '</span>' +
      '<button class="btn btn-red" id="bannerSave">存一份</button>' +
      '<button class="x" id="bannerOff" aria-label="今天不再提醒">' + I.svg('x', 16) + '</button>';
    $('bannerSave').onclick = doExport;
    $('bannerOff').onclick = function () { state.bannerOff = td; renderBanner(); };
  }

  /** 顶栏大数字：¥95.50 → 整数大、角分小一号 */
  function bigMoney(fen) {
    var a = Math.abs(Math.round(fen)), y = Math.floor(a / 100), c = a % 100;
    return '<small>¥</small>' + y + (c ? '<em>.' + (c < 10 ? '0' + c : c) + '</em>' : '');
  }
  /** 目标环：底圈半透明，进度金色 */
  function ring(ratio, size, stroke, empty) {
    var h = size / 2, r = (size - stroke) / 2, len = 2 * Math.PI * r, f = Math.max(0, Math.min(1, ratio || 0));
    var base = '<circle cx="' + h + '" cy="' + h + '" r="' + r + '" fill="none" stroke="rgba(255,255,255,' + (empty ? '.55' : '.22') + ')" stroke-width="' + (empty ? 2 : stroke) + '"' + (empty ? ' stroke-dasharray="4 5"' : '') + '/>';
    var bar = f > 0 ? '<circle cx="' + h + '" cy="' + h + '" r="' + r + '" fill="none" stroke="#ffc94d" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + (len * f).toFixed(1) + ' ' + len.toFixed(1) + '" transform="rotate(-90 ' + h + ' ' + h + ')"/>' : '';
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' + base + bar + '</svg>';
  }

  /** 每一页顶上的红色顶栏：标题（右边可以放切换）+ 里面的内容 */
  function pageHead(title, right, inner) {
    return '<header class="head"><div class="brand"><h1 class="brand-n">' + title + '</h1>' +
      (right ? '<div class="brand-r">' + right + '</div>' : '') + '</div>' + (inner || '') + '</header>';
  }
  /** 顶栏里的大数字：o.label 小字、o.fen 金额（显示绝对值）、o.sub 下面一行、o.side 右边（目标环） */
  function heroBlock(o) {
    return '<div class="hero"><div class="h-l"><div class="h-lbl">' + o.label + '</div>' +
      '<div class="h-num">' + bigMoney(o.fen) + '</div>' + (o.sub ? '<div class="h-sub">' + o.sub + '</div>' : '') + '</div>' + (o.side || '') + '</div>';
  }
  /** 顶栏里的一排小数：[[名字, 数], ...] */
  function statsBlock(items) {
    return '<div class="h-stats' + (items.length === 2 ? ' two' : '') + '">' + items.map(function (x) {
      return '<div><small>' + x[0] + '</small><b>' + x[1] + '</b>' + (x[2] || '') + '</div>';
    }).join('') + '</div>';
  }
  function moneyB(fen) { return (fen < 0 ? '−' : '') + '<i>¥</i>' + C.fmt(Math.abs(fen)); }

  function renderBoard(day, ci) {
    var st = settings();
    var p = C.progress(day, st, ci.bySku);
    var est = p.mode === 'est';
    var spent = est ? day.fixedFen + day.estCostFen : day.purchaseFen + day.fixedFen;
    var mu = mainUnit();
    var loss = p.profitFen < 0;
    var g = p.goal;
    var justReached = g && g.reached && state.lastGoalReached === false;

    // 估算时的说明（点小感叹号看）
    var estTip = '';
    if (est) {
      var why = '今天还没记买东西，花出去的钱是按账本算出的单份成本估的（卖出份数 × 单份成本）。今天买了东西，在下面记一笔，就变成真实数字。';
      if (!ci.known[st.mainSkuId]) why += TIP_NODATA;
      else if (!ci.enough) why += TIP_SHORT;
      estTip = '<span class="tag-est">估</span>' + tip(why);
    }

    // ===== 红顶：今天赚了多少 + 目标环 + 三个数 =====
    var ringHtml;
    if (!g) {
      ringHtml = '<button type="button" class="h-ring none" data-goal="1" aria-label="还没设今天的目标，点一下设一个">' + ring(0, 80, 7, true) +
        '<span class="r-in">' + I.svg('target', 22) + '<small>设目标</small></span></button>';
    } else if (g.reached) {
      ringHtml = '<button type="button" class="h-ring done" data-goal="1" aria-label="今天的目标达成了，点一下改目标">' + ring(1, 80, 7) +
        '<span class="r-in"><b>达成</b><small>目标</small></span></button>';
    } else {
      var pc = Math.min(99, Math.round(g.ratio * 100));
      ringHtml = '<button type="button" class="h-ring" data-goal="1" aria-label="今天目标完成 ' + pc + '%，点一下改目标">' + ring(g.ratio, 80, 7) +
        '<span class="r-in"><b>' + pc + '<small>%</small></b><small>目标</small></span></button>';
    }
    var hourly = p.profitFen > 0 && day.hours >= 0.5;
    var third = hourly
      ? '<small>时薪' + (est ? '约' : '') + '</small><b><i>¥</i>' + C.fmt(Math.round(p.profitFen / day.hours)) + '</b>'
      : '<small>卖了</small><b>' + day.totalItems + '<i class="u">份</i></b>';
    $('hero').innerHTML = '<div class="hero"><div class="h-l">' +
      '<div class="h-lbl">' + (loss ? '今天暂时亏' : '今天赚了') + estTip + '</div>' +
      '<div class="h-num">' + bigMoney(p.profitFen) + '</div></div>' + ringHtml + '</div>' +
      '<div class="h-stats">' +
      '<div><small>收回来</small><b><i>¥</i>' + C.fmt(day.revenueFen) + '</b></div>' +
      '<div><small>花出去' + (est ? '<span class="tag-est s">估</span>' : '') + '</small><b><i>¥</i>' + C.fmt(spent) + '</b></div>' +
      '<div>' + third + '</div></div>';

    // ===== 卖了多少：每个商品一个大数，单位跟着商品走（碗、笼、个） =====
    var rows = [], seen = {};
    st.products.forEach(function (pr) {
      seen[pr.id] = true;
      var x = day.byProduct[pr.id];
      rows.push({ name: pr.name, qty: x ? x.qty : 0, unit: pr.unit || '份' });
    });
    Object.keys(day.byProduct).forEach(function (id) {
      if (!seen[id]) rows.push({ name: day.byProduct[id].name, qty: day.byProduct[id].qty, unit: '份' });
    });
    var html = '<div class="card sum-card"><div class="card-title">卖了多少' +
      (rows.length > 1 ? '<small>共 <b>' + day.totalItems + '</b> 份</small>' : '') + '</div>' +
      '<div class="score' + ({ 1: ' one', 2: ' two', 4: ' four' }[rows.length] || '') + '">' + rows.map(function (r) {
        return '<div class="sc' + (r.qty ? '' : ' zero') + '"><span class="sc-ic">' + I.cat(I.forProduct(r.name), 26) + '</span>' +
          '<span class="sc-q"><b>' + r.qty + '</b><small>' + esc(r.unit) + '</small></span><span class="sc-n">' + esc(r.name) + '</span></div>';
      }).join('') + '</div>';

    // 目标：碗里的汤跟着涨，满了冒热气、盖个「达成」章（整块可以点，点了改目标）
    if (!g) {
      html += '<button class="goal-box empty-goal" data-goal="1"><span class="gb-art">' + I.bowl(0, 'flat', 52) + '</span>' +
        '<span class="gb-txt"><b>设个今天的目标</b><small>卖得越多，碗里的汤越满</small></span>' + I.svg('down', 18) + '</button>';
    } else {
      var targetText = g.type === 'bowls' ? g.target + ' ' + esc(mu) : yuan(g.targetFen);
      var head = '<span class="goal-head"><span class="gt">今天目标 ' + targetText +
        (g.todayOnly ? '（只限今天）' : '') + '</span><span class="edit">改' + I.svg('edit', 14) + '</span></span>';
      if (g.reached) {
        var more = g.type === 'bowls' ? g.done - g.target : -g.gapFen;
        var sub = more > 0
          ? (g.type === 'bowls' ? '已经多卖了 <b>' + more + '</b> ' + esc(mu) + '，' : '已经多赚了 <b>' + yuan(more) + '</b>，') + CHEERS[new Date().getDate() % CHEERS.length]
          : CHEERS[new Date().getDate() % CHEERS.length];
        html += '<button class="goal-box done' + (justReached ? ' pop' : '') + '" data-goal="1"><span class="gb-art">' + I.bowl(1, 'happy', 78) +
          '<span class="stamp">达成</span></span><span class="gb-txt">' + head +
          '<span class="done-title">目标达成！</span><span class="done-sub">' + sub + '</span></span></button>';
      } else {
        var lvl = g.ratio > 0 ? 0.12 + 0.88 * Math.min(1, g.ratio) : 0;
        var left = g.type === 'bowls'
          ? '还差<b>' + g.bowlsLeft + '</b>' + esc(mu)
          : '还差<b>' + yuan(g.gapFen) + '</b>' + (g.bowlsLeft === null ? '' : '<span class="gl-b">约 ' + g.bowlsLeft + ' ' + esc(mu) + '</span>');
        html += '<button class="goal-box" data-goal="1"><span class="gb-art">' + I.bowl(lvl, g.ratio > 0 ? 'smile' : 'flat', 78) + '</span>' +
          '<span class="gb-txt">' + head + '<span class="goal-left">' + left + '</span></span></button>';
      }
    }
    html += '</div>';

    // 今天出了哪几趟：先一条时间线（几点在摆、几点卖得多），下面每趟一行（点了能改时间、地点）
    if (day.trips.length) {
      // 不到 1 小时写“共 20 分”；不到半小时不算时薪（刚出摊几分钟，除出来的数没意义）
      var mins = day.trips.reduce(function (n, t) { return n + C.tripMinutes(t, Date.now()); }, 0);
      var hrs = day.hours > 0 ? '共 ' + (day.hours < 1 ? Math.round(mins) + ' 分钟' : day.hours + ' 小时') +
        (hourly ? ' · 时薪' + (est ? '约 ' : ' ') + '<b>' + yuan(Math.round(p.profitFen / day.hours)) + '</b>' : '') : '';
      html += '<div class="card trips-card"><div class="card-title">今天出摊' +
        tip('点「开始出摊」「收摊」自动记时间，出摊时长 = 每一趟的收摊时间 − 出摊时间，加起来。时薪 = 今天赚的 ÷ 出摊时长。上面的小柱子是每一小段时间卖了几份：刚出摊时 15 分钟一根，摆久了半小时、一小时一根（补记的没有钟点，不画）。点某一趟可以改时间和地点。') +
        '<small>' + hrs + '</small></div>' + St.timeline(day.trips, bizToday()) + St.tripRows(day.trips) + '</div>';
    }
    $('board').innerHTML = html;

    // 庆祝：从“没达成”变成“达成”的那一刻
    if (justReached) { confetti(); buzz(); }
    state.lastGoalReached = g ? g.reached : null;
  }

  // ----- 改目标 -----
  $('hero').addEventListener('click', function (e) {
    if (e.target.closest('[data-goal]')) openGoalSheet();
  });
  $('board').addEventListener('click', function (e) {
    var tr = e.target.closest('[data-trip]');
    if (tr) { St.editTrip(tr.dataset.trip); return; }
    if (e.target.closest('[data-goal]')) openGoalSheet();
  });

  function openGoalSheet() {
    var st = settings();
    var day = C.summarizeDay(S.get().records, bizToday(), st);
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
        S.get().records.forEach(function (r) { if (!r.deleted && r.type === 'goal' && r.date === bizToday()) S.remove(r.id); });
        closeSheet(); toast('已用回每日目标'); renderToday();
      };
      $('goalOk').onclick = function () {
        if ((isB && !(g.bowls > 0)) || (!isB && !(g.profitFen > 0))) { toast('请填一个大于 0 的目标'); return; }
        if (everyday) { st.goal = { type: g.type, profitFen: g.profitFen, bowls: g.bowls }; S.save(); }
        // 今天也记一条，盖掉之前“只限今天”的目标
        S.add({ type: 'goal', date: bizToday(), goalType: g.type, profitFen: g.profitFen, bowls: g.bowls });
        if (everyday) S.get().records.forEach(function (r) {
          if (!r.deleted && r.type === 'goal' && r.date === bizToday()) S.remove(r.id);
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


  /** 卖货方块：左上图标、右上已卖几份、名字、价格和红色圆「+」。整块都能点。碗按价格从便宜到贵画小、中、大 */
  function skuTile(p, s, day, rank, n, lastSku) {
    var sold = day.bySku[s.id] ? day.bySku[s.id].qty : 0;
    var multi = p.skus.length > 1;
    var nm = multi && s.name && s.name !== '默认' ? s.name : p.name;
    var icon = prodIcon(p.name, rank, n);
    return '<button class="sku-tile' + (s.id === lastSku ? ' last' : '') + '" data-sku="' + s.id + '" aria-label="卖出 1 ' + esc(p.unit || '份') + esc(nm) + '，' + yuan(s.priceFen) + '，已卖 ' + sold + '">' +
      '<span class="st-top"><span class="st-ic">' + I.cat(icon, 40) + '</span>' +
      '<span class="st-cnt' + (sold ? '' : ' zero') + '"><small>已卖</small><b>' + sold + '</b></span></span>' +
      '<span class="st-n' + (nm.length >= 4 ? ' long' : '') + '">' + esc(nm) + '</span>' +
      '<span class="st-row"><span class="st-price"><small>¥</small>' + C.fmt(s.priceFen) + '</span>' +
      '<span class="st-plus" aria-hidden="true">' + I.svg('plus', 18, 2.6) + '</span></span></button>';
  }
  function renderQuick(day) {
    var groups = [], singles = [];
    settings().products.forEach(function (p) {
      if (p.mode !== 'sell' || !p.skus.length) return;
      if (p.skus.length > 1) groups.push(p); else singles.push(p);
    });
    var head = '<div class="sell-head"><span>卖货</span><small>点一下记一份</small>' +
      '<button class="gear" id="btnPrices" aria-label="设置单价">' + I.svg('gear', 20) + '</button></div>';
    if (!groups.length && !singles.length) {
      $('quickButtons').innerHTML = '<div class="sell-head"><span>卖货</span></div>' +
        '<button type="button" class="sell-empty" id="btnAddProd"><span class="se-ic">' + I.svg('plus', 24) + '</span>点击添加销售商品</button>';
      return;
    }
    var jr = justRec(), lastSku = jr && !jr.deleted ? jr.skuId : null;
    var html = head;
    groups.forEach(function (p) {
      var order = p.skus.slice().sort(function (a, b) { return a.priceFen - b.priceFen; });
      html += '<div class="prod-row">' + (groups.length + (singles.length ? 1 : 0) > 1 ? '<div class="prod-name">' + esc(p.name) + '</div>' : '') + '<div class="sku-grid">' +
        p.skus.map(function (s) { return skuTile(p, s, day, order.indexOf(s), p.skus.length, lastSku); }).join('') + '</div></div>';
    });
    // 只有一种规格的商品（小笼包、豆浆…）放在一排，不再单独写商品名
    if (singles.length) {
      html += '<div class="prod-row"><div class="sku-grid">' +
        singles.map(function (p) { return skuTile(p, p.skus[0], day, 0, 1, lastSku); }).join('') + '</div></div>';
    }
    html += justHtml();
    $('quickButtons').innerHTML = html;
  }

  // 齿轮：快速改每个规格的单价
  function openPriceSheet() {
    var st = settings();
    var html = '<h3>设置单价' + tip('改了以后，新记的账按新价格算；以前记的账不变。') + '</h3>';
    st.products.forEach(function (p) {
      if (!p.skus.length) return;
      if (p.skus.length > 1) html += '<div class="dd-sub">' + esc(p.name) + '</div>';
      p.skus.forEach(function (s) {
        var nm = s.name && s.name !== '默认' ? s.name : p.name;
        html += '<div class="price-row"><label for="pr_' + s.id + '">' + esc(nm) + '</label>' +
          '<div class="money-in"><span>¥</span><input id="pr_' + s.id + '" data-price="' + s.id + '" inputmode="decimal" autocomplete="off" value="' + yuanInput(s.priceFen) + '"></div>' +
          '<small>/' + esc(p.unit || '份') + '</small></div>';
      });
    });
    html += '<div class="inline2" style="margin-top:16px">' +
      '<button class="btn btn-ghost big" id="prCancel">取消</button>' +
      '<button class="btn btn-red big" id="prOk">保存</button></div>' +
      '<button class="link-btn wide-link" id="prMore">加规格、改名字，去「店铺」</button>';
    openSheet(html);
    $('prCancel').onclick = closeSheet;
    $('prMore').onclick = function () { closeSheet(); show('shop'); };
    $('prOk').onclick = function () {
      var inputs = $('sheet').querySelectorAll('[data-price]'), vals = {}, bad = null;
      inputs.forEach(function (inp) {
        var fen = C.toFen(inp.value);
        if (bad === null && (isNaN(fen) || fen <= 0)) bad = inp;
        vals[inp.dataset.price] = fen;
      });
      if (bad) { toast(bad.closest('.price-row').querySelector('label').textContent + ' 的价格要大于 0'); bad.focus(); return; }
      var changed = 0;
      st.products.forEach(function (p) { p.skus.forEach(function (s) {
        if (vals[s.id] !== undefined && vals[s.id] !== s.priceFen) { s.priceFen = vals[s.id]; changed++; }
      }); });
      S.save(); closeSheet();
      toast(changed ? '单价已保存' : '价格没有变');
      renderToday();
    };
  }

  /**
   * 记一笔卖货。when：什么时候卖的（默认现在）；kind = 'tap' 是点 +1（没出摊会自动开始一趟）。
   * 返回 stall.js 算出来的信息（有没有自动开始出摊）；时间选错了返回 null。
   */
  // 刚点的那一份：卖货按钮下面一直留着，点错了随时撤销（不用赶在提示消失前点）
  var justId = null;
  function justRec() {
    var r = justId && S.get().records.filter(function (x) { return x.id === justId; })[0];
    return r && r.date === bizToday() ? r : null;
  }
  function justHtml() {
    var r = justRec();
    if (!r) return '';
    var f = C.findSku(settings(), r.skuId);
    var nm = r.skuName && r.skuName !== '默认' ? r.skuName : r.productName;
    var what = nm + ' ' + r.qty + ' ' + (f ? f.product.unit || '份' : '份');
    return r.deleted
      ? '<div class="just gone"><span class="j-dot"></span><span class="j-t">已撤销 <b>' + esc(what) + '</b></span><button type="button" data-justredo="1">找回来</button></div>'
      : '<div class="just"><span class="j-dot"></span><span class="j-t">刚记 <b>' + esc(what) + '</b></span><span class="j-a">+' + yuan(r.priceFen * r.qty) + '</span>' +
        '<button type="button" data-justundo="1">' + I.svg('undo', 16) + '撤销</button></div>';
  }
  function addSale(product, sku, qty, when, kind) {
    var f = St.saleFields(when, kind);
    if (f.error) { toast(f.error); return null; }
    if (kind === 'tap') justId = null;
    var rec = S.add(Object.assign({
      type: 'sale', productId: product.id, productName: product.name, skuId: sku.id, skuName: sku.name,
      qty: qty, priceFen: sku.priceFen, costFen: costInfo().bySku[sku.id] || 0
    }, f.fields));
    if (kind === 'tap' && rec) justId = rec.id;
    buzz();
    renderToday();
    return f;
  }

  $('quickButtons').addEventListener('click', function (e) {
    if (e.target.closest('#btnPrices')) { openPriceSheet(); return; }
    if (e.target.closest('#btnAddProd')) { show('shop'); return; }
    if (e.target.closest('[data-justundo]')) { S.remove(justId); hideToast(); renderToday(); return; }
    if (e.target.closest('[data-justredo]')) { S.restore(justId); renderToday(); return; }
    var b = e.target.closest('.sku-tile'); if (!b) return;
    var f = C.findSku(settings(), b.dataset.sku); if (!f) return;
    var res = addSale(f.product, f.sku, 1, null, 'tap');
    // 点到的那一格：红圈荡开、「+1」往上飘一下（手机设了「减少动态效果」就不飘）
    var nb = $('quickButtons').querySelector('[data-sku="' + f.sku.id + '"]');
    if (nb) {
      nb.classList.add('bump');
      var fly = document.createElement('span');
      fly.className = 'st-fly'; fly.setAttribute('aria-hidden', 'true'); fly.textContent = '+1';
      nb.appendChild(fly);
      setTimeout(function () { if (fly.parentNode) fly.parentNode.removeChild(fly); }, 800);
    }
    if (res && res.auto) St.autoToast(res.trip, '+1 ' + label(f.product, f.sku));
    else toast('+1 ' + label(f.product, f.sku));
  });

  $('btnExtra').addEventListener('click', function () {
    openAmountSheet({
      title: '直接登记营业额',
      hint: '忘了点、或者卖了别的，直接填金额，会加进今天的营业额。',
      when: true,
      onSave: function (fen, when) {
        var f = St.saleFields(when, 'extra');
        if (f.error) { toast(f.error); return false; }
        S.add(Object.assign({ type: 'extra', amountFen: fen }, f.fields));
        renderToday();
        if (f.auto) St.autoToast(f.trip, '已登记营业额 ' + yuan(fen));
        else toast('已登记营业额 ' + yuan(fen) + St.whenText(when));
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
      '<h3>一次记好几份</h3>' +
      '<div class="wheels">' +
      '<div class="wheel-col"><div class="wl">数量</div><div class="wheel" id="wQty"></div></div>' +
      '<div class="wheel-col"><div class="wl">商品</div><div class="wheel" id="wProd"></div></div>' +
      '<div class="wheel-col"><div class="wl">规格</div><div class="wheel" id="wSku"></div></div>' +
      '<div class="wheel-frame"></div></div>' +
      '<div class="field" style="margin-top:12px"><label>或者直接输入数量</label>' +
      '<input id="qtyInput" inputmode="numeric" placeholder="例如 12" autocomplete="off"></div>' +
      St.whenChips() +
      '<button class="btn btn-red big wide" id="batchOk"></button>' +
      '<button class="btn btn-ghost big wide" id="batchCancel">取消</button>'
    );

    var getWhen = St.bindWhen();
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
      var when = getWhen();
      var res = addSale(sel.p, sel.s, sel.qty, when, 'batch');
      if (!res) return;
      closeSheet();
      var msg = '已记上 ' + sel.qty + ' ' + (sel.p.unit || '份') + ' ' + label(sel.p, sel.s);
      if (res.auto) St.autoToast(res.trip, msg); else toast(msg + St.whenText(when));
    };
  });

  // ----- 收摊盘点（茶叶蛋这类）：每一趟分开填 -----
  function stockTrip() {
    var trips = C.tripsOn(S.get().records, bizToday());
    return { trip: St.current() || trips[trips.length - 1] || null, n: trips.length };
  }
  function renderStock() {
    var list = skusOf('stock');
    var card = $('stockCard'), tt = stockTrip(), t = tt.trip;
    if (!list.length || !t) { card.hidden = true; return; }   // 还没出摊：开始出摊时就能填带了几个
    card.hidden = false;
    var no = C.tripsOn(S.get().records, t.date).map(function (x) { return x.id; }).indexOf(t.id) + 1;
    var html = '<div class="card-title">收摊盘点' +
      tip('出摊时填带了几个，收摊时填剩几个，自动算卖了多少。每一趟分开填。') + (tt.n > 1 ? '<small>第 ' + no + ' 趟</small>' : '') + '</div>';
    // 一个商品一行算式：带了 − 剩下 = 卖了（和自己数蛋的顺序一样）
    list.forEach(function (x) {
      var r = S.getTripStock(t.id, x.sku.id);
      var brought = r && r.brought ? r.brought : '';
      var noLeft = !r || r.left === null || r.left === undefined;
      var left = noLeft ? '' : r.left;
      var sold = r ? C.stockSold(r) : 0, u = x.product.unit || '个';
      var done = !!brought && !noLeft;
      var out = done
        ? '<b>' + sold + '<small>' + esc(u) + '</small></b><small>' + yuan(sold * x.sku.priceFen) + '</small>'
        : '<b class="none">—</b><small>' + (brought ? '收摊填剩几' + esc(u) : '先填带了几' + esc(u)) + '</small>';
      html += '<div class="stock-row"><div class="stk-h"><span class="stk-ic">' + I.cat(I.forProduct(x.product.name), 30) + '</span>' +
        '<span class="stk-t"><b>' + esc(label(x.product, x.sku)) + '</b><small>' + yuan(x.sku.priceFen) + ' / ' + esc(u) + '</small></span></div>' +
        '<div class="stk-eq">' +
        '<label class="stk-f"><span>带了几' + esc(u) + '</span><input id="sb_' + x.sku.id + '" inputmode="numeric" data-stock="' + x.sku.id + '" data-f="brought" value="' + brought + '" placeholder="填"></label>' +
        '<i class="stk-op" aria-hidden="true">−</i>' +
        '<label class="stk-f"><span>剩下几' + esc(u) + '</span><input id="sl_' + x.sku.id + '" inputmode="numeric" data-stock="' + x.sku.id + '" data-f="left" value="' + left + '" placeholder="填"></label>' +
        '<i class="stk-op" aria-hidden="true">=</i>' +
        '<div class="stk-out' + (done ? ' on' : '') + '" aria-live="polite"><span>卖了</span>' + out + '</div></div>' +
        (r && !noLeft && r.left > r.brought ? '<div class="stk-warn">剩下的比带的还多？再数一下</div>' : '') + '</div>';
    });
    card.innerHTML = html;
  }
  $('stockCard').addEventListener('change', function (e) {
    var inp = e.target.closest('[data-stock]'); if (!inp) return;
    var f = C.findSku(settings(), inp.dataset.stock), t = stockTrip().trip; if (!f || !t) return;
    var row = inp.closest('.stock-row');
    var bv = row.querySelector('[data-f=brought]').value.trim(), lv = row.querySelector('[data-f=left]').value.trim();
    S.setTripStock(t, C.periodOf(t.startTs, settings().periods), St.stockInfo({ product: f.product, sku: f.sku }, {
      brought: parseInt(bv, 10) || 0, left: lv === '' ? null : (parseInt(lv, 10) || 0)
    }));
    renderToday();
  });

  // ----- 采购 -----
  function renderPurchaseButtons() {
    $('purchaseButtons').innerHTML = buyCats().map(function (c) {
      return '<button class="cat" data-cat="' + esc(c[0]) + '"><span class="ci">' + I.cat(c[2], 36) + '</span>' + esc(c[1]) + '</button>';
    }).join('') + '<button class="cat cat-add" data-addcat="1" aria-label="自己加一个分类"><span class="ci">' + I.svg('plus', 28) + '</span>添加</button>';
  }
  $('purchaseButtons').addEventListener('click', function (e) {
    if (e.target.closest('[data-addcat]')) { openCatEditor('buy', function () { renderToday(); }); return; }
    var b = e.target.closest('[data-cat]'); if (!b) return;
    openPurchaseSheet(b.dataset.cat);
  });

  // ----- 自己加分类：起个名字、挑个图标 -----
  var BOOK_NAME = { out: '家里支出', 'in': '家里收入', buy: '摊上进货' };
  function openCatEditor(book, done) {
    var pick = '', fresh = true, typed = '';
    function baseNames() {
      var L = window.Life && window.Life.LIFE;
      var list = book === 'buy' ? PURCHASE_CATS : (L ? L[book] : []);
      return list.map(function (c) { return c[1]; }).concat(customCats(book).map(function (c) { return c[1]; }));
    }
    function draw() {
      var mine = customCats(book);
      openSheet(
        '<h3>加一个常用分类<small class="ce-book">' + BOOK_NAME[book] + '</small></h3>' +
        '<div class="ce-top"><span class="cb cc ce-prev" id="cePrev">' + (pick ? I.cat(pick, 36) : I.svg('plus', 24)) + '</span>' +
          '<div class="field ce-name"><label for="ceName">叫什么</label><input id="ceName" maxlength="4" autocomplete="off" placeholder="最多 4 个字，例如 加油"></div></div>' +
        '<div class="ce-label">挑一个图标</div>' +
        '<div class="ce-pool" id="cePool">' + I.POOL.map(function (k) {
          return '<button type="button" class="ce-ico' + (k === pick ? ' on' : '') + '" data-ico="' + k + '" aria-label="图标 ' + k + '" aria-pressed="' + (k === pick) + '">' + I.cat(k, 34) + '</button>';
        }).join('') + '</div>' +
        (mine.length ? '<div class="ce-label">自己加过的</div><div class="ce-mine">' + mine.map(function (c) {
          return '<span class="ce-chip">' + I.cat(c[2], 22) + esc(c[1]) + '<button type="button" data-cehide="' + esc(c[0]) + '" aria-label="不用「' + esc(c[1]) + '」了">' + I.svg('x', 16) + '</button></span>';
        }).join('') + '</div>' : '') +
        '<div class="inline2" style="margin-top:14px"><button class="btn btn-ghost big" id="ceCancel">取消</button><button class="btn btn-red big" id="ceOk">加上</button></div>'
      );
      var nm = $('ceName');
      if (!fresh) nm.value = typed;
      $('cePool').onclick = function (e) {
        var b = e.target.closest('[data-ico]'); if (!b) return;
        pick = b.dataset.ico;
        this.querySelectorAll('.ce-ico').forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
        $('cePrev').innerHTML = I.cat(pick, 36);
      };
      $('sheet').querySelectorAll('[data-cehide]').forEach(function (b) {
        b.onclick = function () {
          var c = (settings().customCats || []).filter(function (x) { return x.id === b.dataset.cehide; })[0];
          if (!c) return;
          c.hidden = true; S.save();
          typed = nm.value; fresh = false; draw();
          toast('「' + c.name + '」不显示了，以前记的账还在', 3000);
          if (done) done('');
        };
      });
      $('ceCancel').onclick = closeSheet;
      $('ceOk').onclick = function () {
        var name = nm.value.replace(/\s+/g, '');
        if (!name) { toast('先给分类起个名字'); nm.focus(); return; }
        if (name.length > 4) { toast('名字最多 4 个字'); nm.focus(); return; }
        if (!pick) { toast('再挑一个图标'); return; }
        if (baseNames().indexOf(name) >= 0) { toast('已经有「' + name + '」了'); nm.focus(); return; }
        var list = settings().customCats || (settings().customCats = []);
        // 以前加过又藏起来的同名分类，直接拿回来用（老账还连着它）
        var old = list.filter(function (x) { return x.book === book && x.hidden && x.name === name; })[0];
        var id;
        if (old) { old.hidden = false; old.icon = pick; id = old.id; }
        else { id = S.uid('c_'); list.push({ id: id, book: book, name: name, icon: pick }); }
        S.save();
        closeSheet();
        toast('加好了：' + name);
        if (done) done(id);
      };
      if (fresh) setTimeout(function () { nm.focus(); }, 50);
    }
    draw();
  }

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
      '<h3>记一笔：' + name + (cat === 'gas' ? tip('燃气一罐能用好几天，在买的那天记一次就行，选「通用」，账本会自动分摊到每份的成本里。') : '') + '</h3>' +
      '<div class="field"><label>' + (isOther ? '买了什么' : '备注（可不填）') + '</label>' +
      '<input type="text" id="noteInput" placeholder="' + (isOther ? '例如 一次性筷子' : '例如 猪后腿 5 斤') + '" autocomplete="off"></div>' +
      (recent.length ? '<div class="chips">' + recent.map(function (n) { return '<button data-note="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="field"><label>金额（元）</label><input id="amtInput" inputmode="decimal" placeholder="例如 85.5" autocomplete="off"></div>' +
      '<div class="chips">' + [10, 20, 50, 100, 200].map(function (v) { return '<button data-add="' + v + '">+' + v + '</button>'; }).join('') +
      '<button data-add="0">清空</button></div>' +
      '<div class="field"><label>给哪个商品买的' + tip('选了商品，这笔钱只算进它的成本；「通用」按营业额比例分给所有商品；「一次性成本」是摊车、广告这类，不算进当天利润和单份成本，只算进账本总账和回本进度。') + '</label><div class="chips" id="forChips">' +
        '<button data-for=""' + (forPid === '' ? ' class="on"' : '') + '>通用（大家分摊）</button>' +
        st.products.map(function (p) { return '<button data-for="' + p.id + '"' + (forPid === p.id ? ' class="on"' : '') + '>' + esc(p.name) + '</button>'; }).join('') +
        '<button data-for="__once" class="once">一次性成本</button>' +
        '</div></div>' +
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
    };
    $('amtCancel').onclick = closeSheet;
    $('amtOk').onclick = function () {
      var fen = C.toFen(input.value), n = note.value.trim();
      if (isOther && !n) { toast('请写一下买了什么'); note.focus(); return; }
      if (isNaN(fen) || fen <= 0) { toast('请填一个大于 0 的金额'); return; }
      var pr = st.products.filter(function (p) { return p.id === forPid; })[0];
      var once = forPid === '__once';
      S.add({ type: 'purchase', date: bizToday(), category: cat, amountFen: fen, note: n,
              productId: pr ? pr.id : '', productName: pr ? pr.name : '', oneTime: once });
      closeSheet();
      toast('已记：' + name + (n ? '·' + n : '') + ' ' + yuan(fen) + (once ? '（一次性）' : ''));
      renderToday();
    };
  }

  function catName(cat) {
    var c = buyCats(true).filter(function (x) { return x[0] === cat; })[0];
    return c ? c[1] : cat;
  }
  function purchaseText(r) {
    return catName(r.category) + (r.note ? '·' + r.note : '');
  }

  // 列表：最近 3 条直接显示，其余的折叠起来，点一下展开/收起
  var FOLD_AT = 3;
  function foldList(items, open, key) {
    var shown = open ? items : items.slice(0, FOLD_AT);
    var rest = items.length - FOLD_AT;
    var html = shown.join('');
    if (rest > 0) {
      html += '<button class="fold' + (open ? ' open' : '') + '" data-fold="' + key + '">' +
        (open ? '收起' : '查看全部 ' + items.length + ' 笔') + I.svg('down', 16) + '</button>';
    }
    return html;
  }
  function liIcon(icon) { return '<span class="li-ic">' + I.cat(icon, 30) + '</span>'; }

  function renderPurchases() {
    var list = S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === bizToday(); }).reverse();
    var box = $('purchaseList'), sumEl = $('buySum');
    if (!list.length) { sumEl.textContent = '点图标记一笔'; box.innerHTML = '<div class="empty">买了肉、粉这些，点上面的图标记一笔</div>'; return; }
    var total = 0, once = 0;
    var items = list.map(function (r) {
      if (r.oneTime) once += r.amountFen; else total += r.amountFen;
      var c = buyCat(r.category);
      return '<button type="button" class="list-item tap" data-buy="' + r.id + '" aria-label="' + esc(purchaseText(r)) + ' ' + yuan(r.amountFen) + '，点一下改或删">' +
        liIcon(c ? c[2] : 'more') + '<span class="li-main"><span class="li-t">' + esc(purchaseText(r)) +
        (r.productName ? '<span class="ptag">' + esc(r.productName) + '</span>' : '') +
        (r.oneTime ? '<span class="ptag once">一次性</span>' : '') + '</span>' +
        '<span class="li-s">' + hhmm(r.ts) + '</span></span>' +
        '<span class="amt">' + yuan(r.amountFen) + '</span></button>';
    });
    sumEl.innerHTML = '已花 <b>' + yuan(total) + '</b>';
    box.innerHTML = foldList(items, state.openBuys, 'buys') +
      (once ? '<div class="sum-line">另有一次性支出 ' + yuan(once) + '，不算进今天的利润</div>' : '');
  }

  // ----- 今天卖的 -----
  function describe(r) {
    if (r.type === 'sale') return r.qty + ' ' + unitOfProduct(r.productId) + ' ' + r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '');
    if (r.type === 'extra') return '登记营业额';
    return '';
  }
  /** 卖的那一行用什么图标：碗按规格的价格排小、中、大 */
  function saleIcon(r) {
    if (r.type !== 'sale') return 'receipt';
    var f = C.findSku(settings(), r.skuId);
    if (!f) return I.forProduct(r.productName);
    var order = f.product.skus.slice().sort(function (a, b) { return a.priceFen - b.priceFen; });
    return prodIcon(f.product.name, order.indexOf(f.sku), f.product.skus.length);
  }
  function saleTitle(r) {
    if (r.type !== 'sale') return '登记营业额';
    var nm = r.skuName && r.skuName !== '默认' ? r.skuName : r.productName;
    return esc(nm) + '<small>× ' + r.qty + '</small>';
  }
  function renderRecords() {
    var list = S.get().records.filter(function (r) {
      return !r.deleted && r.date === bizToday() && (r.type === 'sale' || r.type === 'extra');
    }).sort(function (a, b) { return (b.at || b.ts || 0) - (a.at || a.ts || 0); });
    var box = $('recordList');
    if (!list.length) { box.innerHTML = '<div class="list-head"><b>今天卖的</b></div><div class="empty">还没开张，点上面的「+」记第一笔</div>'; return; }
    var sum = 0;
    var items = list.map(function (r) {
      var amt = r.type === 'sale' ? r.qty * r.priceFen : r.amountFen;
      sum += amt;
      // 时段小标签 + 几点卖的；补记时只选了时段的，写“补记”。点整行能改时段、删掉
      return '<button type="button" class="list-item tap" data-rec="' + r.id + '" aria-label="' + esc(describe(r)) + ' ' + yuan(amt) + '，点一下改时段或删掉">' +
        liIcon(saleIcon(r)) + '<span class="li-main"><span class="li-t">' + saleTitle(r) + '</span>' +
        '<span class="li-s">' + St.periodTag(r, true) + (r.noTime ? '补记' : hhmm(r.at || r.ts)) + '</span></span>' +
        '<span class="amt up">+' + yuan(amt) + '</span></button>';
    });
    box.innerHTML = '<div class="list-head"><b>今天卖的</b><span>' + list.length + ' 笔 · <b>' + yuan(sum) + '</b></span></div>' +
      foldList(items, state.openSales, 'sales');
  }

  // 删掉一笔卖的：直接删，顶上提示“已删除 xxx”，5 秒内可以撤销
  function delRecord(id) {
    var r = S.get().records.find(function (x) { return x.id === id; });
    if (!r) return;
    var text = r.type === 'purchase' ? purchaseText(r) + ' ' + yuan(r.amountFen)
      : r.type === 'extra' ? '登记营业额 ' + yuan(r.amountFen) : describe(r);
    S.remove(r.id);
    var gone = [r.id];
    // 点 +1 自动开始的那一趟，删到一笔都不剩了（多半是点错了），这一趟也一起删掉
    if (r.trip) {
      var t = S.get().records.find(function (x) { return x.id === r.trip; });
      var rest = S.get().records.some(function (x) { return !x.deleted && x.trip === r.trip && x.type !== 'trip'; });
      if (t && t.auto && !t.endTs && !t.deleted && !rest) { S.remove(t.id); gone.push(t.id); }
    }
    toast('已删除 ' + text, 5000, { label: '撤销', fn: function () {
      gone.forEach(function (id) { S.restore(id); }); renderToday(); toast('已找回 ' + text);
    } });
    renderToday();
  }
  // 点“今天卖的”某一行：看这一笔，改时段或删掉（登记的营业额还能改金额）
  function openRecSheet(id) {
    var r = S.get().records.find(function (x) { return x.id === id; });
    if (!r) return;
    var amt = r.type === 'sale' ? r.qty * r.priceFen : r.amountFen;
    var per = St.PERIOD_NAME[r.session] || '晚市';
    openSheet('<div class="rec-sheet"><h3>这一笔</h3>' +
      '<div class="rs-top"><div class="rs-amt">+' + yuan(amt) + '</div>' +
      '<div class="rs-meta">' + esc(describe(r)) + ' · ' + per + ' ' + (r.noTime ? '补记' : hhmm(r.at || r.ts)) + '</div></div>' +
      (r.type === 'extra' ? '<button class="btn btn-ghost big wide" id="rsEdit">' + I.svg('edit', 20) + '改金额、时段</button>'
        : '<button class="btn btn-ghost big wide" id="rsPer">' + I.svg('clock', 20) + '改时段（现在算' + per + '）</button>') +
      '<button class="btn btn-danger big wide" id="rsDel">' + I.svg('trash', 20) + '删掉这一笔</button>' +
      '<button class="link-btn wide-link muted-link" id="rsCancel">取消</button></div>');
    $('rsCancel').onclick = closeSheet;
    $('rsDel').onclick = function () { closeSheet(); delRecord(r.id); };
    if ($('rsPer')) $('rsPer').onclick = function () { St.openPeriod(r.id); };
    if ($('rsEdit')) $('rsEdit').onclick = function () { closeSheet(); window.Life.edit(r); };
  }

  // ----- 出摊时长（首页填；账本里点开某一天也能补） -----
  var HOUR_ROWS = [['am', '早市', 'sun'], ['pm', '晚市', 'moon'], ['day', '全天', 'clock']];
  function setHours(date, key, h) {
    S.get().records.forEach(function (x) {
      if (!x.deleted && x.type === 'hours' && x.date === date && (x.slot || 'day') === key) S.remove(x.id);
    });
    if (h > 0) {
      var rec = { type: 'hours', date: date, hours: h };
      if (key !== 'day') rec.slot = key;
      S.add(rec);
    }
  }
  /** 早市、晚市各一行：[−] 3.5 小时 [+]。旧版只填过“全天”的，多一行“全天” */
  function hoursRows(date) {
    var by = C.summarizeDay(S.get().records, date, settings()).hoursBy;
    return '<div class="hrs" data-hdate="' + date + '">' + HOUR_ROWS.filter(function (x) {
      return x[0] !== 'day' || by.day;
    }).map(function (x) {
      var v = by[x[0]] || 0;
      return '<div class="hrow"><span class="hname">' + I.svg(x[2], 18) + x[1] + '</span>' +
        '<button class="step" data-hstep="-1" data-hk="' + x[0] + '" aria-label="' + x[1] + '少半小时"' + (v ? '' : ' disabled') + '>' + I.svg('minus', 20, 2.4) + '</button>' +
        '<label class="hval' + (v ? '' : ' zero') + '"><input inputmode="decimal" data-hin="' + x[0] + '" value="' + (v || '') + '" placeholder="0" aria-label="' + x[1] + '几个小时"><span>小时</span></label>' +
        '<button class="step" data-hstep="1" data-hk="' + x[0] + '" aria-label="' + x[1] + '多半小时">' + I.svg('plus', 20, 2.4) + '</button></div>';
    }).join('') + '</div>';
  }
  function afterHours(wrap) {
    var date = wrap.dataset.hdate;
    if (wrap.closest('#sheet') && window.Ledger) { window.Ledger.render(); window.Ledger.openDay(date); }
    else refreshPage();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-hstep]'); if (!b) return;
    var wrap = b.closest('.hrs'), key = b.dataset.hk;
    var by = C.summarizeDay(S.get().records, wrap.dataset.hdate, settings()).hoursBy;
    var h = Math.max(0, Math.min(16, (by[key] || 0) + Number(b.dataset.hstep) * 0.5));
    h = Math.round(h * 2) / 2;
    setHours(wrap.dataset.hdate, key, h);
    afterHours(wrap);
  });
  document.addEventListener('change', function (e) {
    var inp = e.target.closest('[data-hin]'); if (!inp) return;
    var h = Math.round(Number(inp.value || 0) * 10) / 10;
    if (!(h >= 0) || h > 16) { toast('请填 0 到 16 之间的小时数'); inp.value = ''; return; }
    setHours(inp.closest('.hrs').dataset.hdate, inp.dataset.hin, h);
    afterHours(inp.closest('.hrs'));
  });

  // 今日页上的列表：展开/收起；点一行改或删
  document.getElementById('page-today').addEventListener('click', function (e) {
    var f = e.target.closest('[data-fold]');
    if (f) {
      if (f.dataset.fold === 'sales') { state.openSales = !state.openSales; renderRecords(); }
      else { state.openBuys = !state.openBuys; renderPurchases(); }
      return;
    }
    var pt = e.target.closest('[data-per]');
    if (pt) { St.openPeriod(pt.dataset.per); return; }
    var rc = e.target.closest('[data-rec]');
    if (rc) { openRecSheet(rc.dataset.rec); return; }
    var bu = e.target.closest('[data-buy]');
    if (bu) {
      var r = S.get().records.find(function (x) { return x.id === bu.dataset.buy; });
      if (r) window.Life.edit(r);
    }
  });

  // =====================================================
  //  计算器页
  // =====================================================
  // 看板页（board.js）；最下面「算一算」展开时再画原来估算页的内容
  function renderCalc() {
    if (window.Board) window.Board.render(); else renderCalcBody($('page-calc'));
  }
  function renderCalcBody(page) {
    var list = skusOf('sell');
    if (!list.length) { page.innerHTML = '<div class="card empty">还没有“现卖现记”的商品，先去「店铺」添加。</div>'; return; }
    var c = state.calc;
    if (!c.skuId || !C.findSku(settings(), c.skuId)) c.skuId = settings().mainSkuId || list[0].sku.id;

    page.innerHTML =
      '<div class="card"><div class="card-title">' + I.svg('calc', 20) + '卖多少能赚多少' +
      tip('出摊前的估算：每份赚 = 售价 − 单份成本（下面“单份成本”里账本实测的）。首页用的是今天真实花的钱：材料已经买回来了，多卖一份就收回整份的售价，所以首页的“还差几碗”通常比这里少。') + '</div>' +
      '<div class="chips" id="cSkus">' + list.map(function (x) {
        var short = x.product.skus.length > 1 && x.sku.name && x.sku.name !== '默认' ? x.sku.name : x.product.name;
        return '<button data-csku="' + x.sku.id + '"' + (x.sku.id === c.skuId ? ' class="on"' : '') + '>' + esc(short) + '</button>';
      }).join('') + '</div>' +
      '<div class="calc-n">卖<input id="cN" inputmode="numeric" aria-label="卖几份" value="' + c.n + '"><span id="cUnit"></span></div>' +
      '<input type="range" id="cRange" min="0" max="150" value="' + Math.min(c.n, 150) + '" aria-label="卖几份">' +
      '<div id="cResult"></div></div>' +

      '<div class="card"><div class="card-title">' + I.svg('cart', 20) + '进货的钱，卖几份收回来</div>' +
      '<div class="money-in"><span>¥</span><input id="cSpend" inputmode="decimal" placeholder="进货花了多少" aria-label="进货花了多少钱"></div>' +
      '<div id="cSpendRes"></div></div>' +
      '<div class="card" id="cPayback" hidden></div>' +
      '<div class="card" id="cMeasured"></div>';

    if (c.spend === undefined) {
      var todayBuy = C.summarizeDay(S.get().records, today(), settings()).purchaseFen;
      c.spend = todayBuy ? C.fmt(todayBuy) : '';
    }
    $('cSpend').value = c.spend;
    renderMeasured();
    updateCalc();
  }

  // 计算器上的点击和输入（只绑一次）
  $('page-calc').addEventListener('click', function (e) {
    var b = e.target.closest('[data-csku]');
    if (b) {
      state.calc.skuId = b.dataset.csku;
      $('cSkus').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
      updateCalc(); return;
    }
    if (e.target.closest('[data-r]')) onMeasuredClick(e);
  });
  $('page-calc').addEventListener('input', function (e) {
    var c = state.calc, id = e.target.id;
    if (id === 'cSpend') { c.spend = e.target.value; updateBreak(); }
    else if (id === 'cRange') { c.n = Number(e.target.value); $('cN').value = c.n; updateCalc(); }
    else if (id === 'cN') {
      var n = parseInt(e.target.value, 10); if (!(n >= 0)) return;
      c.n = n; $('cRange').value = Math.min(n, 150); updateCalc();
    }
  });

  /** 成本还不准时要补充的一句（和算式合在同一个感叹号里） */
  function costNote(skuId) {
    var ci = costInfo();
    return !ci.known[skuId] ? TIP_NODATA : (!ci.enough ? TIP_SHORT : '');
  }

  function updateCalc() {
    var c = state.calc, st = settings(), ci = costInfo();
    var f = C.findSku(st, c.skuId); if (!f) return;
    var unit = f.product.unit || '份';
    var price = f.sku.priceFen, cost = ci.bySku[f.sku.id];
    var margin = price - cost;
    var profit = C.profitFor(c.n, price, cost, 0);
    $('cUnit').textContent = unit;
    $('cResult').innerHTML =
      '<div class="big-result' + (profit < 0 ? ' neg' : '') + '">' + yuan(profit) + '</div>' +
      '<div class="center muted small">每' + esc(unit) + '赚 ' + yuan(margin) +
      tip(c.n + ' ' + unit + ' × 每' + unit + '赚 ' + yuan(margin) + ' = ' + yuan(profit) + '。每' + unit + '赚 = 售价 ' + yuan(price) + ' − 单份成本 ' + yuan(cost) + '。',
        costNote(f.sku.id)) + '</div>';
    updateBreak();
  }

  /** 两个“回本”：进货的钱卖几份收回来；设备钱还要卖几份赚回来 */
  function updateBreak() {
    var c = state.calc, st = settings(), ci = costInfo();
    var f = C.findSku(st, c.skuId); if (!f) return;
    var unit = f.product.unit || '份';
    var price = f.sku.priceFen, margin = price - ci.bySku[f.sku.id];
    var nm = label(f.product, f.sku);
    var spend = C.toFen(c.spend);
    if (isNaN(spend) || spend <= 0) $('cSpendRes').innerHTML = '';
    else {
      var n = C.ceilDiv(spend, price);
      $('cSpendRes').innerHTML = '<div class="big-result" style="margin-top:12px">' + n + ' ' + esc(unit) + '</div>' +
        '<div class="center muted small">按' + esc(nm) + ' ' + yuan(price) + ' 算' +
        tip('进货 ' + yuan(spend) + ' ÷ 售价 ' + yuan(price) + ' = ' + (spend / price).toFixed(1) + '，向上取整 = ' + n + '。材料已经买回来了，卖一份就收回一份的售价。默认填的是今天记的采购。') + '</div>';
    }

    var pb = C.payback(S.get().records, st, today(), ci.bySku);
    var box = $('cPayback');
    if (pb.investFen <= 0) { box.hidden = true; return; }
    box.hidden = false;
    var ph = '<div class="card-title">' + I.svg('store', 20) + '设备钱还要卖几份赚回来</div>';
    if (pb.reached) ph += '<div class="cheer">设备的钱已经全部赚回来了！</div>';
    else if (margin <= 0) ph += '<div class="muted">每份不赚钱，算不出来。</div>';
    else {
      var left = Math.max(0, pb.leftFen), nb = C.ceilDiv(left, margin);
      ph += '<div class="big-result">' + nb + ' ' + esc(unit) + '</div>' +
        '<div class="center muted small">还差 ' + yuan(left) +
        tip('还差 ' + yuan(left) + ' = 开张设备 ' + yuan(pb.equipmentFen) + (pb.oneTimeFen ? ' + 一次性支出 ' + yuan(pb.oneTimeFen) : '') +
          ' − 已经赚回 ' + yuan(Math.max(0, pb.earnedFen)) + '。再 ÷ ' + esc(nm) + '每份赚 ' + yuan(margin) + '，向上取整。') + '</div>';
    }
    box.innerHTML = ph;
  }

  function renderMeasured() {
    var st = settings(), ci = costInfo(), m = ci.m, n = st.costWindowDays;
    var cats = Object.keys(m.byCategory);
    var how = '不用自己估：按这段时间实际买了多少东西、实际卖了多少，反推每份真正花了多少，调料、打包盒、燃气这些零碎都算进去了。' +
      '标了“给哪个商品买”的钱算给那个商品，“通用”的按营业额比例分摊；每个规格的成本 = 售价 × 这个商品的成本率（大碗卖得贵，算它用料也多）。' +
      (cats.length ? '这段时间：' + cats.map(function (k) { return catName(k) + ' ' + yuan(m.byCategory[k]); }).join('，') + '。' : '') +
      (m.oneTimeFen ? '另有一次性支出 ' + yuan(m.oneTimeFen) + '，不算进单份成本。' : '摊车、招牌这类一次性支出不算进单份成本。');
    var thin = m.days && !ci.enough;
    var html = '<div class="card-title">' + I.svg('chart', 20) + '单份成本' +
      (thin ? '<span class="warn-tag">仅预估</span>' : '') + tip(thin ? TIP_SHORT : '', how) + '</div>' +
      '<div class="mini-seg four" id="mRange">' + [[7, '7天'], [14, '14天'], [30, '30天'], [0, '全部']].map(function (x) {
        return '<button data-r="' + x[0] + '"' + (n === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>';
      }).join('') + '</div>';

    if (m.days === 0) {
      html += '<div class="empty" style="padding:14px 0">这段时间还没有营业记录，记几天账就自动算出来。</div>';
      $('cMeasured').innerHTML = html; return;
    }
    html += '<div class="mstats">' +
      '<div><b>' + m.days + '</b><span>营业天数</span></div>' +
      '<div><b>' + yuan(m.revenueFen) + '</b><span>营业额</span></div>' +
      '<div><b>' + yuan(m.purchaseFen) + '</b><span>买东西</span></div>' +
      '<div><b>' + (m.revenueFen > 0 ? Math.round(m.purchaseFen * 100 / m.revenueFen) : 0) + '%</b><span>成本占比</span></div></div>';

    html += '<table class="mtable"><tr><th>规格</th><th>售价</th><th>单份成本</th><th>每份赚</th></tr>';
    st.products.forEach(function (p) {
      p.skus.forEach(function (s) {
        var inWin = m.bySku[s.id] !== null && m.bySku[s.id] !== undefined;
        var known = ci.known[s.id], cost = ci.bySku[s.id];
        html += '<tr><td>' + esc(label(p, s)) + '</td><td>' + yuan(s.priceFen) + '</td><td><b>' +
          (known ? yuan(cost) : '<span class="muted">—</span>') + '</b>' +
          (known && !inWin ? tip('最近这段时间没卖过，用的是全部记录算出来的成本。') : '') +
          '</td><td>' + (known ? yuan(s.priceFen - cost) : '') + '</td></tr>';
      });
    });
    html += '</table>';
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
    var st = settings();
    var html = '';

    // 货架：每个商品默认收起，点开才改
    html += '<div class="card"><div class="card-title">' + I.svg('tag', 20) + '货架' +
      tip('卖什么、什么规格、多少钱。单份成本不用填，记几天买东西的账，系统会自动算出来。') + '</div>';
    st.products.forEach(function (p, pi) {
      var open = state.openProd === p.id;
      var sum = prodSummary(p);
      html += '<div class="prod-item' + (open ? ' open' : '') + '">' +
        '<button class="prod-sum" data-act="ptoggle" data-p="' + pi + '">' +
        '<span class="ci">' + I.cat(I.forProduct(p.name), 32) + '</span>' +
        '<span class="ps-main"><b>' + esc(p.name) + '</b><small>' + sum + '</small></span>' + I.svg('down', 20) + '</button>';
      if (open) html += prodEditor(p, pi);
      html += '</div>';
    });
    html += '<button class="btn btn-ghost wide" data-act="padd">' + I.svg('plus', 20) + '添加商品</button></div>';

    // 早市、午市、晚市的分界时间；出摊地点（stall.js）
    html += St.shopHtml();

    // 开张投入
    html += '<div class="card"><div class="card-title">' + I.svg('store', 20) + '开张投入' +
      tip('开张时买设备花的钱，用来算账本页的回本进度。以后再买摊车、打广告，在「今日」记一笔时选「一次性成本」，会自动加进回本进度。') + '</div>' +
      '<div class="money-in"><span>¥</span><input inputmode="decimal" data-act="equip" value="' + yuanInput(st.equipmentFen) + '" placeholder="开张设备花了多少" aria-label="开张设备花了多少钱"></div></div>' +
      '<div class="card" id="aiCard"></div>' +
      '<div class="card" id="backupCard"></div>';
    var errs = (S.get().errors || []).length;
    html += '<div class="ver-line">随摊记 ' + VERSION +
      (errs ? ' · 记到 ' + errs + ' 次出错' + tip('出错的记录会跟着备份文件一起导出。遇到问题时，把备份发给帮你弄账本的人，就能查到是哪里出错。') : '') + '</div>';

    $('page-shop').innerHTML = pageHead('店铺', '', '<div class="head-sub">卖什么、多少钱、备份都在这里，改完自动保存</div>') +
      '<div class="pbody">' + html + '</div>';
    renderBackup();
    if (window.AI) window.AI.renderShopCard();
  }

  // 收起时显示的一行：“小碗 ¥10 · 中碗 ¥13” / “收摊盘点 · ¥2.5/个”
  function prodSummary(p) {
    return p.mode === 'stock'
      ? '收摊盘点 · ' + p.skus.map(function (s) { return yuan(s.priceFen) + '/' + esc(p.unit || '个'); }).join('、')
      : p.skus.map(function (s) { return (s.name && s.name !== '默认' ? esc(s.name) + ' ' : '') + yuan(s.priceFen); }).join(' · ');
  }

  function prodEditor(p, pi) {
    var st = settings(), ci = costInfo();
    var unit = p.mode === 'stock' ? (p.unit || '个') : (p.unit || '份');
    var html = '<div class="prod-edit">' +
      '<div class="inline2" style="grid-template-columns:2fr 1fr"><div class="field"><label>名称</label><input type="text" data-act="pname" data-p="' + pi + '" value="' + esc(p.name) + '"></div>' +
      '<div class="field"><label>单位</label><input type="text" data-act="punit" data-p="' + pi + '" value="' + esc(p.unit || '') + '" placeholder="碗/笼/个"></div></div>' +
      '<div class="mode-switch">' +
      '<button data-act="pmode" data-p="' + pi + '" data-v="sell"' + (p.mode === 'sell' ? ' class="on"' : '') + '>卖一份点一下</button>' +
      '<button data-act="pmode" data-p="' + pi + '" data-v="stock"' + (p.mode === 'stock' ? ' class="on"' : '') + '>收摊盘点</button></div>';

    p.skus.forEach(function (s, si) {
      var isMain = st.mainSkuId === s.id;
      html += '<div class="sku-row"><div class="sku-head">' +
        '<input type="text" data-act="sname" data-p="' + pi + '" data-s="' + si + '" value="' + esc(s.name) + '" placeholder="规格，如 中碗" aria-label="规格名">' +
        (p.mode === 'sell' ? '<button class="star' + (isMain ? ' on' : '') + '" data-act="main" data-p="' + pi + '" data-s="' + si + '">' + (isMain ? '★ 主打' : '设为主打') + '</button>' : '') +
        (p.skus.length > 1 ? '<button class="x" data-act="sdel" data-p="' + pi + '" data-s="' + si + '" aria-label="删除这个规格">' + I.svg('x', 18) + '</button>' : '') +
        '</div>' +
        '<div class="inline2" style="margin-top:8px">' +
        '<div class="field"><label>售价（元/' + esc(unit) + '）</label><input inputmode="decimal" data-act="sprice" data-p="' + pi + '" data-s="' + si + '" value="' + yuanInput(s.priceFen) + '"></div>' +
        '<div class="field"><label>单份成本' + (ci.known[s.id] ? (ci.enough ? '' : tip(TIP_SHORT)) : tip(TIP_NODATA)) + '</label><div class="cost-result">' +
        (ci.known[s.id] ? yuan(ci.bySku[s.id]) : '<span class="muted">还没数据</span>') + '</div></div></div></div>';
    });
    html += '<div class="prod-foot">' +
      '<button class="link-btn" data-act="sadd" data-p="' + pi + '">' + I.svg('plus', 16) + '添加规格</button>' +
      (st.products.length > 1 ? '<button class="link-btn muted-link" data-act="pdel" data-p="' + pi + '">删除这个商品</button>' : '') +
      '</div></div>';
    return html;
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
    else if (act === 'equip') { if (isNaN(fen) || fen < 0) bad = true; else st.equipmentFen = fen; }
    el.style.borderColor = bad ? 'var(--red)' : '';
    if (bad) return;
    S.save();
    // 收起时那一行（名字 + 价格）跟着变，不重画整页（不然光标会跳）
    var item = el.closest('.prod-item');
    if (item && p) {
      item.querySelector('.ps-main b').textContent = p.name;
      item.querySelector('.ps-main small').innerHTML = prodSummary(p);
    }
  });

  // 点按钮：改结构（加/删商品、切换方式），改完重画整页
  $('page-shop').addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el || el.tagName === 'INPUT') return;
    var act = el.dataset.act, st = settings();
    var pi = Number(el.dataset.p), si = Number(el.dataset.s);
    var p = st.products[pi], s = p && p.skus[si];
    if (act === 'ptoggle') { state.openProd = state.openProd === p.id ? null : p.id; renderShop(); return; }
    if (act === 'pmode') {
      p.mode = el.dataset.v;
      if (p.mode === 'stock' && p.skus.length === 1 && !p.skus[0].name) p.skus[0].name = '默认';
    } else if (act === 'main') st.mainSkuId = s.id;
    else if (act === 'sadd') p.skus.push(S.defaultSku('', 0));
    else if (act === 'sdel') { if (!confirm('删除规格「' + (s.name || '未命名') + '」？\n以前记过的账不受影响。')) return; p.skus.splice(si, 1); }
    else if (act === 'padd') {
      var np = { id: S.uid('p_'), name: '新商品', mode: 'sell', unit: '份', skus: [S.defaultSku('默认', 0)] };
      st.products.push(np); state.openProd = np.id;
    }
    else if (act === 'pdel') { if (!confirm('删除商品「' + p.name + '」？\n以前记过的账不受影响。')) return; st.products.splice(pi, 1); }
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
    var keep = state.persisted === true ? '已开启长期保存' : state.persisted === false ? '浏览器没有同意长期保存' : '';
    var html = '<div class="card-title">' + I.svg('save', 20) + '备份数据' +
      tip('账本只存在这部手机的这个浏览器里，清除浏览器的“Cookie 和网站数据”、换手机都会丢。导出的备份文件发到微信「文件传输助手」存着，丢了可以导入找回。家里几部手机都在记账的话，互相导入、选“合并”，就能把账凑到一起。') + '</div>' +
      '<div class="bk-row"><span>上次备份</span><b class="' + (needBackup() ? 'up' : '') + '">' + (d === null ? '还没备份过' : d === 0 ? '今天' : d + ' 天前') + '</b></div>' +
      (keep ? '<div class="bk-row"><span>手机自动清理' +
        tip(state.persisted ? keep + '：手机空间不够时，浏览器不会自动删掉账本。但如果人手动清除浏览器数据，还是会删，所以仍然要备份。' : keep + '：手机空间不够时浏览器可能自动清理，更要记得常备份。') +
        '</span><b>' + (state.persisted ? '不会清掉账本' : '可能会清') + '</b></div>' : '') +
      '<div class="inline2" style="margin-top:12px"><button class="btn btn-red big" id="btnExport">导出备份</button>' +
      '<button class="btn btn-ghost big" id="btnImport">导入备份</button></div>' +
      '<input type="file" id="importFile" accept=".json,application/json" hidden>' +
      '<button class="link-btn wide-link muted-link" style="margin-top:6px" id="btnClear">清空所有记账记录</button>';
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
    var name = '随摊记备份-' + today() + '.json';
    var phone = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var file = typeof File === 'function' ? new File([text], name, { type: 'application/json' }) : null;
    function done(msg) { S.markBackup(); toast(msg, 3000); refreshPage(); }
    function download() {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      done('备份文件已保存：' + name);
    }
    // 手机上优先弹出“分享”，可以直接发到微信
    if (phone && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).then(function () { done('备份已发出'); })
        .catch(function (err) {
          if (err && err.name === 'AbortError') toast('没有发出去，这次还没备份上', 2500);
          else download();
        });
    } else {
      download();
    }
  }

  // 备份完，刷新当前这一页（提醒消失、时间更新）
  function refreshPage() {
    if (state.page === 'today') renderToday();
    else if (state.page === 'shop') renderShop();
    else if (state.page === 'ledger' && window.Ledger) window.Ledger.render();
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
  /** 分类小圆：有彩色图标就用彩色的（底色统一浅米色），没有的退回线条图标 + 原来的色调 */
  function cb(icon, tone, size) {
    size = size || 24;
    if (I.hasCat && I.hasCat(icon)) return '<span class="cb cc t-' + tone + '">' + I.cat(icon, Math.round(size * 1.3)) + '</span>';
    return '<span class="cb t-' + tone + '">' + I.svg(icon, size) + '</span>';
  }
  /** 商品图标：碗按价格从便宜到贵用小、中、大碗 */
  function prodIcon(name, rank, n) {
    var k = I.forProduct(name);
    if (k === 'soup' && n > 1) { var t = rank / (n - 1); return t < 0.34 ? 'small' : t > 0.66 ? 'large' : 'medium'; }
    return k;
  }
  window.App = {
    $: $, esc: esc, yuan: yuan, today: today, bizToday: bizToday, settings: settings, toast: toast, hhmm: hhmm, SESSION_NAME: SESSION_NAME,
    costInfo: costInfo, renderCalcBody: renderCalcBody, catName: catName, openSheet: openSheet, closeSheet: closeSheet, purchaseText: purchaseText, unitOfProduct: unitOfProduct,
    mainUnit: mainUnit, tip: tip, pageHead: pageHead, heroBlock: heroBlock, statsBlock: statsBlock, moneyB: moneyB, ring: ring, bigMoney: bigMoney, hoursRows: hoursRows, ic: I.svg, cb: cb, customCats: customCats, buyCats: buyCats, buyCat: buyCat, openCatEditor: openCatEditor, prodIcon: prodIcon, mascot: I.mascot, TIP_SHORT: TIP_SHORT, needBackup: needBackup, daysSinceBackup: daysSinceBackup,
    show: function (p) { show(p); }, page: function () { return state.page; },
    PURCHASE_CATS: PURCHASE_CATS,
    // 在别处（比如「+」记一笔）记完账后，把当前页面重画一遍，不跳回顶部
    refresh: function () {
      if (state.page === 'today') renderToday();
      else if (state.page === 'ledger' && window.Ledger) window.Ledger.render();
      else if (state.page === 'calc') renderCalc();
      else if (state.page === 'shop') renderShop();
      if (window.AI) window.AI.refresh();
    }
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
    var b = e.target.closest('button'); if (!b) return;
    if (b.id === 'btnAdd') {
      // 出摊中、或者在账本页看着经营账本时，默认记经营账；其他时候用上次记的那个账本
      var biz = !!St.current() || (state.page === 'ledger' && window.Ledger && window.Ledger.book() === 'biz');
      window.Life.open({ book: biz ? 'biz' : '' });
      return;
    }
    show(b.dataset.page);
  });

  // 手机锁屏再打开时（可能已经过了零点），刷新一下
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.page === 'today') renderToday();
  });

  // 请浏览器把账本标成“重要数据”：手机空间不够时不会自动清掉（挡不住人手动清，所以还要备份）
  if (navigator.storage && navigator.storage.persisted) {
    navigator.storage.persisted().then(function (ok) {
      return ok || (navigator.storage.persist ? navigator.storage.persist() : false);
    }).then(function (ok) {
      state.persisted = !!ok;
      if (state.page === 'shop') renderShop();
    }).catch(function () {});
  }

  // =====================================================
  //  新版本提示：手机里用的是旧版、后台已经下好新版时，底部弹一条「有新版本了」，点「刷新」才换
  //  （不自动刷新：免得正在填数的时候页面突然跳掉）
  // =====================================================
  var VER_KEY = 'zhangben-ver';   // 上次打开的是哪个版本：换了版本后提示一句「已经是新版本了」
  function setupUpdate() {
    try {
      var last = localStorage.getItem(VER_KEY);
      if (last && last !== VERSION) setTimeout(function () { toast('已经换成新版本了'); }, 600);
      localStorage.setItem(VER_KEY, VERSION);
    } catch (e) { /* 存不了就不提示 */ }
    if (!('serviceWorker' in navigator) || !/^https?:/.test(location.protocol)) return;
    var SWV = 'zhangben-' + VERSION, want = false, lastCheck = Date.now();
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (want) location.reload(); });
    // 问后台下好的那一份是哪个版本
    function ask(w) {
      return new Promise(function (res) {
        var ch = new MessageChannel(), t = setTimeout(function () { res(null); }, 2000);
        ch.port1.onmessage = function (e) { clearTimeout(t); res(e.data); };
        try { w.postMessage('version', [ch.port2]); } catch (e) { clearTimeout(t); res(null); }
      });
    }
    function check(reg) {
      var w = reg.waiting;
      if (!w || !navigator.serviceWorker.controller) return;
      ask(w).then(function (v) {
        if (v === SWV) w.postMessage('skip');   // 这个页面本来就是新版，只是离线那份还没换：悄悄换上，不用提示
        else showUpdate(w);
      });
    }
    function showUpdate(w) {
      var bar = $('updateBar');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'updateBar'; bar.className = 'update-bar'; bar.setAttribute('role', 'status');
        document.body.appendChild(bar);
      }
      bar.innerHTML = '<span class="ub-ic">' + I.svg('refresh', 20) + '</span><span class="ub-t"><b>有新版本了</b><small>点刷新就换上，记的账不会丢</small></span>' +
        '<button type="button" class="ub-go" id="ubGo">刷新</button>' +
        '<button type="button" class="ub-x" id="ubX" aria-label="先不刷新">' + I.svg('x', 16) + '</button>';
      bar.hidden = false;
      $('ubGo').onclick = function () {
        want = true; $('ubGo').disabled = true; $('ubGo').textContent = '正在换…';
        w.postMessage('skip');
        setTimeout(function () { location.reload(); }, 3000);   // 万一没反应，3 秒后直接刷新
      };
      $('ubX').onclick = function () { bar.hidden = true; };   // 下次回到这个页面再提醒
    }
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      check(reg);
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing; if (!nw) return;
        nw.addEventListener('statechange', function () { if (nw.state === 'installed') check(reg); });
      });
      // 放在后台很久的页面，切回来时看看网上有没有新版（最多 10 分钟问一次）
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) return;
        if (Date.now() - lastCheck > 10 * 60000) { lastCheck = Date.now(); reg.update().catch(function () {}); }
        check(reg);
      });
    }).catch(function () {});
  }

  renderToday();
  setupUpdate();
})();
