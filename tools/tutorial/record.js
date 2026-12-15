// 录制摆摊账本教程：真实 App 画面 + 字幕 + 点哪里的圈圈。输出 frames/ 和 events.json
const { chromium } = require('playwright');
const fs = require('fs');
const DIR = __dirname + '/';
const OUT = DIR + 'build/';
// 用一个多月的演示账（make-demo-board.js 生成），第 8 课的「看板」才有东西看
const seed = JSON.parse(fs.readFileSync(DIR + 'demo-board.json', 'utf8'));
// 第 2 课要演示「新增地点」：先把地点列表清空，旧的趟只留地点名字（加回同名地点后会并到一起）
seed.settings.places = [];
seed.records.forEach(r => { if (r.type === 'trip') delete r.placeId; });
seed.records = seed.records.filter(r => r.date !== '2026-12-08');
seed.settings.goal = { type: 'bowls', bowls: 60, profitFen: 0 };
seed.lastBackupTs = Date.parse('2026-12-07T22:00:00');
seed.records = seed.records.filter(r => r.date !== '2026-12-03');
seed.records.push({ id: 'rest1203', type: 'rest', date: '2026-12-03', reason: 'rain', ts: Date.parse('2026-12-03T07:00:00'), device: 'demo' });

const wait = ms => new Promise(r => setTimeout(r, ms));
const events = [];
const ev = (type, extra) => events.push(Object.assign({ t: Date.now() / 1000, type }, extra || {}));
const readMs = t => Math.max(2300, t.replace(/[「」*，。？！、|\s]/g, '').length * 250 + 1000);

