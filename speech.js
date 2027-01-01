/*
 * speech.js —— 语音认出来的字，先收拾一遍再给小管家：常认错的同音字改回来，中文数字变成阿拉伯数字
 * 全是算法，没有界面，单独能测。拿不准的一律不动（一下、星期一、三四百、五一）。
 */
(function (root) {
  'use strict';
  var D = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  var NUM = '[零〇一二两三四五六七八九十百千万]', DG = '[零〇一二两三四五六七八九]', N1 = '(?=[一二两三四五六七八九十百\\d])';

  // ---------- 同音字 ----------
  var SAME = [
    [new RegExp('(^|[^开租坐辆])大车(?=' + NUM + '|\\d|花|用|去|回|到|钱|费|$)', 'g'), '$1打车'], [/大麻将|打麻酱|大麻酱/g, '打麻将'], [/界给/g, '借给'], [/(借|结)([^，。]{0,6})还乐/g, '$1$2还了'], [new RegExp('还乐(?=[我你他她]|[一二两三四五六七八九十百\\d])', 'g'), '还了'],
    [new RegExp('(花|付|交|买|赚|亏|赢|输|收|借|给)乐' + N1, 'g'), '$1了'], [/([一二两三四五六七八九])白(?=[一二三四五六七八九]十|[一二三四五六七八九](?:[块元，。]|$)|[零块元，。]|$)/g, '$1百'], [/话[被肺废飞](?=[冲充])/g, '话费'], [/话费冲了?/g, function (s) { return s.replace('冲', '充'); }], [/冲(?=话费|值|会员|电费)/g, '充'],
    // 摆摊常说的
    [/收(摢|坛|滩|谈|摸)|收他(?=了)/g, '收摊'], [/(出|摆)(谈|探|滩|坛|弹|叹)/g, '$1摊'], [/[摊滩谈]位[废肺飞]/g, '摊位费'], [/(帮我|你|再)扎扎账?/g, '$1查查账'], [/麦(?=地瓜粉|猪肉|菜|米|油|碗|袋)/g, '买'], [/[卖麦]?买?十三[香项想乡](?=[一二两三四五六七八九十百\d]|花|$)/g, '买十三香'], [/[燕雁艳][脚角搅](?=进|卖|买|[一二两三四五六七八九十\d])/g, '燕饺'], [/肉[骗偏篇]/g, '肉片'],
    [/(剧参|聚参|剧餐|巨餐)/g, '聚餐'], [/[味胃]卖/g, '外卖'], [/万上/g, '晚上'], [/钱天/g, '前天'], [/(买|喝|点)了?(奈|耐)茶/g, function (s) { return s.replace(/[奈耐]/, '奶'); }], [new RegExp('(随|送|收)([理里])(?=了|' + NUM + ')', 'g'), '$1礼'], [/工子(?=发|到)/g, '工资'], [/[姐杰洁结][婚昏](?=随|送|了|，|$)/g, '结婚'], [/造饭/g, '早饭'], [/(早|午|晚)份(?=[一二两三四五六七八九十\d])/g, '$1饭']
  ];
  function fix(s) { return SAME.reduce(function (t, r) { return t.replace(r[0], r[1]); }, String(s || '')); }

  // ---------- 中文数字 ----------
  /** 一万以内的一段。tail：「一百二」「两千五」这种省了单位的，按下一级算 */
  function sec(s, tail) {
    var m = /^(?:([一二两三四五六七八九])千)?(零)?(?:([一二两三四五六七八九])百)?(零)?(?:([一二三四五六七八九])?(十))?([一二两三四五六七八九])?$/.exec(s); if (!s || !m) return null;
    if (m[6] && !m[5] && (m[1] || m[2])) return null;
    var v = (D[m[1]] || 0) * 1000 + (D[m[3]] || 0) * 100 + (m[6] ? (m[5] ? D[m[5]] : 1) * 10 : 0), last = m[7] ? D[m[7]] : 0;
    if (!last) return m[2] && !m[3] && !m[6] || m[4] && !m[6] ? null : v;
    if (!m[6] && m[3] && !m[4]) return tail ? v + last * 10 : null;
    if (!m[6] && m[1] && !m[3] && !m[2]) return tail ? v + last * 100 : null;
    return v + last;
  }
  /** 认得出就给数，拿不准给 null（三四百、五六十、一百五六） */
  function cn(s) {
    if (/^[零〇一二三四五六七八九]+$/.test(s)) return s.length === 1 ? D[s] : s.length >= 3 ? s.split('').map(function (c) { return D[c]; }).join('') : null;
    var p = s.split('万'); if (p.length > 2) return null; if (p.length === 1) return sec(s, true);
    var a = sec(p[0], false), b = p[1]; if (a === null) return null; if (!b) return a * 10000;
    if (/^[一二两三四五六七八九]$/.test(b)) return a * 10000 + D[b] * 1000;
    b = sec(b.replace(/^零/, ''), true); return b === null ? null : a * 10000 + b;
  }
  var UNIT = '块元毛角分号日月年点个斤两公里米天岁楼路人次杯份件本张只条双套瓶包盒箱袋碗顿笔单台部辆把支颗群期克多来几出头小时周季级折倍线刻%';
  function digits(s) {
    var n = '(' + NUM + '+)';
    // 三块五、四十五块六、十二块八毛五
    s = s.replace(new RegExp(n + '[块元]([一二两三四五六七八九])(?:毛|角)?([一二三四五六七八九])?分?(?![' + UNIT + '十百千万零〇一二两三四五六七八九])', 'g'), function (all, a, j, f) { var v = cn(a); return v === null || typeof v === 'string' ? all : v + '.' + D[j] + (f ? D[f] : '') + '块'; });
    // 三点五、三点二五；钟点（下午三点五十、八点一刻）不算
    s = s.replace(new RegExp('(上午|下午|早上|中午|晚上|凌晨|今早|昨晚|今晚)?' + n + '点(' + DG + '{1,2})(?![' + UNIT.slice(2) + '十百千万零〇一二两三四五六七八九])', 'g'), function (all, t, a, b) { var v = cn(a); return t || v === null || typeof v === 'string' ? all : v + '.' + b.split('').map(function (c) { return D[c]; }).join(''); });
    s = s.replace(new RegExp('(.?)' + NUM + '+', 'g'), function (all) {
      var at = arguments[arguments.length - 2], src = arguments[arguments.length - 1], m = new RegExp(NUM + '+$').exec(all), w = m[0], pre = (src.slice(0, at) + all.slice(0, all.length - w.length)).slice(-2), nx = src.slice(at + all.length, at + all.length + 1), v;
      if (/[几数上好]$/.test(pre) && /^[十百千万]/.test(w) || /星期$|礼拜$|[周第]$/.test(pre)) return all;
      v = cn(w); if (v === null) return all;
      if (w.length === 1 && !(w === '十' ? /[块元号日月点个斤笔天]/ : /[元毛号月日点笔]/).test(nx) && !(nx === '块' && (w !== '一' || /^块钱/.test(src.slice(at + all.length))))) return all;
      if (w === '十' && nx === '分' || nx === '香') return all;
      return all.slice(0, all.length - w.length) + v;
    });
    // 一笔和下一笔之间断开，看着清楚
    return s.replace(/(\d(?:块钱|块|元))(?=[\u4e00-\u9fa5])(?![的多左右钱以一给几出来])/g, '$1，').replace(new RegExp('(\\d)(?=[\\u4e00-\\u9fa5])(?![' + UNIT + '钱的左右以十百千万给])', 'g'), '$1 ');
  }
  function clean(s) { return digits(fix(String(s || '').replace(/\s+/g, ''))).replace(/^[，、。\s]+|[，、\s]+$/g, ''); }

  // ---------- 声音 ----------
  /** 太长的切开认：每段不超过 max 秒，在最安静的地方下刀 */
  function cuts(pcm, rate, max) {
    var out = [], a = 0, L = pcm.length, W = Math.round(rate * 0.1), M = Math.round(rate * max);
    while (L - a > M) {
      var best = a + M, low = Infinity; for (var i = a + Math.round(M * 0.55); i + W <= a + M; i += W >> 1) { var e = 0; for (var k = i; k < i + W; k += 4) e += pcm[k] * pcm[k]; if (e <= low) { low = e; best = i + (W >> 1); } }
      out.push([a, best]); a = best;
    }
    out.push([a, L]); return out;
  }
  /** 有没有人在说话：取最响的那十分之一秒 */
  function loud(pcm, rate) { var W = Math.round(rate * 0.1), top = 0; for (var i = 0; i + W <= pcm.length; i += W) { var e = 0; for (var k = i; k < i + W; k++) e += pcm[k] * pcm[k]; if (e > top) top = e; } return Math.sqrt(top / W); }
  /** 采样率对不上的，匀成要的 */
  function resample(pcm, from, to) {
    if (from === to) return pcm; var k = from / to, n = Math.floor(pcm.length / k), out = new Float32Array(n);
    for (var i = 0; i < n; i++) { var a = Math.floor(i * k), b = Math.max(a + 1, Math.floor((i + 1) * k)), s = 0; for (var j = a; j < b; j++) s += pcm[j] || 0; out[i] = s / (b - a); }
    return out;
  }

  var Speech = { fix: fix, cn: cn, digits: digits, clean: clean, cuts: cuts, loud: loud, resample: resample };
  root.Speech = Speech;
  if (typeof module !== 'undefined' && module.exports) module.exports = Speech;
})(typeof window !== 'undefined' ? window : globalThis);
