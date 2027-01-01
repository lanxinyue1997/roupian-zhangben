/*
 * app.js —— 页面上的按钮点了之后做什么
 * 算钱交给 calc.js，存数据交给 store.js，这里只管“显示”和“响应点击”。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, I = window.Icons;
  S.load();

  // 版本号：和 sw.js 里的 VERSION 一起改（calc.test.js 会检查两边一致）
  var VERSION = 'v30';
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
  var CHEERS = ['今天辛苦了，再收的都是额外的', '今天这锅汤没白熬', '太厉害了，收摊前再冲一把'];

  var state = {
    page: 'today',
    lastGoalReached: null,
    openSales: false,      // “今天卖的”有没有展开
    openBuys: false,       // “今天买的”有没有展开
    openProd: null,        // 经营中台里展开的是哪个商品
    persisted: null,       // 浏览器有没有同意“长期保存”（null = 不知道/不支持）
    bannerOff: null,       // 首页备份提醒被关掉的日期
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

  // ---------- 预估利润：按「成本大概占几成」估，没说过就不估 ----------
  function costPct() { return C.costPct(settings()); }
  /** 预估利润后面的小感叹号写什么 */
  function costRule() {
    var c = settings().costPct, p = costPct();
    if (p === null) return '';
    return '预估利润 = 营收 ×（100% − 成本占 ' + p + '%）。这个 ' + p + '% 是' + (c.by === 'ai' ? '小管家看着账本估的' : '你自己填的') +
      (c.why ? '：' + c.why : '') + '。只是个大概数，点那个数字可以改。';
  }
  /** 显示预估利润的地方都用它：估过就是「约¥122」，没估过就是「估一下」，点了都能改 */
  function profitHtml(revenueFen) {
    var v = C.estProfit(revenueFen, settings());
    return '<button type="button" class="est-btn' + (v === null ? ' none' : '') + '" data-cost="1" aria-label="' + (v === null ? '还没估过成本，点一下估一下' : '预估利润大约 ' + yuan(v) + '，点一下改成本占几成') + '">' +
      (v === null ? '估一下' : '<i>约¥</i>' + C.fmt(Math.round(v / 100) * 100)) + '</button>';
  }
  /** 成本大概占几成：自己填，或者让小管家看着账本估 */
  function openCost() {
    var c = settings().costPct, cur = costPct();
    var t = C.summarizeRange(S.get().records, settings(), '0000-00-00', today()).totals;
    var real = t.revenueFen > 0 && t.purchaseFen > 0 ? Math.round(t.purchaseFen * 100 / t.revenueFen) : null;
    openSheet(
      '<h3>成本大概占几成？</h3>' +
      '<div class="hint" style="margin-bottom:10px">每收 100 元，肉、粉、调料、煤气这些大概要花多少？凭感觉填就行。</div>' +
      '<div class="chips" id="cpChips">' + [30, 40, 50, 60, 70].map(function (v) {
        return '<button type="button" data-cp="' + v + '"' + (v === cur ? ' class="on"' : '') + '>' + v + ' 元</button>';
      }).join('') + '</div>' +
      '<div class="field"><label for="cpInput">或者自己填（元）</label><input id="cpInput" inputmode="numeric" autocomplete="off" placeholder="例如 45" value="' + (cur === null ? '' : cur) + '"></div>' +
      '<div class="cp-note" id="cpNote"></div>' +
      '<button type="button" class="btn btn-soft big wide" id="cpAi">' + I.svg('spark', 20) + '让小管家看着账本估</button>' +
      '<div class="inline2" style="margin-top:10px"><button class="btn btn-ghost big" id="cpCancel">取消</button><button class="btn btn-red big" id="cpOk">就按这个</button></div>' +
      (cur === null ? '' : '<button class="link-btn wide-link muted-link" id="cpOff">不估了，只看营收</button>')
    );
    var inp = $('cpInput');
    function note() {
      var v = parseInt(inp.value, 10);
      $('cpNote').innerHTML = (v >= 0 && v <= 100 ? '收 ¥100，大概赚 <b>¥' + (100 - v) + '</b>。' : '') +
        (real === null ? '' : '从开张到现在，买材料花的是收的 ' + real + '%' + (real > 60 ? '（刚开张囤货多，会偏高）' : '') + '。');
      $('cpChips').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.cp) === v); });
    }
    inp.oninput = note; note();
    $('cpChips').onclick = function (e) { var b = e.target.closest('[data-cp]'); if (!b) return; inp.value = b.dataset.cp; note(); };
    $('cpCancel').onclick = closeSheet;
    $('cpAi').onclick = function () { closeSheet(); window.AI.open({ ask: '帮我看着账本估一下，成本大概占几成？' }); };
    if ($('cpOff')) $('cpOff').onclick = function () { setCost(null); closeSheet(); toast('好的，只看营收'); window.App.refresh(); };
    $('cpOk').onclick = function () {
      var v = parseInt(inp.value, 10);
      if (!(v >= 0 && v <= 100)) { toast('请填 0 到 100 之间的数'); inp.focus(); return; }
      if (!c || c.pct !== v) setCost(v, 'me');
      closeSheet(); toast('好的，按成本占 ' + v + '% 估'); window.App.refresh();
    };
  }
  function setCost(pct, by, why) {
    if (pct === null || pct === undefined) delete settings().costPct;
    else { settings().costPct = { pct: pct, by: by || 'me', ts: Date.now() }; if (why) settings().costPct.why = String(why).slice(0, 80); }
    S.save();
  }
  document.addEventListener('click', function (e) { if (e.target.closest('[data-cost]')) openCost(); });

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
    var day = C.summarizeDay(S.get().records, bd, settings(), { now: Date.now() });
    renderBanner();
    renderPurchaseButtons();
    St.renderBar();
    renderQuick(day);
    renderRecords(day);
    renderBoard(day);
    renderStock();
    renderPurchases();
    St.askStale(false);
  }

  // 首页顶上的备份提醒：晚上 6 点后今天记过账还没备份，或者 7 天没备份，就出来
  function renderBanner() {
    var box = $('backupBanner'), now = new Date(), td = bizToday();
    // 出摊中不出来，免得把卖货按钮挤下去；收摊后再提醒
    if (St.current()) { box.hidden = true; box.innerHTML = ''; return; }
    var ts = S.get().lastBackupTs;
    var doneToday = ts && (function (d) {
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    })(new Date(ts));
    var hasToday = S.get().records.some(function (r) {
      return !r.deleted && r.date === td && (r.type === 'sale' || r.type === 'extra' || r.type === 'stock' || r.type === 'purchase');
    });
    var evening = hasToday && (now.getHours() >= 18 || td !== today()) && !doneToday;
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

  // ----- 颜色的意思，全 App 一个规矩（颜色本身在 style.css 的 .c-x）-----
  // r 红 = 收进来的；a 琥珀 = 花出去的、早市；p 莓红 = 赚的（赔了用绿 g）；v 紫 = 卖了几份、晚市；o 橘红 = 午市
  var PER_TONE = { am: 'a', noon: 'o', pm: 'v' };
  var SKU_TONES = ['a', 'r', 'v', 'g', 'p', 'n', 'o', 'y'], PLACE_TONES = ['p', 'a', 'v', 'g', 'r', 'n'];
  /** 每个规格一个固定的颜色：首页的格子、今天卖的、看板的条都用它，一眼对得上 */
  function skuTone(id) {
    var i = 0, hit = -1;
    settings().products.forEach(function (p) { p.skus.forEach(function (s) { if (s.id === id) hit = i; i++; }); });
    return hit < 0 ? 'n' : SKU_TONES[hit % SKU_TONES.length];
  }
  /** 每个地点一个固定的颜色（按加进来的先后） */
  function placeTone(name) {
    var i = (settings().places || []).map(function (p) { return p.name; }).indexOf(name);
    return i < 0 ? 'n' : PLACE_TONES[i % PLACE_TONES.length];
  }
  /** 圆环图：list = [[名字, 占比 0–1], ...]，最多 5 样，剩下的合成一段「另外几类」；中间写最大的那样。color(i) 给下面的长条用同一个颜色 */
  var PIE = ['#d6362b', '#f5a01c', '#8a5bd0', '#f08fb4', '#a8693a', '#dccbbb'];
  function pieColor(i) { return PIE[Math.min(i, 5)]; }
  function pctText(x) { return x > 0 && x < 0.01 ? '不到 1%' : Math.round(x * 100) + '%'; }
  function donut(list) {
    var five = list.slice(0, 5), rest = 1 - five.reduce(function (n, x) { return n + x[1]; }, 0), at = 0, P = 2 * Math.PI * 52;
    var arcs = five.map(function (x) { return x[1]; });
    if (list.length > 5 && rest > 0) arcs.push(rest);
    return '<div class="dn"><svg class="donut" viewBox="0 0 140 140" role="img" aria-label="各占多少">' + arcs.map(function (s, i) {
      var len = Math.max(1, s * P - (arcs.length > 1 ? 2.4 : 0));
      var o = '<circle cx="70" cy="70" r="52" fill="none" stroke="' + PIE[i] + '" stroke-width="23" stroke-dasharray="' + len.toFixed(1) + ' ' + (P - len).toFixed(1) + '" stroke-dashoffset="' + (-at * P).toFixed(1) + '" transform="rotate(-90 70 70)"/>';
      at += s; return o;
    }).join('') + '<text x="70" y="64" text-anchor="middle" class="d1">' + esc(list[0][0].slice(0, 5)) + '</text><text x="70" y="89" text-anchor="middle" class="d2">' + pctText(list[0][1]) + '</text></svg><ul>' +
      five.map(function (x, i) { return '<li><i style="background:' + PIE[i] + '"></i><span>' + esc(x[0]) + '</span><b>' + pctText(x[1]) + '</b></li>'; }).join('') +
      (arcs.length > 5 ? '<li><i style="background:' + PIE[5] + '"></i><span>另外 ' + (list.length - 5) + ' 类</span><b>' + pctText(rest) + '</b></li>' : '') + '</ul></div>';
  }
  /** 小标题前面的彩色图标章 */
  function badge(icon, tone) { return '<span class="bdg c-' + tone + '">' + I.svg(icon, 18, 2.1) + '</span>'; }
  /** 一张卡的标题：图标章 + 字 + 小感叹号 + 右边的小字 */
  function cardTitle(icon, tone, title, tipText, small) {
    return '<div class="card-title">' + badge(icon, tone) + '<span class="ct-t">' + title + '</span>' + (tipText ? tip(tipText) : '') + (small ? '<small>' + small + '</small>' : '') + '</div>';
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
  /** 顶栏里的一排彩色小块：[[名字, 数, 颜色, 图标], ...] */
  function statsBlock(items) {
    return '<div class="h-stats' + (items.length === 2 ? ' two' : '') + '">' + items.map(function (x) {
      return '<div class="c-' + (x[2] || 'r') + '"><small>' + x[0] + '</small><b>' + x[1] + '</b>' + (x[3] ? '<span class="hs-i" aria-hidden="true">' + I.svg(x[3], 38, 2) + '</span>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function moneyB(fen) { return (fen < 0 ? '−' : '') + '<i>¥</i>' + C.fmt(Math.abs(fen)); }

  function renderBoard(day) {
    var st = settings(), mu = mainUnit();
    var g = C.progress(day, st);
    var justReached = g && g.reached && state.lastGoalReached === false;

    // ===== 红顶：今天营收（最大）+ 目标环；下面三个数，预估利润放最后 =====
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
    var hourly = day.revenueFen > 0 && day.hours >= 0.5;
    var totTip = day.total ? '<span class="tag-est">登记的</span>' + tip('这是你登记的「今天一共收了」' + yuan(day.total.amountFen) + '。' +
      (day.revenueFen !== day.total.amountFen ? '登记完又接着卖了 ' + yuan(day.revenueFen - day.total.amountFen) + '，加在一起。' : '之前一碗一碗点的、补记的都包在里面了，不会重复算。')) : '';
    $('hero').innerHTML = '<div class="hero"><div class="h-l">' +
      '<div class="h-lbl">今天营收' + totTip + '</div>' +
      '<div class="h-num">' + bigMoney(day.revenueFen) + '</div></div>' + ringHtml + '</div>' +
      statsBlock([['卖了', day.totalItems + '<i class="u">份</i>', 'v', 'soup'], ['买材料', moneyB(day.purchaseFen + day.fixedFen), 'a', 'cart']].concat(
        // 没说过成本占几成的，就不摆这一格（在「店铺 → 更多设置」里填，或者问小管家）
        costPct() === null ? [] : [['预估利润' + tip(costRule()), profitHtml(day.revenueFen), 'p', 'rise']]));

    // 卖了几份在红顶和每个格子上都有，这里只放目标
    var html = '';
    // 目标：碗里的汤跟着涨，满了冒热气、盖个「达成」章（整块可以点，点了改目标）
    if (g) {      // 没设目标的，红顶右边的圈圈点一下就能设
      var targetText = g.type === 'bowls' ? g.target + ' ' + esc(mu) : yuan(g.targetFen);
      var head = '<span class="goal-head"><span class="gt">今天目标 ' + targetText +
        (g.todayOnly ? '（只限今天）' : '') + '</span><span class="edit">改' + I.svg('edit', 14) + '</span></span>';
      if (g.reached) {
        var more = g.type === 'bowls' ? g.done - g.target : -g.gapFen;
        var sub = more > 0
          ? (g.type === 'bowls' ? '已经多卖了 <b>' + more + '</b> ' + esc(mu) + '，' : '已经多收了 <b>' + yuan(more) + '</b>，') + CHEERS[new Date().getDate() % CHEERS.length]
          : CHEERS[new Date().getDate() % CHEERS.length];
        html += '<div class="card sum-card"><button class="goal-box done' + (justReached ? ' pop' : '') + '" data-goal="1"><span class="gb-art">' + I.bowl(1, 'happy', 78) +
          '<span class="stamp">达成</span></span><span class="gb-txt">' + head +
          '<span class="done-title">目标达成！</span><span class="done-sub">' + sub + '</span></span></button></div>';
      } else {
        var lvl = g.ratio > 0 ? 0.12 + 0.88 * Math.min(1, g.ratio) : 0;
        var left = g.type === 'bowls'
          ? '还差<b>' + g.bowlsLeft + '</b>' + esc(mu)
          : '还差<b>' + yuan(g.gapFen) + '</b>' + (g.bowlsLeft === null ? '' : '<span class="gl-b">约 ' + g.bowlsLeft + ' ' + esc(mu) + '</span>');
        html += '<div class="card sum-card"><button class="goal-box" data-goal="1"><span class="gb-art">' + I.bowl(lvl, g.ratio > 0 ? 'smile' : 'flat', 78) + '</span>' +
          '<span class="gb-txt">' + head + '<span class="goal-left">' + left + '</span></span></button></div>';
      }
    }

    // 今天出了哪几趟：先一条时间线（几点在摆、几点卖得多），下面每趟一行（点了能改时间、地点）
    if (day.trips.length) {
      // 不到 1 小时写“共 20 分”；不到半小时不算每小时收多少（刚出摊几分钟，除出来的数没意义）
      var mins = day.trips.reduce(function (n, t) { return n + C.tripMinutes(t, Date.now()); }, 0);
      var hrs = day.hours > 0 ? '<i class="opt">共 ' + (day.hours < 1 ? Math.round(mins) + ' 分钟' : day.hours + ' 小时') +
        (hourly ? ' · </i>每小时收 <b>' + yuan(Math.round(day.revenueFen / day.hours / 100) * 100) + '</b>' : '</i>') : '';
      html += '<div class="card trips-card">' + cardTitle('pin', 'p', '今天出摊', '点「开始出摊」「收摊」自动记时间，出摊时长 = 每一趟的收摊时间 − 出摊时间，加起来。每小时收 = 今天营收 ÷ 出摊时长。上面的小柱子是每一小段时间卖了几份：刚出摊时 15 分钟一根，摆久了半小时、一小时一根（补记的没有钟点，不画）。点某一趟可以改时间和地点。', hrs) + St.timeline(day.trips, bizToday()) + St.tripRows(day.trips) + '</div>';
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
    var cur = C.goalOf(day.goal) || C.goalOf(st.goal) || { type: 'revenue' };
    var g = { type: cur.type, revenueFen: cur.revenueFen || 0, bowls: cur.bowls || 0 };
    var everyday = false;
    var mu = mainUnit();

    function draw() {
      var isB = g.type === 'bowls';
      var quick = isB ? [30, 50, 80, 100, 150] : [300, 500, 800, 1000, 1500];
      openSheet(
        '<h3>今天的目标</h3>' +
        '<div class="mode-switch">' +
        '<button data-gt="revenue"' + (!isB ? ' class="on"' : '') + '>收多少钱</button>' +
        '<button data-gt="bowls"' + (isB ? ' class="on"' : '') + '>卖多少' + esc(mu) + '</button></div>' +
        '<div class="field"><label>' + (isB ? '目标' + esc(mu) + '数（' + esc(mainProductName()) + '，各规格合计）' : '今天想收多少（元）') + '</label>' +
        '<input id="goalInput" inputmode="' + (isB ? 'numeric' : 'decimal') + '" value="' + (isB ? (g.bowls || '') : yuanInput(g.revenueFen)) + '" autocomplete="off"></div>' +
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
        else { var f = C.toFen(this.value); g.revenueFen = isNaN(f) ? 0 : f; }
      };
      $('sheet').querySelectorAll('[data-gt]').forEach(function (b) {
        b.onclick = function () { g.type = b.dataset.gt; draw(); };
      });
      $('sheet').querySelectorAll('[data-q]').forEach(function (b) {
        b.onclick = function () {
          var v = Number(b.dataset.q);
          if (isB) g.bowls = v; else g.revenueFen = v * 100;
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
        if ((isB && !(g.bowls > 0)) || (!isB && !(g.revenueFen > 0))) { toast('请填一个大于 0 的目标'); return; }
        if (everyday) { st.goal = { type: g.type, revenueFen: g.revenueFen, bowls: g.bowls }; S.save(); }
        // 今天也记一条，盖掉之前“只限今天”的目标
        S.add({ type: 'goal', date: bizToday(), goalType: g.type, revenueFen: g.revenueFen, bowls: g.bowls });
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
    return '<button class="sku-tile c-' + skuTone(s.id) + (s.id === lastSku ? ' last' : '') + '" data-sku="' + s.id + '" aria-label="卖出 1 ' + esc(p.unit || '份') + esc(nm) + '，' + yuan(s.priceFen) + '，已卖 ' + sold + '">' +
      '<span class="st-top"><span class="st-ic">' + I.cat(icon, 46) + '</span>' +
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
    var head = '<div class="sell-head">' + badge('soup', 'r') + '<span class="ct-t">卖货</span>' +
      '<button class="gear" id="btnPrices" aria-label="设置单价">' + I.svg('gear', 20) + '</button></div>';
    if (!groups.length && !singles.length) {
      $('quickButtons').innerHTML = '<div class="sell-head">' + badge('soup', 'r') + '<span class="ct-t">卖货</span></div>' +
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
      qty: qty, priceFen: sku.priceFen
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
    else if (res && res.late) St.lateToast(justId, '+1 ' + label(f.product, f.sku));
    else toast('+1 ' + label(f.product, f.sku));
  });

  // ----- 登记总收款：今天一共收了多少（一天一个数，再登记就是改它） -----
  /** 存「一共收了」。返回 { id, old }：old 是原来登记过的数（没有就是 null），撤销用 */
  function saveTotal(date, fen) {
    var cur = C.dayTotal(S.get().records, date), now = Date.now(), live = date === bizToday();
    if (cur) {
      var old = { amountFen: cur.amountFen, at: cur.at, noTime: cur.noTime };
      S.update(cur.id, { amountFen: fen, at: live ? now : undefined, noTime: live ? undefined : true });
      return { id: cur.id, old: old };
    }
    var rec = { type: 'extra', total: true, date: date, session: C.periodOf(now, settings().periods), amountFen: fen };
    if (live) rec.at = now; else { rec.noTime = true; rec.session = 'pm'; }
    return { id: S.add(rec).id, old: null };
  }
  function undoTotal(r) { if (r.old) S.update(r.id, r.old); else S.remove(r.id); }
  /** 这一天一笔一笔记的有多少：份数和钱 */
  function tapped(date) {
    var d = C.summarizeDay(S.get().records.filter(function (r) { return !r.total; }), date, settings(), { now: Date.now() });
    return { n: d.totalItems, fen: d.revenueFen };
  }
  /** 填的总数和点的差多少，说一句大白话 */
  function totalNote(fen, t) {
    if (!(fen > 0) || !t.fen) return '';
    var diff = fen - t.fen;
    return diff === 0 ? '和点的一样，正好' : diff > 0 ? '比点的多 <b>' + yuan(diff) + '</b>，当作没点上的，会补进去'
      : '比点的少 <b class="down">' + yuan(-diff) + '</b>：看看是不是漏了现金，或者点多了';
  }
  function openTotal(date) {
    date = date || bizToday();
    var live = date === bizToday(), t = tapped(date), cur = C.dayTotal(S.get().records, date);
    var day = live ? '今天' : Number(date.slice(5, 7)) + '月' + Number(date.slice(8)) + '日';
    openSheet(
      '<h3>' + day + '一共收了多少？</h3>' +
      '<div class="money-in big-in"><span>¥</span><input id="totInput" inputmode="decimal" autocomplete="off" aria-label="一共收了多少元" placeholder="' + (t.fen ? C.fmt(t.fen) : '0') + '" value="' + (cur ? C.fmt(cur.amountFen) : '') + '"></div>' +
      '<div class="tot-note" id="totNote"></div>' +
      '<div class="hint">看一眼收款记录里今天的总数，加上收的现金，填一个数就行。一碗一碗点过的已经包在里面，不会重复算。' +
        (live && St.current() ? '登记完再点「+1」，会接着往上加。' : '') + '</div>' +
      '<button type="button" class="btn btn-soft wide" id="totShot">' + I.svg('receipt', 20) + '发收款截图，让小管家看</button>' +
      '<div class="inline2" style="margin-top:10px"><button class="btn btn-ghost big" id="totCancel">取消</button><button class="btn btn-red big" id="totOk">记上</button></div>' +
      (cur ? '<button class="link-btn wide-link muted-link" id="totDel">不要这个总数了，按点的算</button>'
        : '<button class="link-btn wide-link muted-link" id="totMore">不是总数，只是另外多收的一笔</button>')
    );
    var inp = $('totInput');
    function note() {
      var fen = C.toFen(inp.value), more = totalNote(fen, t);
      $('totNote').innerHTML = (t.fen ? '一笔一笔记的有 ' + (t.n ? t.n + ' 份，' : '') + yuan(t.fen) : day + '还没一笔一笔记过') + (more ? '<br>' + more : '');
    }
    inp.oninput = note; note();
    setTimeout(function () { inp.focus(); }, 50);
    $('totCancel').onclick = closeSheet;
    $('totShot').onclick = function () { closeSheet(); window.AI.open({ shot: true }); };
    if ($('totDel')) $('totDel').onclick = function () { closeSheet(); delRecord(cur.id); };
    if ($('totMore')) $('totMore').onclick = openMore;
    $('totOk').onclick = function () {
      var fen = C.toFen(inp.value);
      if (isNaN(fen) || fen <= 0) { toast('请填一个大于 0 的金额'); inp.focus(); return; }
      var r = saveTotal(date, fen);
      closeSheet(); window.App.refresh();
      toast(day + '营收 ' + yuan(fen), 5000, { label: '撤销', fn: function () { undoTotal(r); window.App.refresh(); } });
    };
  }
  /** 另外多收的一笔：没点的现金、卖了别的 */
  function openMore() {
    openAmountSheet({
      title: '另外多收的一笔',
      hint: '忘了点、或者卖了别的，直接填金额，会加进今天的营收。',
      when: true,
      onSave: function (fen, when) {
        var f = St.saleFields(when, 'extra');
        if (f.error) { toast(f.error); return false; }
        S.add(Object.assign({ type: 'extra', amountFen: fen }, f.fields));
        renderToday();
        if (f.auto) St.autoToast(f.trip, '已加上 ' + yuan(fen));
        else toast('已加上 ' + yuan(fen) + St.whenText(when));
      }
    });
  }
  $('btnExtra').addEventListener('click', function () { openTotal(); });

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
    var html = cardTitle('box', 'n', '收摊盘点', '出摊时填带了几个，收摊时填剩几个，自动算卖了多少。每一趟分开填。', tt.n > 1 ? '第 ' + no + ' 趟' : '');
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
      html += '<div class="stock-row"><div class="stk-h"><span class="stk-ic c-' + skuTone(x.sku.id) + '">' + I.cat(I.forProduct(x.product.name), 30) + '</span>' +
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

  // ----- 买东西：只记买了什么、多少钱 -----
  function norm(name) { return String(name || '').replace(/\s+/g, ''); }
  /**
   * 摊上常买的东西（按家里人真实记过的账排的）：[名字, 图标]。点一下就填好名字，后面还能补「5 斤」。
   * 算材料还是工具大件，和自己打字时一样按名字认（calc.js 的 isTool），测试里会核对。
   */
  var BUY_USE = [['猪肉', 'meat'], ['肉圆粉', 'rice'], ['面条', 'noodles'], ['小笼包', 'bun'], ['鸡蛋', 'egg'],
    ['茶叶', 'tea'], ['卤料', 'anise'], ['紫菜虾米', 'shrimp'], ['辣椒', 'chili'], ['葱姜蒜', 'garlic'],
    ['调料', 'spice'], ['食用油', 'oil'], ['青菜', 'veg'], ['一次性碗', 'pbowl'], ['一次性勺', 'spoon'],
    ['筷子', 'sticks'], ['纸巾', 'tissue'], ['打包袋', 'baggie'], ['煤气', 'gas'], ['饮用水', 'water'],
    ['摊位费', 'store'], ['水电费', 'bolt'], ['停车费', 'car'], ['修理费', 'wrench']];
  var BUY_ONCE = [['锅', 'pot'], ['厨具', 'knife'], ['蒸笼', 'steamer'], ['桌椅', 'table'], ['保温箱', 'cooler'],
    ['帐篷', 'tent'], ['电池电器', 'battery'], ['围裙帽子', 'apron'], ['调料罐', 'jar'], ['灯', 'lamp'], ['招牌', 'sign'], ['推车', 'cart']];
  // 自己打字写的，按字认图标（从上往下，先认到哪个算哪个）
  var ICON_USE = [[/煤气|燃气|液化气|气罐/, 'gas'], [/茶/, 'tea'], [/卤|八角|桂皮|香叶/, 'anise'], [/紫菜|虾|海带|海苔/, 'shrimp'],
    [/胡椒|五香|孜然|鸡精|味精|调料|调味|料酒|酱|醋|盐|糖/, 'spice'], [/辣|椒/, 'chili'], [/葱|姜|蒜/, 'garlic'], [/油$/, 'oil'], [/蛋/, 'egg'],
    [/小笼|包子|饺|馄饨/, 'bun'], [/碗/, 'pbowl'], [/勺/, 'spoon'], [/筷|竹签|牙签/, 'sticks'], [/纸/, 'tissue'], [/袋|打包|盒/, 'baggie'],
    [/肉圆粉|淀粉|地瓜粉|面粉/, 'rice'], [/肉|猪|牛|鸡|鸭|骨/, 'meat'], [/鱼/, 'fish'], [/面|粉|米/, 'noodles'], [/水电|电费/, 'bolt'], [/瓶/, 'bottle'],
    [/水/, 'water'], [/菜/, 'veg'], [/停车|油费|路费|车费/, 'car'], [/修/, 'wrench'], [/摊位|场地|租/, 'store']];
  var ICON_ONCE = [[/锅/, 'pot'], [/笼|蒸/, 'steamer'], [/桌|椅|凳/, 'table'], [/帐篷|棚|伞|挡风/, 'tent'], [/电池|电瓶|逆变|充电|插座|电线|泵/, 'battery'],
    [/灯/, 'lamp'], [/围裙|帽|口罩|衣|鞋/, 'apron'], [/罐|壶|味盒|桶/, 'jar'], [/箱|冰柜/, 'cooler'], [/牌|音响|喇叭|广告/, 'sign'], [/灶|炉/, 'gas'],
    [/车/, 'cart'], [/刀|板|勺|铲|夹|漏|网|架|瓢|筷|盆|盘|工具|器|具|剪/, 'knife']];
  function byRe(list, name) { for (var i = 0; i < list.length; i++) if (list[i][0].test(name)) return list[i][1]; return ''; }
  /** 自己加的摊上品类里，名字对得上的那个（「葱油 2 瓶」也算「葱油」） */
  function ownBuy(name, all) {
    var k = norm(name), hit = null;
    if (k) (settings().customCats || []).forEach(function (c) {
      if (c.book === 'buy' && (all || !c.hidden) && k.indexOf(c.name) === 0 && (!hit || c.name.length > hit.name.length)) hit = c;
    });
    return hit;
  }
  /** 买的这样算工具大件吗：自己加的品类按加的时候选的，别的按名字猜 */
  function catOfName(name) { var c = ownBuy(name); return c ? c.id : C.guessCat(name); }
  function isOnce(name) { var c = ownBuy(name); return c && c.kind ? c.kind === 'once' : C.isTool(name); }
  /**
   * 「+」里买东西的格子：材料一组、工具大件一组。
   * 每组 = 常用的 + 自己加的；材料那组再放几样「买过两次以上、格子里又没有的」。
   */
  function buyTiles() {
    function own(once) { return (settings().customCats || []).filter(function (c) { return c.book === 'buy' && !c.hidden && isOnce(c.name) === once; }).map(function (c) { return [c.name, c.icon, c.id]; }); }
    var use = BUY_USE.concat(own(false)), n = {}, all = use.concat(BUY_ONCE).map(function (x) { return x[0]; });
    S.get().records.forEach(function (r) {
      var k = r.deleted || r.type !== 'purchase' || r.oneTime ? '' : norm(r.note);
      if (k && k.length <= 5 && all.indexOf(k) < 0) n[k] = (n[k] || 0) + 1;
    });
    Object.keys(n).filter(function (k) { return n[k] > 1; }).sort(function (a, b) { return n[b] - n[a]; }).slice(0, 4).forEach(function (k) { use.push([k, buyIcon({ note: k }), '']); });
    return { use: use, once: BUY_ONCE.concat(own(true)) };
  }
  /** 首页「常买的」：最近买得多的材料在前，不够的用常用的补上 */
  function quickBuys(max) {
    var by = {}, list = [], base = BUY_USE.map(function (x) { return x[0]; });
    S.get().records.forEach(function (r) {
      var k = r.deleted || r.type !== 'purchase' || r.oneTime ? '' : norm(r.note);
      if (!k) return;
      // 「猪肉 5 斤」和「猪肉」是一样东西
      base.forEach(function (b) { if (k.indexOf(b) === 0) k = b; });
      if (k.length > 6) return;
      var x = by[k];
      if (!x) { x = by[k] = { name: k, cat: r.category, n: 0, ts: 0 }; list.push(x); }
      x.n++; x.ts = Math.max(x.ts, r.ts || 0); x.cat = r.category;
    });
    var cut30 = Date.now() - 30 * 86400000, out = [];
    list.sort(function (a, b) { return (b.ts > cut30 ? b.n : 0) - (a.ts > cut30 ? a.n : 0) || b.ts - a.ts; });
    customCats('buy').filter(function (c) { return !isOnce(c[1]); }).map(function (c) { return { name: c[1], cat: c[0] }; })
      .concat(list, ['猪肉', '鸡蛋', '煤气', '一次性碗', '调料', '打包袋'].map(function (n) { return { name: n, cat: '' }; })).forEach(function (x) {
        if (out.length < max && !out.some(function (y) { return y.name === x.name; })) out.push(x);
      });
    return out;
  }
  /** 买的东西用什么图标：自己加过的用自己挑的，其他按名字认 */
  function buyIcon(r) {
    var c = customCats('buy', true).filter(function (x) { return x[0] === r.category; })[0];
    if (c) return c[2];
    var k = norm(r.note), o = ownBuy(k, true);
    if (o) return o.icon;
    if (!k) return r.category === 'other' || !r.category ? 'bag' : buyCat(r.category)[2];
    var once = r.oneTime === undefined ? isOnce(k) : r.oneTime, hit = (once ? BUY_ONCE : BUY_USE).filter(function (x) { return x[0] === k; })[0];
    return hit ? hit[1] : byRe(once ? ICON_ONCE : ICON_USE, k) || byRe(once ? ICON_USE : ICON_ONCE, k) || 'bag';
  }
  /** 三天内有没有记过一模一样的（名字、金额都一样）：可能是同一笔 */
  function dupBuy(name, fen, date, exceptId) {
    var k = norm(name), at = C.tsAt(date, '12:00');
    return S.get().records.filter(function (r) {
      return !r.deleted && r.type === 'purchase' && r.id !== exceptId && r.amountFen === fen && norm(r.note || catName(r.category)) === k &&
        Math.abs(C.tsAt(r.date, '12:00') - at) <= 3 * 86400000;
    }).pop() || null;
  }
  /** 存一笔买的东西。kind：'once' 工具大件 / 'use' 材料 / 不填就按名字猜 */
  function addBuy(o) {
    var name = String(o.note || '').trim(), once = o.kind ? o.kind === 'once' : isOnce(name);
    return S.add({ type: 'purchase', date: o.date || bizToday(), category: o.cat || catOfName(name), amountFen: o.fen, note: name, oneTime: once });
  }
  var KIND_TIP = '材料是用完就没了的（肉、粉、碗、煤气）；工具大件是买一次能用很久的（锅、桌椅、车）。按名字自动分，分错了点一下就换。工具大件只算进「回本进度」，不算进每天买材料的钱。';

  function renderPurchaseButtons() {
    $('purchaseButtons').innerHTML = '<button type="button" class="btn btn-soft wide" id="btnBuy">' + I.svg('plus', 20, 2.4) + '记一笔买的</button>' +
      '<div class="buy-quick"><span>常买的</span>' + quickBuys(6).map(function (x) {
        return '<button type="button" data-bq="' + esc(x.name) + '" data-cat="' + esc(x.cat || '') + '" style="background:' + I.tint(buyIcon({ note: x.name, category: x.cat || 'other' })) + '">' + I.cat(buyIcon({ note: x.name, category: x.cat || 'other' }), 22) + esc(x.name) + '</button>';
      }).join('') + '</div>';
  }
  $('purchaseButtons').addEventListener('click', function (e) {
    if (e.target.closest('#btnBuy')) { openPurchaseSheet(); return; }
    var b = e.target.closest('[data-bq]'); if (b) openPurchaseSheet({ name: b.dataset.bq, cat: b.dataset.cat });
  });

  // ----- 自己加分类：起个名字、挑个图标 -----
  var BOOK_NAME = { out: '家里支出', 'in': '家里收入', buy: '摊上买东西' };
  function openCatEditor(book, done) {
    var pick = '', fresh = true, typed = '', kind = null, buy = book === 'buy', pool = buy ? I.STALL_POOL : I.POOL;
    function baseNames() {
      var L = window.Life && window.Life.LIFE;
      var list = buy ? BUY_USE.concat(BUY_ONCE).map(function (x) { return [x[0], x[0]]; }) : (L ? L[book] : []);
      return list.map(function (c) { return c[1]; }).concat(customCats(book).map(function (c) { return c[1]; }));
    }
    function draw() {
      var mine = customCats(book);
      openSheet(
        '<h3>' + (buy ? '加一样常买的' : '加一个常用分类') + '<small class="ce-book">' + BOOK_NAME[book] + '</small></h3>' +
        '<div class="ce-top"><span class="cb cc ce-prev" id="cePrev">' + (pick ? I.cat(pick, 36) : I.svg('plus', 24)) + '</span>' +
          '<div class="field ce-name"><label for="ceName">叫什么</label><input id="ceName" maxlength="4" autocomplete="off" placeholder="最多 4 个字，例如 ' + (buy ? '豆腐' : '加油') + '"></div></div>' +
        (buy ? '<div class="buy-kind ce-kind" id="ceKind" role="radiogroup" aria-label="材料还是工具大件"><button type="button" data-kind="use" role="radio">材料</button><button type="button" data-kind="once" role="radio">工具大件</button>' + tip(KIND_TIP) + '</div>' : '') +
        '<div class="ce-label">' + (buy ? '图标（不挑也行，会自动配）' : '挑一个图标') + '</div>' +
        '<div class="ce-pool" id="cePool">' + pool.map(function (k) {
          return '<button type="button" class="ce-ico' + (k === pick ? ' on' : '') + '" data-ico="' + k + '" aria-label="图标 ' + k + '" aria-pressed="' + (k === pick) + '">' + I.cat(k, 34) + '</button>';
        }).join('') + '</div>' +
        (mine.length ? '<div class="ce-label">自己加过的</div><div class="ce-mine">' + mine.map(function (c) {
          return '<span class="ce-chip">' + I.cat(c[2], 22) + esc(c[1]) + '<button type="button" data-cehide="' + esc(c[0]) + '" aria-label="不用「' + esc(c[1]) + '」了">' + I.svg('x', 16) + '</button></span>';
        }).join('') + '</div>' : '') +
        '<div class="inline2" style="margin-top:14px"><button class="btn btn-ghost big" id="ceCancel">取消</button><button class="btn btn-red big" id="ceOk">加上</button></div>'
      );
      var nm = $('ceName');
      if (!fresh) nm.value = typed;
      // 摊上的：名字像工具就先选「工具大件」，自己点过就按点的
      function markKind() {
        if (!buy) return;
        var k = kind || (C.isTool(nm.value) ? 'once' : 'use');
        $('ceKind').querySelectorAll('[data-kind]').forEach(function (b) { var on = b.dataset.kind === k; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
        return k;
      }
      function autoIcon() { return buyIcon({ note: nm.value.replace(/\s+/g, ''), oneTime: markKind() === 'once' }); }
      markKind();
      if (buy) {
        // 没自己挑图标的，跟着名字自动配一个
        nm.oninput = function () { markKind(); if (!pick) $('cePrev').innerHTML = nm.value.trim() ? I.cat(autoIcon(), 36) : I.svg('plus', 24); };
        $('ceKind').onclick = function (e) { var b = e.target.closest('[data-kind]'); if (b) { kind = b.dataset.kind; markKind(); } };
      }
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
        if (!name) { toast(buy ? '先写上叫什么' : '先给分类起个名字'); nm.focus(); return; }
        if (name.length > 4) { toast('名字最多 4 个字'); nm.focus(); return; }
        if (!pick && buy) pick = autoIcon();
        if (!pick) { toast('再挑一个图标'); return; }
        if (baseNames().indexOf(name) >= 0) { toast('已经有「' + name + '」了'); nm.focus(); return; }
        var list = settings().customCats || (settings().customCats = []);
        // 以前加过又藏起来的同名分类，直接拿回来用（老账还连着它）
        var old = list.filter(function (x) { return x.book === book && x.hidden && x.name === name; })[0];
        var id;
        if (old) { old.hidden = false; old.icon = pick; id = old.id; }
        else { id = S.uid('c_'); old = { id: id, book: book, name: name, icon: pick }; list.push(old); }
        if (buy) old.kind = markKind();
        S.save();
        closeSheet();
        toast('加好了：' + name);
        if (done) done(id);
      };
      if (fresh) setTimeout(function () { nm.focus(); }, 50);
    }
    draw();
  }

  function openPurchaseSheet(pre) {
    pre = pre || {};
    var kind = null;     // 自己点过「材料 / 工具大件」才有值，没点过就跟着名字猜
    openSheet(
      '<h3>记一笔买的</h3>' +
      '<div class="field"><label for="noteInput">买了什么</label>' +
      '<input type="text" id="noteInput" maxlength="40" placeholder="例如 猪肉 5 斤" autocomplete="off" value="' + esc(pre.name || '') + '"></div>' +
      '<div class="field"><label for="amtInput">多少钱（元）</label><input id="amtInput" inputmode="decimal" placeholder="例如 85.5" autocomplete="off"></div>' +
      '<div class="buy-kind" id="buyKind" role="radiogroup" aria-label="材料还是工具大件"><button type="button" data-kind="use" role="radio">材料</button><button type="button" data-kind="once" role="radio">工具大件</button>' + tip(KIND_TIP) + '</div>' +
      '<div class="dup-note" id="dupNote" hidden></div>' +
      '<div class="inline2" style="margin-top:12px">' +
      '<button class="btn btn-ghost big" id="amtCancel">取消</button>' +
      '<button class="btn btn-red big" id="amtOk">记上</button></div>'
    );
    var input = $('amtInput'), note = $('noteInput'), asked = '';
    function now() { return kind || (isOnce(note.value) ? 'once' : 'use'); }
    function mark() {
      var k = now();
      $('buyKind').querySelectorAll('[data-kind]').forEach(function (b) { var on = b.dataset.kind === k; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    }
    mark();
    setTimeout(function () { (pre.name ? input : note).focus(); }, 50);
    function reset() { if (asked) { asked = ''; $('dupNote').hidden = true; $('amtOk').textContent = '记上'; } }
    note.oninput = function () { mark(); reset(); };
    input.oninput = reset;
    $('buyKind').onclick = function (e) { var b = e.target.closest('[data-kind]'); if (b) { kind = b.dataset.kind; mark(); } };
    $('amtCancel').onclick = closeSheet;
    $('amtOk').onclick = function () {
      var fen = C.toFen(input.value), n = note.value.trim();
      if (!n) { toast('写一下买了什么'); note.focus(); return; }
      if (isNaN(fen) || fen <= 0) { toast('请填一个大于 0 的金额'); input.focus(); return; }
      // 三天内记过一模一样的：先问一句，再点一次才记
      var d = dupBuy(n, fen, bizToday()), key = norm(n) + fen;
      if (d && asked !== key) {
        asked = key;
        $('dupNote').hidden = false;
        $('dupNote').innerHTML = '<b>' + (d.date === bizToday() ? '今天' : Number(d.date.slice(5, 7)) + '月' + Number(d.date.slice(8)) + '日') + '已经记过「' + esc(norm(n)) + '」' + yuan(fen) + '</b>是同一笔就点取消，不用再记。';
        this.textContent = '又买了，记上';
        return;
      }
      var rec = addBuy({ note: n, fen: fen, kind: kind, cat: pre.name && norm(n) === norm(pre.name) ? pre.cat : '' });
      closeSheet();
      toast('已记：' + n + ' ' + yuan(fen) + (rec.oneTime ? '（工具大件）' : ''), 4000, { label: '撤销', fn: function () { S.remove(rec.id); renderToday(); } });
      renderToday();
    };
  }

  function catName(cat) {
    var c = buyCats(true).filter(function (x) { return x[0] === cat; })[0];
    return c ? c[1] : cat;
  }
  function purchaseText(r) {
    return r.note || catName(r.category);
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
  /** 一行前面的图标：卖的东西用它自己那一格的颜色，别的用图标自己的颜色兑浅 */
  function liIcon(icon, tone) { return '<span class="li-ic' + (tone ? ' c-' + tone + '"' : '" style="background:' + I.tint(icon) + '"') + '>' + I.cat(icon, 30) + '</span>'; }

  function renderPurchases() {
    var list = S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === bizToday(); }).reverse();
    var box = $('purchaseList'), sumEl = $('buySum');
    if (!list.length) { sumEl.textContent = ''; box.innerHTML = '<div class="empty">今天还没记买东西</div>'; return; }
    var total = 0, once = 0;
    var items = list.map(function (r) {
      if (r.oneTime) once += r.amountFen; else total += r.amountFen;
      return '<button type="button" class="list-item tap" data-buy="' + r.id + '" aria-label="' + esc(purchaseText(r)) + ' ' + yuan(r.amountFen) + '，点一下改或删">' +
        liIcon(buyIcon(r)) + '<span class="li-main"><span class="li-t">' + esc(purchaseText(r)) +
        (r.oneTime ? '<span class="ptag once">工具大件</span>' : '') + '</span>' +
        '<span class="li-s">' + hhmm(r.ts) + '</span></span>' +
        '<span class="amt out">' + yuan(r.amountFen) + '</span></button>';
    });
    sumEl.innerHTML = '材料 <b>' + yuan(total) + '</b>' + (once ? ' · 工具大件 <b>' + yuan(once) + '</b>' : '');
    box.innerHTML = foldList(items, state.openBuys, 'buys');
  }

  // ----- 今天卖的 -----
  function describe(r) {
    if (r.type === 'sale') return r.qty + ' ' + unitOfProduct(r.productId) + ' ' + r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '');
    if (r.type === 'extra') return r.total ? '一共收了' : '另外多收的';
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
    if (r.type !== 'sale') return r.total ? '今天一共收了' : '另外多收的';
    var nm = r.skuName && r.skuName !== '默认' ? r.skuName : r.productName;
    return esc(nm) + '<small>× ' + r.qty + '</small>';
  }
  function renderRecords(day) {
    var T = day.total;
    var list = S.get().records.filter(function (r) {
      return !r.deleted && r.date === bizToday() && (r.type === 'sale' || (r.type === 'extra' && !r.total));
    }).sort(function (a, b) { return (b.at || b.ts || 0) - (a.at || a.ts || 0); });
    var box = $('recordList');
    box.hidden = !list.length && !T;      // 还没开张就不占地方
    if (box.hidden) { box.innerHTML = ''; return; }
    var items = list.map(function (r) {
      var amt = r.type === 'sale' ? r.qty * r.priceFen : r.amountFen;
      // 时段小标签 + 几点卖的；补记时只选了时段的，写“补记”。点整行能改时段、删掉
      return '<button type="button" class="list-item tap" data-rec="' + r.id + '" aria-label="' + esc(describe(r)) + ' ' + yuan(amt) + '，点一下改时段或删掉">' +
        liIcon(saleIcon(r), r.type === 'sale' ? skuTone(r.skuId) : '') + '<span class="li-main"><span class="li-t">' + saleTitle(r) + '</span>' +
        '<span class="li-s">' + St.periodTag(r, true) + (r.noTime ? '补记' : hhmm(r.at || r.ts)) + '</span></span>' +
        '<span class="amt up">+' + yuan(amt) + '</span></button>';
    });
    // 登记过「一共收了」：放在最上面一行，说清楚点的已经包在里面
    var top = '';
    if (T) {
      var t = tapped(bizToday()), later = day.revenueFen - T.amountFen;
      top = '<button type="button" class="list-item tap tot-row" data-total="1" aria-label="今天一共收了 ' + yuan(T.amountFen) + '，点一下改">' + liIcon('receipt') +
        '<span class="li-main"><span class="li-t">今天一共收了</span><span class="li-s">' +
        (later > 0 ? '登记完又卖了 ' + yuan(later) : t.fen ? (t.fen > T.amountFen ? '比点的 ' + yuan(t.fen) + ' 少，核对一下' : '点的 ' + yuan(t.fen) + ' 包在里面') : hhmm(T.at || T.ts) + ' 登记') + '</span></span>' +
        '<span class="amt up">' + yuan(T.amountFen) + '</span></button>';
    }
    box.innerHTML = '<div class="list-head">' + badge('receipt', 'o') + '<b class="ct-t">今天卖的</b><span>' + (list.length ? list.length + ' 笔 · ' : '') + '<b>' + yuan(day.revenueFen) + '</b></span></div>' + top +
      foldList(items, state.openSales, 'sales');
  }

  // 删掉一笔卖的：直接删，顶上提示“已删除 xxx”，5 秒内可以撤销
  function delRecord(id) {
    var r = S.get().records.find(function (x) { return x.id === id; });
    if (!r) return;
    var text = r.type === 'purchase' ? purchaseText(r) + ' ' + yuan(r.amountFen)
      : r.type === 'extra' ? describe(r) + ' ' + yuan(r.amountFen) : describe(r);
    S.remove(r.id);
    var gone = [r.id];
    // 点 +1 自动开始的那一趟，删到一笔都不剩了（多半是点错了），这一趟也一起删掉
    if (r.trip) {
      var t = S.get().records.find(function (x) { return x.id === r.trip; });
      var rest = S.get().records.some(function (x) { return !x.deleted && x.trip === r.trip && x.type !== 'trip'; });
      if (t && t.auto && !t.endTs && !t.deleted && !rest) { S.remove(t.id); gone.push(t.id); }
    }
    toast('已删除 ' + text, 5000, { label: '撤销', fn: function () {
      gone.forEach(function (id) { S.restore(id); }); window.App.refresh(); toast('已找回 ' + text);
    } });
    window.App.refresh();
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
    if (e.target.closest('[data-total]')) { openTotal(); return; }
    var rc = e.target.closest('[data-rec]');
    if (rc) { openRecSheet(rc.dataset.rec); return; }
    var bu = e.target.closest('[data-buy]');
    if (bu) {
      var r = S.get().records.find(function (x) { return x.id === bu.dataset.buy; });
      if (r) window.Life.edit(r);
    }
  });

  // =====================================================
  //  看板页（board.js）
  // =====================================================
  function renderCalc() { window.Board.render(); }

  // =====================================================
  //  经营中台（设置）
  // =====================================================
  /** 已经一笔一笔记过工具大件：问清楚和开张投入是不是同一批，免得回本多算一遍 */
  function equipAsk(st, oneFen, always) {
    if (!(st.equipmentFen > 0 && oneFen > 0) || (!always && st.equipSame !== undefined)) return '';
    return '<div class="eq-ask"><span>一笔一笔记的工具大件有 <b>' + yuan(oneFen) + '</b>，和开张投入的 <b>' + yuan(st.equipmentFen) + '</b> 是同一批东西吗？</span>' +
      '<div class="mini-seg"><button type="button" data-eqsame="1"' + (st.equipSame === true ? ' class="on"' : '') + '>是同一批</button>' +
      '<button type="button" data-eqsame="0"' + (st.equipSame === false ? ' class="on"' : '') + '>不是，另外的</button></div></div>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-eqsame]'); if (!b) return;
    var st = settings(); st.equipSame = b.dataset.eqsame === '1'; S.save(); refreshPage();
    toast(st.equipSame ? '好的，回本只算一遍' : '好的，回本两个加起来算');
  });
  function renderShop() {
    var st = settings();
    var html = '';

    // 货架：每个商品默认收起，点开才改
    html += '<div class="card">' + cardTitle('tag', 'r', '货架', '卖什么、什么规格、多少钱。');
    st.products.forEach(function (p, pi) {
      var open = state.openProd === p.id;
      var sum = prodSummary(p);
      html += '<div class="prod-item' + (open ? ' open' : '') + '">' +
        '<button class="prod-sum" data-act="ptoggle" data-p="' + pi + '">' +
        '<span class="ci c-' + (p.skus[0] ? skuTone(p.skus[0].id) : 'n') + '">' + I.cat(I.forProduct(p.name), 36) + '</span>' +
        '<span class="ps-main"><b>' + esc(p.name) + '</b><small>' + sum + '</small></span>' + I.svg('down', 20) + '</button>';
      if (open) html += prodEditor(p, pi);
      html += '</div>';
    });
    html += '<button class="btn btn-ghost wide" data-act="padd">' + I.svg('plus', 20) + '添加商品</button></div>';

    html += '<div class="card" id="backupCard"></div><div class="card" id="aiCard"></div>';

    // ===== 更多设置：很少动的，默认收起 =====
    html += '<button type="button" class="more-set" data-act="more" aria-expanded="' + !!state.moreSet + '">' + badge('gear', 'v') + '<span>更多设置</span><small>时段、地点、成本、开张投入</small>' + I.svg('down', 20) + '</button>' +
      '<div id="moreSet"' + (state.moreSet ? '' : ' hidden') + '>';
    // 早市、午市、晚市的分界时间；出摊地点（stall.js）
    html += St.shopHtml();

    // 成本占几成（预估利润用它）
    var cp = costPct(), cc = st.costPct;
    html += '<div class="card">' + cardTitle('chart', 'p', '成本大概占几成', '只用来估「预估利润」。不用算每碗的成本，凭感觉填一个大概的数，或者让小管家看着账本估。') +
      '<div class="cp-row"><span>' + (cp === null ? '还没估过' : '每收 ¥100，成本约 <b>¥' + cp + '</b><small>' + (cc.by === 'ai' ? '小管家估的' : '自己填的') + '</small>') + '</span>' +
      '<button type="button" class="btn btn-soft" data-cost="1">' + (cp === null ? '估一下' : '改') + '</button></div></div>';

    // 开张投入
    var oneFen = C.summarizeRange(S.get().records, st, '0000-00-00', today()).totals.oneTimeFen;
    html += '<div class="card">' + cardTitle('store', 'y', '开张投入', '开张时买设备花的钱，用来算账本页的回本进度。以后再买锅、桌椅这些，在「今日」记一笔买的，会自动当成「工具大件」加进回本进度。') +
      '<div class="money-in"><span>¥</span><input inputmode="decimal" data-act="equip" value="' + yuanInput(st.equipmentFen) + '" placeholder="开张设备花了多少" aria-label="开张设备花了多少钱"></div>' +
      equipAsk(st, oneFen, true) + '</div>' +
      '<button class="link-btn wide-link muted-link" id="btnClear">清空所有记账记录</button></div>';
    var errs = (S.get().errors || []).length;
    html += '<div class="ver-line">随摊记 ' + VERSION +
      (errs ? ' · 记到 ' + errs + ' 次出错' + tip('出错的记录会跟着备份文件一起导出。遇到问题时，把备份发给帮你弄账本的人，就能查到是哪里出错。') : '') + '</div>';

    // 顶上三个数：卖几样、出过几天摊、一共卖了几份
    var all = C.summarizeRange(S.get().records, st, '0000-00-00', today()).totals;
    $('page-shop').innerHTML = pageHead('店铺', '<span class="head-sub">改完自动保存</span>', statsBlock([
      ['在卖', st.products.length + '<i class="u">样</i>', 'r', 'tag'], ['出摊', all.operatingDays + '<i class="u">天</i>', 'a', 'sun'], ['一共卖了', all.totalItems + '<i class="u">份</i>', 'v', 'soup']])) +
      '<div class="pbody">' + html + '</div>';
    renderBackup();
    if (window.AI) window.AI.renderShopCard();
  }

  // 收起时显示的一行：“小碗 ¥10 · 中碗 ¥13” / “收摊盘点 · ¥2.5/个”
  function prodSummary(p) {
    return p.mode === 'stock'
      ? '收摊盘点 · ' + p.skus.map(function (s) { return '<em>' + yuan(s.priceFen) + '/' + esc(p.unit || '个') + '</em>'; }).join('、')
      : p.skus.map(function (s) { return (s.name && s.name !== '默认' ? esc(s.name) + ' ' : '') + '<em>' + yuan(s.priceFen) + '</em>'; }).join(' · ');
  }

  function prodEditor(p, pi) {
    var st = settings();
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
        '<div class="field" style="margin-top:8px"><label>售价（元/' + esc(unit) + '）</label><input inputmode="decimal" data-act="sprice" data-p="' + pi + '" data-s="' + si + '" value="' + yuanInput(s.priceFen) + '"></div></div>';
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
    if (act === 'more') { state.moreSet = !state.moreSet; renderShop(); return; }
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
    return ts ? Math.max(0, Math.floor((Date.now() - ts) / 86400000)) : null;   // 手机时间往回调过，也不会写出「-1 天前」
  }
  function needBackup() {
    var d = daysSinceBackup();
    return S.get().records.length > 0 && (d === null || d >= 7);
  }

  function renderBackup() {
    var d = daysSinceBackup();
    var keep = state.persisted === true ? '已开启长期保存' : state.persisted === false ? '浏览器没有同意长期保存' : '';
    var html = cardTitle('save', 'a', '备份数据', '账本只存在这部手机的这个浏览器里，清除浏览器的“Cookie 和网站数据”、换手机都会丢。导出的备份文件发到微信「文件传输助手」存着，丢了可以导入找回。家里几部手机都在记账的话，互相导入、选“合并”，就能把账凑到一起。') +
      '<div class="bk-row"><span>上次备份</span><b class="' + (needBackup() ? 'up' : '') + '">' + (d === null ? '还没备份过' : d === 0 ? '今天' : d + ' 天前') + '</b></div>' +
      (keep ? '<div class="bk-row"><span>手机自动清理' +
        tip(state.persisted ? keep + '：手机空间不够时，浏览器不会自动删掉账本。但如果人手动清除浏览器数据，还是会删，所以仍然要备份。' : keep + '：手机空间不够时浏览器可能自动清理，更要记得常备份。') +
        '</span><b>' + (state.persisted ? '不会清掉账本' : '可能会清') + '</b></div>' : '') +
      '<div class="inline2" style="margin-top:12px"><button class="btn btn-red big" id="btnExport">导出备份</button>' +
      '<button class="btn btn-ghost big" id="btnImport">导入备份</button></div>' +
      '<input type="file" id="importFile" accept=".json,application/json" hidden>';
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
    if (I.hasCat && I.hasCat(icon)) return '<span class="cb cc t-' + tone + '" style="background:' + I.tint(icon) + '">' + I.cat(icon, Math.round(size * 1.3)) + '</span>';
    return '<span class="cb t-' + tone + '">' + I.svg(icon, size) + '</span>';
  }
  /** 卖的东西：图标底色用它自己那一格的颜色 */
  function saleBubble(r, size) { return '<span class="cb cc c-' + skuTone(r.skuId) + '">' + I.cat(saleIcon({ type: 'sale', skuId: r.skuId, productName: r.productName }), size || 28) + '</span>'; }
  /** 商品图标：碗按价格从便宜到贵用小、中、大碗 */
  function prodIcon(name, rank, n) {
    var k = I.forProduct(name);
    if (k === 'soup' && n > 1) { var t = rank / (n - 1); return t < 0.34 ? 'small' : t > 0.66 ? 'large' : 'medium'; }
    return k;
  }
  window.App = {
    $: $, esc: esc, yuan: yuan, today: today, bizToday: bizToday, settings: settings, toast: toast, hhmm: hhmm, SESSION_NAME: SESSION_NAME,
    hideToast: hideToast, fixMain: fixMainSku, costPct: costPct, costRule: costRule, profitHtml: profitHtml, openCost: openCost, setCost: setCost, saveTotal: saveTotal, undoTotal: undoTotal, openTotal: openTotal, tapped: tapped, totalNote: totalNote,
    quickBuys: quickBuys, buyTiles: buyTiles, isOnce: isOnce, catOfName: catOfName, ownBuy: ownBuy, BUY_USE: BUY_USE, BUY_ONCE: BUY_ONCE, buyIcon: buyIcon, dupBuy: dupBuy, addBuy: addBuy, KIND_TIP: KIND_TIP, catName: catName, openSheet: openSheet, closeSheet: closeSheet, purchaseText: purchaseText, unitOfProduct: unitOfProduct,
    mainUnit: mainUnit, tip: tip, equipAsk: equipAsk, pageHead: pageHead, donut: donut, pieColor: pieColor, badge: badge, cardTitle: cardTitle, skuTone: skuTone, placeTone: placeTone, PER_TONE: PER_TONE, saleBubble: saleBubble, heroBlock: heroBlock, statsBlock: statsBlock, moneyB: moneyB, ring: ring, bigMoney: bigMoney, hoursRows: hoursRows, ic: I.svg, cb: cb, customCats: customCats, buyCats: buyCats, buyCat: buyCat, openCatEditor: openCatEditor, prodIcon: prodIcon, mascot: I.mascot, needBackup: needBackup, daysSinceBackup: daysSinceBackup,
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
