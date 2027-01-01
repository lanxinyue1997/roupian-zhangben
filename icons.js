/*
 * icons.js —— 所有小图标和吉祥物（自己画的线条图，不用 emoji）
 * 用法：Icons.svg('meat', 26) 得到一段图标代码；
 *      页面里写 <i data-icon="sun"></i>，打开时自动换成图标。
 */
(function (root) {
  'use strict';
  var P = {
    soup: '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M8 7c0-1.5 1.5-1.5 1.5-3M12 7c0-1.5 1.5-1.5 1.5-3M16 7c0-1.5 1.5-1.5 1.5-3"/>',
    bun: '<path d="M4 16c0-5 3.6-9 8-9s8 4 8 9z"/><path d="M12 7c-1 2-1 4 0 5M9 9c0 2 .5 3 3 3M15 9c0 2-.5 3-3 3"/><path d="M3 16h18"/>',
    egg: '<path d="M12 3c3.5 0 6.5 6 6.5 10.5a6.5 6.5 0 0 1-13 0C5.5 9 8.5 3 12 3z"/><path d="M8 13l2 1.5 2-2 2 2 2-1.5"/>',
    cup: '<path d="M6 8h12l-1.5 12h-9z"/><path d="M5 8h14M12 8l2-5"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
    meat: '<path d="M5 9c2-4 9-6 13-3s2 10-4 12-11-3-9-9z"/><path d="M9 10c2-1 4-1 6 1M8 14c2 0 4 0 6-2"/>',
    noodle: '<path d="M3 12h18a9 9 0 0 1-18 0z"/><path d="M14 3l-3 9M19 4l-5 8"/><path d="M7 15c1-1 2 1 3 0s2 1 3 0 2 1 3 0"/>',
    fire: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-6 2 1 2 3 2 3 1-3 0-6 2-8z"/>',
    salt: '<path d="M8 8h8l1 13H7z"/><path d="M9 8V5a3 3 0 0 1 6 0v3"/><path d="M10 13h4M10 16h4"/>',
    box: '<path d="M3 8l9-4 9 4-9 4z"/><path d="M3 8v8l9 4 9-4V8M12 12v8"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 7l3 3"/>',
    today: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/><circle cx="12" cy="15" r="1.6"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8 7h8M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>',
    book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6"/>',
    shop: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 11v9h13v-9M10 20v-5h4v5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',
    moon: '<path d="M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z"/>',
    undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h11a5 5 0 0 1 0 10h-2"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8"/><path d="M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16"/><path d="M20 20.5V16h-4.5"/>',
    stack: '<path d="M4 7h16M4 12h16M4 17h10"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    right: '<path d="M9 6l6 6-6 6"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>',
    edit: '<path d="M4 20l4-1 11-11-3-3L5 16z"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    cart: '<path d="M3 4h2l2.5 11h11L21 7H6.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
    save: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M4 18v2h16v-2"/>',
    store: '<path d="M3 10h18l-2-6H5z"/><path d="M5 10v10h14V10M9 20v-5h6v5"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    gear: '<path d="M12.00 2.50L13.85 2.68L14.76 5.35L16.00 6.01L18.72 5.28L19.90 6.72L18.65 9.24L19.06 10.60L21.50 12.00L21.32 13.85L18.65 14.76L17.99 16.00L18.72 18.72L17.28 19.90L14.76 18.65L13.40 19.06L12.00 21.50L10.15 21.32L9.24 18.65L8.00 17.99L5.28 18.72L4.10 17.28L5.35 14.76L4.94 13.40L2.50 12.00L2.68 10.15L5.35 9.24L6.01 8.00L5.28 5.28L6.72 4.10L9.24 5.35L10.60 4.94z"/><circle cx="12" cy="12" r="3.2"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    // ---- 生活记账的分类 ----
    meal: '<path d="M6 3v5a2.5 2.5 0 0 0 5 0V3M8.5 10.5V21M8.5 3v5"/><path d="M17.5 21V3c-2 1-3.5 4-3.5 8h3.5"/>',
    veg: '<path d="M15 9c-2-2-5-1-6 1L3.5 20.5 14 15c2-1 3-4 1-6z"/><path d="M15 9l3-5M15 9l5-2M8 14l1.5 1.5M10.5 11.5l1 1"/>',
    fruit: '<path d="M12 7.5c-3-2-8-1-8 4.5 0 4 3 9 5.5 9 1 0 1.5-.5 2.5-.5s1.5.5 2.5.5C17 21 20 16 20 12c0-5.5-5-6.5-8-4.5z"/><path d="M12 7.5c0-2 1-4 3-4.5"/>',
    bus: '<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 11h14M8 21v-3M16 21v-3"/><circle cx="8.5" cy="14.5" r=".8"/><circle cx="15.5" cy="14.5" r=".8"/>',
    bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/>',
    daily: '<path d="M8 10h8v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z"/><path d="M10 10V7h4v3M12 7V4h4M10.5 14h3"/>',
    shirt: '<path d="M8 4L3 7l2 4 3-1v10h8V10l3 1 2-4-5-3c-.5 1.5-2 2.5-4 2.5S8.5 5.5 8 4z"/>',
    bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
    house: '<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5M10 20v-5h4v5"/>',
    med: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>',
    kid: '<circle cx="12" cy="13" r="7"/><path d="M12 6c0-2 2-3 3.5-2"/><circle cx="9.5" cy="12.5" r=".7"/><circle cx="14.5" cy="12.5" r=".7"/><path d="M10 16c1.2 1 2.8 1 4 0"/>',
    study: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5M22 9v5"/>',
    gift: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3 9h18M12 9v11"/><path d="M12 9c-1-3-5-4-5-1.5S11 9 12 9zM12 9c1-3 5-4 5-1.5S13 9 12 9z"/>',
    hongbao: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M5 8c3 3 11 3 14 0"/><circle cx="12" cy="11" r="1.8"/>',
    fun: '<path d="M7 8h10a4 4 0 0 1 4 4l.5 4a2.5 2.5 0 0 1-4.5 1.5L15.5 16h-7L7 17.5A2.5 2.5 0 0 1 2.5 16L3 12a4 4 0 0 1 4-4z"/><path d="M7.5 10.5v3M6 12h3"/><circle cx="16" cy="12" r=".9"/>',
    tile: '<rect x="6" y="3" width="12" height="18" rx="2.5"/><circle cx="12" cy="9" r="2"/><circle cx="12" cy="15" r="2"/>',
    wine: '<path d="M8 3h8l-.5 5a3.5 3.5 0 0 1-7 0z"/><path d="M12 11.5V20M8.5 20h7"/>',
    paw: '<path d="M12 12c-3 0-5.5 3-5.5 5.5 0 2 2 2.5 3 2 1-.4 1.6-.5 2.5-.5s1.5.1 2.5.5c1 .5 3 0 3-2C17.5 15 15 12 12 12z"/><circle cx="6" cy="10" r="1.6"/><circle cx="9.5" cy="6.5" r="1.6"/><circle cx="14.5" cy="6.5" r="1.6"/><circle cx="18" cy="10" r="1.6"/>',
    trip: '<path d="M3 19l6-9 4 5 2.5-3L21 19z"/><circle cx="17" cy="6" r="2"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/>',
    send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/><path d="M10 11v5M14 11v5"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    chevL: '<path d="M15 5l-7 7 7 7"/>',
    dots: '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
    coinOut: '<circle cx="9" cy="12" r="6"/><path d="M6.8 9.5L9 12l2.2-2.5M9 12v3.5M7.2 13h3.6"/><path d="M16.5 12h5.5M19.5 9.5L22 12l-2.5 2.5"/>',
    coinIn: '<circle cx="9" cy="12" r="6"/><path d="M6.8 9.5L9 12l2.2-2.5M9 12v3.5M7.2 13h3.6"/><path d="M22 12h-5.5M19 9.5L16.5 12l2.5 2.5"/>',
    iouOut: '<rect x="2.5" y="5" width="12" height="14" rx="2"/><path d="M5.5 9h6M5.5 12h6M5.5 15h3.5"/><path d="M17 12h5M19.5 9.5L22 12l-2.5 2.5"/>',
    iouIn: '<rect x="2.5" y="5" width="12" height="14" rx="2"/><path d="M5.5 9h6M5.5 12h6M5.5 15h3.5"/><path d="M22 12h-5M19.5 9.5L17 12l2.5 2.5"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M15 15h3"/>',
    bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17l4-8h5l3 8M10 9l3 8M13 6h3"/>',
    rise: '<path d="M4 20h16"/><path d="M5 15l5-5 3 3 6-6"/><path d="M15 7h4v4"/>',
    receipt: '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    back: '<path d="M9 7L4 12l5 5"/><path d="M4 12h11a5 5 0 0 1 0 10h-2"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    del: '<path d="M9 6h11v12H9l-6-6z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/>',
    // v14：出摊、时段、地点、没出摊的原因
    sunrise: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0"/><path d="M12 6v3M5.5 11.5l1.6 1.2M18.5 11.5l-1.6 1.2M3 21h18"/>',
    pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
    umbrella: '<path d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 12v6.5a2 2 0 0 1-4 0"/><path d="M12 3v0"/>',
    wrench: '<path d="M14.5 4.5a4.5 4.5 0 0 0-5.8 5.8L3.5 15.5a2.1 2.1 0 0 0 3 3l5.2-5.2a4.5 4.5 0 0 0 5.8-5.8l-2.8 2.8-2.6-.4-.4-2.6z"/>',
    bed: '<path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.8"/>',
    go: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>',
    stop: '<circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1"/>'
  };

  function svg(name, size, width) {
    var s = size || 22;
    return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
      (width || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || P.tag) + '</svg>';
  }

  /** 按商品名字猜一个图标：汤/面/粉 → 碗，包子 → 包子，蛋 → 蛋，饮料 → 杯子 */
  function forProduct(name) {
    name = name || '';
    if (/蛋/.test(name)) return 'egg';
    if (/糕|饼|油条|麻花/.test(name)) return 'cake';
    if (/包|笼|饺|馒|烧卖|馄饨/.test(name)) return 'bun';
    if (/茶|饮|水|豆浆|奶|汁|可乐/.test(name)) return 'cup';
    if (/汤|面|粉|碗|饭|粥|肉/.test(name)) return 'soup';
    return 'tag';
  }

  /** 吉祥物：一碗冒热气、会笑的肉片汤（原创） */
  function mascot(w) {
    var width = w || 88;
    return '<svg class="mascot" width="' + width + '" height="' + Math.round(width * 74 / 88) + '" viewBox="0 0 88 74" aria-hidden="true">' +
      '<g class="steam" stroke="#F6D9A6" stroke-width="3" fill="none" stroke-linecap="round"><path d="M30 16c0-5 4-5 4-10"/><path d="M44 14c0-5 4-5 4-10"/><path d="M58 16c0-5 4-5 4-10"/></g>' +
      '<ellipse cx="44" cy="30" rx="36" ry="8" fill="#F7E3C0"/>' +
      '<path d="M26 27c4-5 12-5 15 0-5 3-11 3-15 0zM46 26c5-4 12-3 14 1-5 3-10 3-14-1z" fill="#F08C7C"/>' +
      '<circle cx="36" cy="31" r="1.6" fill="#7DB35E"/><circle cx="52" cy="32" r="1.6" fill="#7DB35E"/><circle cx="44" cy="28" r="1.4" fill="#7DB35E"/>' +
      '<path d="M8 30h72a36 36 0 0 1-72 0z" fill="#FFF6E8"/>' +
      '<path d="M8 30h72" stroke="#E7B85A" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="33" cy="44" r="3.2" fill="#9E211C"/><circle cx="55" cy="44" r="3.2" fill="#9E211C"/>' +
      '<circle cx="34.2" cy="42.8" r="1" fill="#fff"/><circle cx="56.2" cy="42.8" r="1" fill="#fff"/>' +
      '<path d="M40 50c2.5 2.5 5.5 2.5 8 0" stroke="#9E211C" stroke-width="2.4" fill="none" stroke-linecap="round"/>' +
      '<ellipse cx="26" cy="50" rx="4" ry="2.4" fill="#F4A492"/><ellipse cx="62" cy="50" rx="4" ry="2.4" fill="#F4A492"/>' +
      '</svg>';
  }

  /**
   * 目标碗：碗里的汤随着目标完成多少涨上来（level 0~1）。
   * mood：'flat' 还没开张 / 'smile' 在涨 / 'happy' 装满了（冒热气、上面有肉片）
   */
  var bowlN = 0;
  function bowl(level, mood, w) {
    var width = w || 72, id = 'gb' + (++bowlN);
    var lv = Math.max(0, Math.min(1, level || 0)), y = 66 - lv * 36;
    var happy = mood === 'happy', flat = mood === 'flat';
    // 汤面是一条小波浪，比碗宽出一截（左右晃的时候不露边）
    var wave = 'M-16 ' + y.toFixed(1) + ' q5 -2.6 10 0' + new Array(12).join(' t10 0') + ' V70 H-16 z';
    return '<svg class="gbowl' + (happy ? ' full' : '') + '" width="' + width + '" height="' + Math.round(width * 76 / 88) + '" viewBox="0 0 88 76" aria-hidden="true">' +
      '<defs><clipPath id="' + id + '"><path d="M8 30h72a36 36 0 0 1-72 0z"/></clipPath>' +
      '<linearGradient id="' + id + 's" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f9d27f"/><stop offset="1" stop-color="#eea040"/></linearGradient></defs>' +
      (happy ? '<g class="steam" stroke="#e9b45c" stroke-width="3" fill="none" stroke-linecap="round"><path d="M30 16c0-5 4-5 4-10"/><path d="M44 14c0-5 4-5 4-10"/><path d="M58 16c0-5 4-5 4-10"/></g>' : '') +
      '<ellipse cx="44" cy="30" rx="36" ry="8" fill="' + (happy ? '#f7d58e' : '#f3e7d6') + '"/>' +
      (happy ? '<path d="M26 27c4-5 12-5 15 0-5 3-11 3-15 0zM46 26c5-4 12-3 14 1-5 3-10 3-14-1z" fill="#F08C7C"/><circle cx="36" cy="31" r="1.6" fill="#7DB35E"/><circle cx="52" cy="32" r="1.6" fill="#7DB35E"/><circle cx="44" cy="28" r="1.4" fill="#7DB35E"/>' : '') +
      '<path d="M8 30h72a36 36 0 0 1-72 0z" fill="#fff"/>' +
      (lv > 0 ? '<g clip-path="url(#' + id + ')"><path class="gb-soup" d="' + wave + '" fill="url(#' + id + 's)"/></g>' : '') +
      '<path d="M8 30h72a36 36 0 0 1-72 0z" fill="none" stroke="#e7b85a" stroke-width="2"/>' +
      '<path d="M8 30h72" stroke="#e7b85a" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="33" cy="44" r="3.2" fill="#9E211C"/><circle cx="55" cy="44" r="3.2" fill="#9E211C"/>' +
      '<circle cx="34.2" cy="42.8" r="1" fill="#fff"/><circle cx="56.2" cy="42.8" r="1" fill="#fff"/>' +
      (flat ? '<path d="M41 51h6" stroke="#9E211C" stroke-width="2.4" stroke-linecap="round"/>'
        : '<path d="' + (happy ? 'M38 49c3 4.5 9 4.5 12 0' : 'M40 50c2.5 2.5 5.5 2.5 8 0') + '" stroke="#9E211C" stroke-width="2.4" fill="none" stroke-linecap="round"/>') +
      (flat ? '' : '<ellipse cx="26" cy="50" rx="4" ry="2.4" fill="#F4A492"/><ellipse cx="62" cy="50" rx="4" ry="2.4" fill="#F4A492"/>') +
      '</svg>';
  }

  /** 把页面里所有 <i data-icon="xx"></i> 换成图标 */
  function fill(rootEl) {
    (rootEl || document).querySelectorAll('i[data-icon]').forEach(function (el) {
      el.outerHTML = svg(el.getAttribute('data-icon'), Number(el.getAttribute('data-size')) || 22);
    });
  }

  root.Icons = { svg: svg, forProduct: forProduct, mascot: mascot, bowl: bowl, fill: fill };
  if (typeof document !== 'undefined') fill();
})(this);
