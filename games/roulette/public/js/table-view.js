/**
 * ベットの盤（テーブル）の絵と、置いたチップの表示
 * 縦長の盤：上に 0、横3つが1行（1・2・3 / 4・5・6 / …）で12行、左に3つのダズン、右に6つの外側の賭け（ロー・偶数・赤・黒・奇数・ハイ）、下に3つのコラム
 * 数字のあいだと角には、小さな丸（置き場所）がある。辺の中ほど＝スプリット、4つの角＝コーナー、左の端＝ストリートとライン（行の中ほどと、行のあいだ）、0 の下の辺＝0 とのスプリット
 * 画面と遊び方の図で、同じ部品を使う
 */

import { REDS, colorOf, betName, betNumbers } from './game.js';

export const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));
const chipClass = (n) => (n >= 500 ? 'c500' : n >= 100 ? 'c100' : n >= 50 ? 'c50' : n >= 10 ? 'c10' : 'c5');

const SIDES = [
    ['low', 'ロー', '1〜18'], ['even', '偶数', ''], ['red', '赤', ''], ['black', '黒', ''], ['odd', '奇数', ''], ['high', 'ハイ', '19〜36']
];

// opts.marks：Map（賭けのキー → { amount, hit }）。置いたチップを出す
// opts.win：当たった目（その数字を光らせる）。opts.glow：Set（数字。遊び方の図で、色をつける数字）
// opts.rows：[はじめ, おわり)（数字の行。省くと全部）。切り出すと、ダズン・外側・コラムは出さない
// opts.spots：置き場所の丸を出すか（既定は出す）。opts.names：数字のセルに aria-label を付けるか
export function tableHtml({ marks = new Map(), win = null, glow = null, rows = [0, 12], spots = true, cls = '', zero = rows[0] === 0 } = {}) {
    const [r0, r1] = rows;
    const full = r0 === 0 && r1 === 12;
    const rowCount = r1 - r0;
    const top = zero ? 1 : 0;                   // 数字の行の前にある行の数
    const bottom = full ? 1 : 0;                // 下のコラムの行
    const gridRows = top + rowCount + bottom;
    const numRow = (r) => top + (r - r0) + 1;   // 数字の行 r の、グリッドの行番号（1 から）
    const colAt = (c) => 2 + c;                  // 数字の列 c のグリッドの列番号（左右の1列ずつは、ストリップか余白）
    const mark = (key, extra = '') => {
        const m = marks.get(key);
        if (!m) return '';
        return `<i class="mk ${chipClass(m.amount)} ${m.hit === true ? 'won' : m.hit === false ? 'lost' : ''} ${extra}">${fmt(m.amount)}</i>`;
    };
    const cell = (key, label, area, classes = '') => {
        const has = marks.has(key);
        return `<button type="button" class="cell ${classes} ${has ? 'has' : ''}" data-bet="${key}" style="grid-area:${area}" aria-label="${betName(key)}">${label}${mark(key)}</button>`;
    };
    let html = '';
    if (zero) html += cell('n:0', '0', `1 / ${colAt(0)} / 2 / ${colAt(2) + 1}`, `num green ${win === 0 ? 'win' : ''} ${glow?.has(0) ? 'glow' : ''}`);
    for (let r = r0; r < r1; r++) {
        for (let c = 0; c < 3; c++) {
            const n = r * 3 + c + 1;
            const lit = glow?.has(n) ? 'glow' : '';
            html += cell(`n:${n}`, `<b>${n}</b>`, `${numRow(r)} / ${colAt(c)}`, `num ${colorOf(n)} ${win === n ? 'win' : ''} ${lit}`);
        }
    }
    if (full) {
        for (let k = 0; k < 3; k++) {
            html += cell(`doz:${k + 1}`, `<b>${k * 12 + 1}〜${k * 12 + 12}</b>`, `${2 + k * 4} / 1 / ${6 + k * 4} / 2`, 'out dozen');
        }
        SIDES.forEach(([key, name, note], i) => {
            const diamond = key === 'red' || key === 'black' ? `<s class="dia ${key}"></s>` : '';
            html += cell(key, `${diamond}<b>${name}</b>${note ? `<small>${note}</small>` : ''}`, `${2 + i * 2} / 5 / ${4 + i * 2} / 6`, `out side ${key}`);
        });
        for (let k = 0; k < 3; k++) html += cell(`col:${k + 1}`, '<b>コラム</b>', `${top + rowCount + 1} / ${colAt(k)}`, 'out column');
    }
    // 置き場所の丸：数字の領域の上に重ねる（位置は、領域に対する割合）
    if (spots) {
        const at = (x, y, key, kind) => {
            const m = marks.get(key);
            const lit = glow?.has(key) ? 'glow' : '';
            return `<button type="button" class="spot ${kind} ${m ? 'has' : ''} ${lit}" data-bet="${key}" style="left:${(x * 100 / 3).toFixed(3)}%;top:${(y * 100 / rowCount).toFixed(3)}%" aria-label="${betName(key)}">${mark(key)}</button>`;
        };
        let s = '';
        for (let r = r0; r < r1; r++) {
            const y = r - r0;
            for (let c = 0; c < 3; c++) {
                const n = r * 3 + c + 1;
                if (c < 2) s += at(c + 1, y + 0.5, `s:${n}-${n + 1}`, 'split');           // 横に隣り合う2つ
                if (r + 1 < r1) s += at(c + 0.5, y + 1, `s:${n}-${n + 3}`, 'split');       // 縦に隣り合う2つ
                if (c < 2 && r + 1 < r1) s += at(c + 1, y + 1, `c:${n}`, 'corner');          // 4つの角
            }
            s += at(0, y + 0.5, `t:${r * 3 + 1}`, 'street');                              // 行の3つ
            if (r + 1 < r1) s += at(0, y + 1, `l:${r * 3 + 1}`, 'line');                     // 行のあいだ（6つ）
        }
        if (zero) for (let c = 0; c < 3; c++) s += at(c + 0.5, 0, `s:0-${(r0 * 3) + c + 1}`, 'split zero'); // 0 とのスプリット
        html += `<div class="spots" style="grid-area:${numRow(r0)} / ${colAt(0)} / ${numRow(r1 - 1) + 1} / ${colAt(2) + 1}">${s}</div>`;
    }
    return `<div class="table ${full ? 'full' : 'part'} ${cls}" style="--rows:${gridRows}">${html}</div>`;
}

// 置いた賭けの一覧（キー → { amount, hit }）の Map にする
export function marksOf(bets) {
    return new Map(bets.map(b => [b.key, { amount: b.amount, hit: b.hit ?? null }]));
}

// 賭けが指す数字を Set にする（図の強調に使う）
export const glowOf = (key) => new Set([...(betNumbers(key) ?? []), key]);
export { REDS };