(async () => {
  fs.rmSync(OUT + 'frames', { recursive: true, force: true }); fs.mkdirSync(OUT + 'frames');
  // 时间框显示 14:30，不是 02:30 PM：要中文的系统语言环境（只加 --lang 不够）
  const b = await chromium.launch({ args: ['--lang=zh-CN'], env: Object.assign({}, process.env, { LANG: 'zh_CN.UTF-8', LANGUAGE: 'zh_CN' }) });
  const ctx = await b.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, acceptDownloads: true, locale: 'zh-CN' });
  const page = await ctx.newPage();
  // 第 11 课的 AI 记账：用假的 DeepSeek 回话（不联网、不用真钥匙）
  await ctx.route('https://api.deepseek.com/**', async route => {
    const req = route.request();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'POST,OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(req.postData() || '{}');
    let content = '好';
    if (body.max_tokens !== 5) {
      const said = (body.messages[1].content.split('这次用户说：')[1] || '');
      let out = { reply: '好的。', items: [] };
      if (/卖了/.test(said)) out = { reply: '记好了，一共两笔。', items: [{ kind: 'sale', sku: 's2', qty: 5, period: 'am' }, { kind: 'purchase', cat: 'seasoning', amount: 8, note: '葱' }] };
      else if (/涨到/.test(said)) out = { reply: '好嘞，中碗改成 14 块了，以后卖的按新价算。', items: [{ kind: 'price', sku: 's2', price: 14 }] };
      else if (/生意怎么样/.test(said)) {
        const sys = body.messages[0].content, f = (sys.match(/最值得看的：([^\n]+)/) || [])[1], a = (sys.match(/平均每天经营利润 (¥[\d.]+)/) || [])[1];
        const tips = f ? f.split('；').slice(0, 2) : [];
        out = { reply: '最近一个月挺好的' + (a ? '，平均每天赚 ' + a.replace(/\.\d+$/, '') + '。' : '。') + (tips.length ? '\n' + tips.join('，') + '。' : '') + '\n晚上那趟可以多摆会儿，累了就歇一天，身体要紧。', items: [] };
      }
      content = JSON.stringify(out);
      await wait(1100);
    }
    return route.fulfill({ status: 200, headers: Object.assign({ 'Content-Type': 'application/json' }, cors), body: JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }) });
  });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.clock.install({ time: new Date('2026-12-08T10:20:00') });
  await page.goto('http://localhost:8766/stage.html');
  await page.evaluate(() => { document.getElementById('app').src = 'http://localhost:8765/'; });
  await wait(1500);
  let frame = page.frames().find(f => f.url().startsWith('http://localhost:8765'));
  await frame.evaluate(s => { localStorage.clear(); localStorage.setItem('fuding-zhangben-v1', JSON.stringify(s)); }, seed);
  await frame.evaluate(() => location.reload()); await wait(1500);
  frame = page.frames().find(f => f.url().startsWith('http://localhost:8765'));
  await frame.addStyleTag({ content: '*{scroll-behavior:auto}' });

  // ---------- 小工具 ----------
  const rectOf = sel => frame.evaluate(s => {
    const e = document.querySelector(s); if (!e) throw new Error('找不到 ' + s);
    const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, sel);
  const say = async (t, ms) => { await page.evaluate(x => sub(x), t); if (ms !== 0) await wait(ms || readMs(t)); };
  const clear = () => page.evaluate(() => clearMarks());
  const scrollTo = async (sel, block) => {
    await frame.evaluate(([s, bl]) => document.querySelector(s).scrollIntoView({ block: bl || 'center', behavior: 'smooth' }), [sel, block]);
    await wait(900);
  };
  const scrollTop = async () => { await frame.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await wait(900); };
  async function tap(sel, o) {
    o = o || {};
    // 要点的东西被底部导航挡住、或者在屏幕外：先滚到中间（首页多了 AI 入口后，下面的东西会被挡住）
    const hidden = await frame.evaluate(s => {
      const e = document.querySelector(s); if (!e) return false;
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      const hit = y >= 0 && y <= innerHeight ? document.elementFromPoint(x, y) : null;
      return !hit || !(e === hit || e.contains(hit) || hit.contains(e));
    }, sel);
    if (hidden) { await frame.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'smooth' }), sel); await wait(900); }
    const r = await rectOf(sel);
    const [x, y] = await page.evaluate(r => ring(r), r);
    await wait(o.hint == null ? 900 : o.hint);
    await page.evaluate(([x, y]) => ripple(x, y), [x, y]);
    await page.mouse.click(x, y); ev(o.sound || 'tap');
    await wait(o.after == null ? 650 : o.after);
  }
  async function spot(sel, ms, pad) { await page.evaluate(([r, p]) => spot(r, p), [await rectOf(sel), pad]); if (ms) await wait(ms); }
  async function type(text, delay) { for (const ch of text) { await page.keyboard.type(ch); ev('key'); await wait(delay || 260); } }
  async function chapter(n, title, line) {
    await clear(); await say('', 0);
    await page.evaluate(([n, t, l]) => card('<div class="k">第 ' + n + ' 课</div><div class="h">' + t + '</div><div class="s">' + l + '</div>'), [n, title, line]);
    ev('whoosh'); ev('chapter', { n, title });
    await page.evaluate(([n, t]) => head('第 ' + n + ' 课', t), [n, title]);
    await wait(2800);
    await page.evaluate(() => card(null)); await wait(600);
  }

  // ---------- 开始录 ----------
  const cdp = await ctx.newCDPSession(page);
  const frames = []; let idx = 0;
  cdp.on('Page.screencastFrame', f => {
    const file = 'f' + String(idx++).padStart(6, '0') + '.jpg';
    fs.writeFileSync(OUT + 'frames/' + file, Buffer.from(f.data, 'base64'));
    frames.push({ file, ts: f.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await page.evaluate(() => card('<div class="bowl">' + Icons.mascot(150) + '</div><div class="h">摆摊账本</div><div class="s">使用教程 · 跟着看一遍就会</div>'));
  await wait(300);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });
  ev('start'); ev('chapter', { n: 0, title: '片头' }); ev('ding');
  await wait(3800);

  // 第 1 课：首页
  await chapter(1, '先认识首页', '今天赚了多少，一眼看清');
  await say('打开账本，第一页就是「今日」', 0); await spot('.tabbar [data-page=today]', 2600, 2);
  await say('最上面是*「开始出摊」*，|下一课细说', 0); await spot('#stallBar .start-btn', 2600); await clear();
  await say('今天不摆了？|点下面的「今天不出摊」，选个原因', 0); await spot('#stallBar .rest-link', 3200, 6); await clear();
  await say('红色这条是*小管家*，|说一句话就能记账，第 11 课教', 0); await spot('#aiEntry', 3200, 4); await clear();
  await scrollTo('#board', 'start');
  await say('往下翻，「今日概况」里|是今天*赚了多少钱*', 0); await spot('#board .hero-card', 3400);
  await say('下面是每样东西*卖了几份*', 0); await spot('#board .pchips', 3000);
  await say('再下面是今天的*目标*，|还差几碗一看就知道', 0); await spot('#board .goal-box', 3800);
  await clear(); await scrollTop();

  // 第 2 课：出摊、收摊
  await chapter(2, '出摊、收摊点一下', '摆了多久、在哪儿摆，自动记');
  await say('到了摊位，|先点*「开始出摊」*', 0); await wait(1200); await tap('#stallBar [data-st=start]', { after: 900 });
  await say('时间自动填好了，|记晚了也能改', 0); await spot('#stTime', 2600); await clear();
  await say('在哪儿摆？|第一次点「新增地点」写个名字', 0); await wait(900);
  await tap('#plGrid [data-pl="__new"]', { after: 500 }); await type('菜市场门口', 320); await wait(500);
  await tap('#plAdd', { hint: 600, after: 900 });
  await say('以后就直接点它，|不写也行', 0); await spot('#plGrid', 2600, 6); await clear();
  await say('茶叶蛋*带了几个*，|顺手填上', 0); await tap('#sheet [data-sb=s5]', { after: 200 }); await type('30'); await wait(800);
  await frame.evaluate(() => document.activeElement.blur());
  await tap('#stGo', { hint: 700, after: 1400 });
  await say('上面就显示*出摊中*，|摆了多久一直在走', 0); await spot('#stallBar', 3600, 4); await clear();
  await say('忘了点也没事，|直接卖，会*自动开始出摊*', 0); await wait(2600);
  await say('收摊时点右边的*「收摊」*，|后面第 6 课教', 0); await spot('#stallBar [data-st=close]', 3200, 4); await clear();

  // 第 3 课：卖一份点一下
  await chapter(3, '卖一份，点一下', '最常用的就是这几个红按钮');
  await say('卖出一碗中碗，|就点「中碗」下面的「+1」', 0); await wait(1400);
  await tap('[data-sku=s2] .st-plus', { after: 900 });
  await say('点一下，就记上一碗。|卖几碗，点几下', 0);
  await tap('[data-sku=s2] .st-plus', { hint: 500, after: 500 }); await tap('[data-sku=s1] .st-plus', { hint: 500, after: 500 }); await tap('[data-sku=s4] .st-plus', { hint: 600, after: 1200 });
  await say('点错了不用慌，|下面*「刚记的」*一直在，点「撤销」就行', 0); await spot('#quickButtons .just', 3400, 4); await clear();
  await scrollTo('#recordList');
  await say('刚才卖的，都列在下面这里', 0); await spot('#recordList', 3000); await clear();
  await say('每一笔会按时间*自动分*|早市、午市、晚市', 0); await spot('#recordList .per-tag', 3000, 6); await clear();
  await say('分错了？点这个小标签|就能改', 0); await wait(2400);
  await say('哪一笔记错了，|点它右边的 × 就删掉了', 0); await wait(1200);
  await tap('#recordList [data-del]', { after: 500, sound: 'del' });
  await say('删错了？点上面的「撤销」|就找回来了', 0);
  await tap('#toast .toast-act', { hint: 1300, after: 2000 });
  await scrollTo('#btnBatch');
  await say('一次卖了好几碗？|点「一次记好几份」', 0); await wait(1000); await tap('#btnBatch', { after: 900 });
  await say('填上几份，|再点下面的红按钮记上', 0);
  await tap('#qtyInput', { hint: 700, after: 300 }); await type('5'); await wait(900);
  await say('早上忘了记的，|还能选是*早市*卖的', 0); await wait(600); await tap('#whenChips [data-when=am]', { hint: 600, after: 1200 });
  await tap('#batchOk', { after: 1800 });
  await scrollTo('#btnExtra');
  await say('卖了别的、或者忘了点？|点「直接登记营业额」', 0); await wait(1000); await tap('#btnExtra', { after: 800 });
  await say('填上金额，点「记上」', 0);
  await tap('#amtInput', { hint: 600, after: 200 }); await type('20'); await wait(700);
  await tap('#amtOk', { after: 1600 });

  // 第 4 课：目标
  await chapter(4, '定个今天的目标', '看着进度条，越卖越有劲');
  await scrollTo('#board', 'start');
  await say('出摊时「今日概况」收成一张*红卡片*，|今天赚了多少一眼就看到', 0); await spot('#board [data-board]', 3200, 4); await clear();
  await say('点一下就展开', 0); await wait(1000); await tap('#board [data-board]', { after: 1000 });
  await say('点一下*目标*这块，|就能改今天的目标', 0); await wait(1000); await tap('#board .goal-box', { after: 900 });
  await say('选「卖多少碗」，|填上想卖几碗', 0); await wait(800);
  await tap('[data-gt=bowls]', { hint: 700, after: 500 });
  await frame.fill('#goalInput', ''); await tap('#goalInput', { hint: 500, after: 200 }); await type('10'); await wait(800);
  await tap('#goalOk', { after: 1500 });
  await scrollTo('#board .goal-box');
  await say('进度条会一点点涨', 0); await spot('#board .goal-box', 2600); await clear();
  await scrollTop();
  await say('卖够了，会盖一个*「达成」红章*', 0);
  for (let i = 0; i < 4; i++) await tap('[data-sku=s2] .st-plus', { hint: i ? 300 : 600, after: 300 });
  await scrollTo('#board .goal-box'); ev('ding'); await wait(3600);

  // 第 5 课：买东西
  await chapter(5, '买了东西，记一笔', '花出去的钱也要记，才算得准');
  await scrollTo('#purchaseButtons');
  await say('买了肉、粉这些，|在「今天买东西」里点一下', 0); await wait(1400); await tap('[data-cat=meat]', { after: 900 });
  await say('填上花了多少钱', 0); await tap('#amtInput', { hint: 600, after: 200 }); await type('120'); await wait(900);
  await say('点「记上」就好了', 0); await wait(600); await tap('#amtOk', { after: 1400 });
  await scrollTo('#purchaseList');
  await say('今天花的钱，|首页会自动算进去', 0); await spot('#purchaseList', 3000); await clear();

  // 第 6 课：收摊
  await chapter(6, '收摊：看看这趟赚了多少', '收摊点一下，茶叶蛋数一下');
  await page.clock.setSystemTime(new Date('2026-12-08T14:30:00'));
  await scrollTop();
  await say('收摊了，点右上角的*「收摊」*', 0); await wait(1200); await tap('#stallBar [data-st=close]', { after: 1000 });
  await say('这一趟摆了多久、|收回来多少钱，都算好了', 0); await spot('#sheet .trip-sum', 3200, 4); await clear();
  await say('茶叶蛋数一下*剩几个*，|填上', 0); await tap('#sheet [data-cl=s5]', { after: 200 }); await type('8'); await wait(800);
  await frame.evaluate(() => document.activeElement.blur());
  await say('点「好了」', 0); await wait(600); await tap('#clOk', { after: 1400 });
  await scrollTo('#board .trips-card');
  await say('一天摆几趟都行，|这里加起来算出*时薪*', 0); await spot('#board .trips-card', 3600, 4); await clear();
  await say('时间记错了？|点那一趟就能改', 0); await wait(2400);

  // 第 7 课：账本
  await chapter(7, '账本：每天赚了多少', '像日历一样，翻着看');
  await say('点下面的「账本」', 0); await wait(800); await tap('.tabbar [data-page=ledger]', { after: 900 });
  await say('这里是这一周一共*赚了多少*', 0); await spot('#page-ledger .hero-card', 3000); await clear();
  await scrollTo('#calCard');
  await say('日历上，*红色*是赚钱的日子，|*绿色*是亏钱的日子', 0); await spot('.cal-grid', 4200); await clear();
  await say('没出摊的日子写着*「休」*，|还能看到是什么原因', 0); await spot('[data-rday="2026-12-03"]', 3200, 6); await clear();
  await say('点某一天，|就能看那天卖了什么、买了什么', 0); await wait(1000); await tap('[data-day="2026-12-07"]', { after: 2600 });
  await frame.evaluate(() => document.getElementById('sheet').scrollTo({ top: 400, behavior: 'smooth' })); await wait(2200);
  await tap('#dayClose', { hint: 700, after: 900 });
  await scrollTo('#dayDetail', 'start');
  await say('记错了、多记了？|往下翻到*「明细」*', 0); await spot('.biz-day', 3000, 4); await clear();
  await say('卖的点开，|能看每一笔、一笔一笔删', 0); await wait(600); await tap('.biz-day [data-dsale] .li-main', { after: 2600 });
  await tap('#salesClose', { hint: 600, after: 800 });
  await say('买的东西点一下，|金额、日期、备注都能改', 0); await wait(600); await tap('.biz-day .list-item[data-dedit]:has(.cb.t-s) .li-main', { after: 1800 });
  await say('改好点「改好了」，|不要了点*「删除」*', 0); await spot('#enKeys [data-k=delete]', 2600, 4); await clear();
  await tap('#enClose', { hint: 600, after: 900 });

  // 第 8 课：看板
  await chapter(8, '看板：怎么摆更赚钱', '卖了一阵子，回头看一看');
  await say('点下面的「看板」', 0); await wait(800); await tap('.tabbar [data-page=calc]', { after: 900 });
  await say('最上面替你挑出了|*最值得看的*几句话', 0); await spot('[data-card=find]', 3600, 4); await clear();
  await say('想看近 7 天、近 30 天还是全部，|在这里换', 0); await spot('#bdRange', 3000, 4); await clear();
  await scrollTo('[data-card=per]', 'start');
  await say('早市、午市、晚市比一比，|看的是*每小时赚多少*', 0); await spot('[data-card=per]', 3800, 4); await clear();
  await scrollTo('[data-card=peak]', 'start');
  await say('一天里几点最忙，|提前把料备好', 0); await spot('[data-card=peak]', 3200, 4); await clear();
  await scrollTo('[data-card=place]', 'center');
  await say('在哪儿摆更好，|也一比就知道', 0); await spot('[data-card=place]', 3200, 4); await clear();
  await say('出摊次数太少的，|会写「再出摊几次就能看」，不乱下结论', 0); await wait(3400);
  await say('不想看的，|点右边的箭头*收起来*', 0); await wait(600); await tap('[data-card=place] .bd-fold', { after: 1400 });
  await scrollTo('#page-calc .bd-sec', 'center');
  await say('原来的「估算」在最下面，|点*「算一算」*打开', 0); await wait(900); await tap('#page-calc .bd-sec', { after: 1300 });
  await say('先选卖的是哪一种', 0); await tap('[data-csku=s1]', { after: 900 });
  await say('再填上卖几碗，|马上算出*能赚多少*', 0);
  await frame.fill('#cN', ''); await tap('#cN', { hint: 600, after: 200 }); await type('60'); await wait(700);
  await spot('#cResult', 3000); await clear();
  await say('看到灰色小圆圈「!」，|点一下有说明', 0); await wait(900); await tap('#cResult .tip', { after: 3200 });
  await say('看完点旁边*空白处*，|就关掉了', 0); await wait(900);
  const ph = await page.evaluate(() => { const p = document.getElementById('phone').getBoundingClientRect(); return [p.left + p.width / 2, p.top + 40]; });
  await page.evaluate(([x, y]) => ring({ x: (x - 55) / 1.1 - 32, y: (y - 146) / 1.1 - 32, w: 64, h: 64 }), ph);
  await wait(800); await page.evaluate(([x, y]) => ripple(x, y), ph); await page.mouse.click(ph[0], ph[1]); ev('tap'); await wait(1200);

  // 第 9 课：经营中台 + 备份
  await chapter(9, '改价格，存备份', '两件小事，都很简单');
  await tap('.tabbar [data-page=today]', { hint: 600, after: 700 });
  await scrollTo('.sell-head', 'start');
  await say('价格变了，点右上角的*齿轮*', 0); await wait(1000); await tap('#btnPrices', { after: 1000 });
  await say('改好价格，点「保存」', 0);
  await frame.fill('#pr_s1', ''); await tap('#pr_s1', { hint: 600, after: 200 }); await type('11'); await wait(700);
  await tap('#prOk', { after: 1500 });
  await say('点「店铺」，找到备份', 0); await wait(600); await tap('.tabbar [data-page=shop]', { after: 900 });
  await scrollTo('#btnExport');
  await say('最重要的一件事：|*每天存一份备份*', 0); await spot('#btnExport', 2800); await clear();
  await say('点「导出备份」，|发到微信「文件传输助手」', 0); await spot('#btnExport', 3600); await clear();
  await page.clock.setSystemTime(new Date('2026-12-08T19:30:00'));
  await say('晚上收摊后，|首页也会提醒你「存一份」', 0); await wait(600);
  await tap('.tabbar [data-page=today]', { hint: 700, after: 600 });
  await scrollTop(); await spot('#backupBanner', 2600); await clear();
  await say('点「存一份」，|一样发到微信存着', 0); await wait(900);
  await tap('#bannerSave', { after: 2600 });

  // 第 10 课：中间的「+」记生活账
  await chapter(10, '家里的开销也能记', '点中间的红色「+」');
  await say('买菜、交通这些家里的开销，|点下面中间的红色「+」', 0); await wait(1200); await tap('#btnAdd', { after: 900 });
  await say('上面选「生活账本」', 0); await spot('#entry .en-book', 2200); await clear();
  await say('点一下是什么开销，|比如「买菜」', 0); await wait(900); await tap('#entry [data-cat=veg]', { after: 700 });
  await say('用下面的大键盘，|按出花了多少钱', 0); await wait(600);
  for (const k of ['2', '3', '.', '5']) await tap('#enKeys [data-k="' + k + '"]', { hint: 380, after: 250, sound: 'key' });
  await wait(700);
  await say('不是今天花的？|点「今天」换个日子', 0); await wait(900); await tap('#enDate', { after: 1100 });
  await tap('.dp-quick [data-pick]:nth-child(2)', { after: 900 });
  await say('点「完成」就记好了', 0); await wait(600); await tap('#enKeys [data-k="ok"]', { after: 1600 });
  await say('常花钱的地方这里没有？|点最后的*「添加」*，自己加一个', 0); await wait(600); await tap('#btnAdd', { after: 700 });
  await tap('#enAddCat', { after: 900 });
  await say('起个名字，比如「加油」', 0); await tap('#ceName', { hint: 500, after: 300 }); await type('加油', 450); await wait(500);
  await say('再挑一个图标，|点「加上」', 0); await tap('#cePool [data-ico=car]', { hint: 700, after: 600 }); await tap('#ceOk', { after: 1000 });
  await say('加好了，以后就在这里点。|不用了，再点「添加」，按 × 去掉', 0); await spot('#enCats .en-cat.on', 3400, 4); await clear();
  await tap('#enClose', { hint: 400, after: 700 });
  await say('摆摊的进货、营业额要补记，|点「经营账本」也能记', 0); await wait(600); await tap('#btnAdd', { after: 700 });
  await tap('#entry [data-book=biz]', { after: 900 }); await spot('#enCats', 2400); await clear();
  await tap('#entry [data-book=life]', { hint: 300, after: 700 });
  await say('借钱还钱点「借还」，|分清是我借别人，还是别人借我', 0); await wait(900); await tap('#entry [data-dir=loan]', { after: 900 });
  await spot('#entry .loan-grid', 3200, 6); await clear();
  await say('比如跟张姐借了 2000，|点「我借了别人的钱」', 0); await wait(900); await tap('#entry [data-cat=borrow]', { after: 700 });
  for (const k of ['2', '0', '0', '0']) await tap('#enKeys [data-k="' + k + '"]', { hint: 380, after: 250, sound: 'key' });
  await say('一定要写上是谁，|以后谁欠谁才算得清', 0); await wait(600); await tap('#enNote', { after: 400 }); await type('张姐', 450);
  await wait(600); await tap('#enKeys [data-k="ok"]', { after: 1600 });
  await say('想看这个月花了多少，|点「账本」，再点「生活账本」', 0); await wait(600);
  await tap('.tabbar [data-page=ledger]', { after: 700 }); await scrollTop();
  await tap('.book-seg [data-book=life]', { after: 900 });
  await spot('#page-ledger .hero-card', 2600); await clear();
  await scrollTo('.rank-row', 'center');
  await say('钱都花在哪了，|一眼就知道', 0); await spot('#page-ledger .rank-row', 3000, 6); await clear();
  await scrollTo('.loan-card', 'center');
  await say('借的钱不算花销，|这里单独记着欠谁多少', 0); await spot('#page-ledger .loan-card', 3200, 6); await clear();
  await say('点「按年」，|看一整年花了多少、每月多少', 0); await scrollTop(); await wait(300); await tap('[data-lmode=year]', { after: 900 });
  await spot('#page-ledger .hero-card', 2400); await clear();
  await scrollTo('.mbars', 'center'); await spot('.mbars', 2600, 6); await clear();
  await scrollTop(); await tap('[data-lmode=month]', { hint: 300, after: 300 });
  await tap('.book-seg [data-book=biz]', { hint: 300, after: 300 });

  // 第 11 课：AI 记账
  await chapter(11, '小管家：说一句就办好', '记账、改账、看生意，交代它就行');
  await tap('.tabbar [data-page=today]', { hint: 600, after: 700 }); await scrollTop();
  await say('首页上面这条红色的，|就是*小管家*', 0); await spot('#aiEntry', 2800, 4); await clear();
  await tap('#aiEntry', { after: 900 });
  await say('第一次用，要先填一个|DeepSeek 的*钥匙*', 0); await spot('#aiPage .ai-steps', 3400, 6);
  await say('照这几步，在 DeepSeek 官网|注册、充一点钱、复制钥匙', 3600); await clear();
  await tap('#aiKey', { after: 300 }); await frame.fill('#aiKey', 'sk-jiaocheng0yanshi0yong'); ev('key'); await wait(700);
  await say('粘贴进来，点*「保存并试一下」*', 0); await wait(600); await tap('#aiKeyOk', { after: 1500 });
  await say('连上了就能说话记账，|这一步*只要弄一次*', 3000);
  await say('点输入法上的*话筒*直接说，|这里用打字演示', 0); await wait(600);
  await tap('#aiText', { after: 300 }); await type('早市卖了5碗中碗，买葱花了8块', 170); await wait(500);
  await tap('#aiSend', { after: 2300 });
  await say('一句话，*两笔都记上了*', 0); await spot('#aiBody .ai-msg:last-child .ai-recs', 3200, 6); await clear();
  await say('卖的按店里定的价，|记到摊上', 0); await spot('#aiBody .ai-msg:last-child .ai-rec:nth-child(1)', 3000, 4); await clear();
  await say('记错了？点*「改」*', 0); await wait(600);
  await tap('#aiBody .ai-msg:last-child .ai-rec:nth-child(1) [data-aiedit]', { after: 900 });
  await tap('#aiQty', { after: 200 }); await frame.fill('#aiQty', ''); await type('6', 300);
  await say('改成 6 碗，点「改好了」', 0); await wait(800); await tap('#aiQok', { after: 1300 });
  await say('多记了就点*「删」*', 0); await wait(600);
  await tap('#aiBody .ai-msg:last-child .ai-rec:nth-child(2) [data-aidel]', { after: 900 });
  await say('点错了，|点「找回来」就回来了', 0); await spot('#aiBody .ai-rec.gone', 2400, 4); await clear();
  await tap('#aiBody [data-aiundo]', { after: 1000 });
  await say('改价格也能交代它，|比如「中碗涨到 14 块」', 0); await wait(600);
  await tap('#aiText', { after: 300 }); await type('中碗涨到14块', 200); await wait(400);
  await tap('#aiSend', { after: 2300 });
  await spot('#aiBody .ai-msg:last-child .ai-rec', 2600, 4); await clear();
  await say('不想改了，点「撤销」|就改回去了', 0); await wait(600);
  await tap('#aiBody .ai-msg:last-child [data-aiback]', { after: 1200 });
  await say('看不懂看板？|直接问它「最近生意怎么样」', 0); await wait(600);
  await tap('#aiText', { after: 300 }); await type('最近生意怎么样', 200); await wait(400);
  await tap('#aiSend', { after: 2300 });
  await say('它看着看板的数，|用大白话说给你听', 0); await spot('#aiBody .ai-msg:last-child .ai-bub', 4200, 4); await clear();
  await say('不会用的地方也能问它，|比如「怎么删掉一笔」', 3200);
  await say('不想说话，点*「手动记一笔」*，|跟红色「+」一样', 0); await spot('#aiPage [data-aimanual]', 3200, 4); await clear();
  await say('说的话会发给 DeepSeek 帮忙听懂，|钥匙只存在这部手机里', 3800);
  await tap('#aiBack', { after: 900 });
  await say('想让它怎么称呼你？|去「店铺」里填一下', 0); await wait(600);
  await tap('.tabbar [data-page=shop]', { after: 900 });
  await scrollTo('#aiCall'); await spot('#aiCall', 2000, 6);
  await tap('#aiCall', { hint: 400, after: 300 }); await type('妈', 400); await frame.evaluate(() => { const e = document.getElementById('aiCall'); e.dispatchEvent(new Event('change')); e.blur(); }); await wait(900); await clear();
  await say('下面还能多交代它几句，|比如「回答说短一点」', 0); await spot('#aiExtra', 3000, 6); await clear();
  await scrollTop(); await tap('.tabbar [data-page=today]', { hint: 400, after: 600 });

  // 片尾
  await say('', 0); await page.evaluate(() => head('使用教程', '摆摊账本'));
  await page.evaluate(() => card('<div class="bowl" style="width:150px;height:150px">' + Icons.mascot(116) + '</div><div class="h" style="font-size:46px">记住三件事</div>' +
    '<ol><li><i>1</i>出摊、收摊，点一下</li><li><i>2</i>卖一份，点一下</li><li><i>3</i>买东西记一笔，晚上存一份</li></ol>'));
  ev('whoosh'); ev('chapter', { n: 12, title: '片尾' }); await wait(900); ev('ding'); await wait(5200);
  ev('end');
  await cdp.send('Page.stopScreencast');
  await wait(300);
  fs.writeFileSync(OUT + 'events.json', JSON.stringify({ frames, events }, null, 1));
  console.log('frames', frames.length, 'seconds', (events[events.length - 1].t - events.find(e => e.type === 'start').t).toFixed(1));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
