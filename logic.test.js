const L = require('../logic.js'); const assert = require('assert');
// 祝日（2026年の既知の日付）
const h = L.holidaysOfYear(2026);
assert.equal(h['2026-03-20'], '春分の日'); assert.equal(h['2026-09-23'], '秋分の日');
assert.equal(h['2026-01-12'], '成人の日'); assert.equal(h['2026-07-20'], '海の日');
assert.equal(h['2026-09-21'], '敬老の日'); assert.equal(h['2026-09-22'], '国民の休日');
assert.equal(h['2026-10-12'], 'スポーツの日'); assert.equal(h['2026-11-03'], '文化の日');
assert.equal(h['2026-05-06'], '振替休日');            // 5/3(日)の振替
assert.equal(h['2026-12-31'], undefined);              // 大晦日は祝日でない
assert.equal(L.holidaysOfYear(2027)['2027-03-21'], '春分の日');
assert.equal(L.holidaysOfYear(2027)['2027-03-22'], '振替休日');
// 表示期間
const p = L.period(new Date(2026, 10, 5)); assert.deepEqual(p, { start: '2026-11-05', end: '2027-01-31' });
assert.deepEqual(L.monthsOf(p), ['2026-11', '2026-12', '2027-01']);
// 引き落とし
const data = { deductedUntil: '2026-11-01', categories: [{ name: '果菜', items: [{ name: 'トマト', stock: 100 }] }],
  partners: [{ name: 'A', qty: { '果菜/トマト': { '2026-11-02': 5, '2026-11-03': 3, '2026-11-10': 9 } } },
             { name: 'B', qty: { '果菜/トマト': { '2026-11-02': 2 } } }] };
const r = L.pendingDeduction(data, new Date(2026, 10, 4));   // 昨日=11/03
assert.deepEqual(r.days, ['2026-11-02', '2026-11-03']); assert.equal(r.byItem['果菜/トマト'], 10);
assert.equal(L.totalFor(data.partners, '果菜/トマト', '2026-11-04', '2026-11-30'), 9);
assert.equal(L.pendingDeduction({ ...data, deductedUntil: null }, new Date(2026, 10, 4)).init, true);
// 取引先CSV
const csv = '﻿2026/11/05,,,\r\n2026/11,2026/11/05,2026/11/06,2026/12/01\r\nトマト,3,,5\r\n"きゅうり,A",2,x,0\r\n\r\n2026/12,2026/12/01\r\nトマト,7\r\n';
const pc = L.parsePartnerCsv(csv);
assert.deepEqual(pc.cells, [{ name: 'トマト', date: '2026-11-05', qty: 3 }, { name: 'トマト', date: '2026-12-01', qty: 5 },
  { name: 'きゅうり,A', date: '2026-11-05', qty: 2 }, { name: 'トマト', date: '2026-12-01', qty: 7 }]);
assert.deepEqual(pc.items, ['トマト', 'きゅうり,A']);
assert.equal(pc.bad.length, 1); assert.ok(pc.bad[0].reason.includes('x'));
console.log('logic ok');
