/**
 * 出た目の履歴と統計（偏りのグラフ）
 * 数字ごとの回数の棒グラフ（点線は、どの数字も同じ確率で出たときの回数）と、色・偶奇・ハイロー・ダズン・コラムの割合
 * 玉は毎回、ほかの回と関係なく出る（前に出た目は、次に影響しない）。偏りは、回数が少ないほど大きく見える
 */

import { statsOf, colorOf, COLOR_TEXT } from './game.js';
import { numberHtml } from './art.js';

// 出た目の説明（赤・奇数・ロー・ダズン1・コラム2 など）
export function numberFacts(n) {
    if (n === 0) return '緑（0）。外側の賭けはすべて外れ';
    const parts = [COLOR_TEXT[colorOf(n)], n % 2 === 0 ? '偶数' : '奇数', n <= 18 ? 'ロー' : 'ハイ', `ダズン${Math.ceil(n / 12)}`, `コラム${n % 3 === 0 ? 3 : n % 3}`];
    return parts.join('・');
}

const pct = (n, total) => (total === 0 ? '0%' : `${Math.round(n / total * 100)}%`);
const FILL = { green: '#2aa05f', red: '#d0404e', black: '#39424a' };

// 数字ごとの棒グラフ（SVG）
function barsSvg(counts, total) {
    const W = 370;
    const H = 110;
    const base = 16;      // 下の数字の高さ
    const top = 6;
    const bar = W / 37;
    const expected = total / 37;
    const max = Math.max(1, ...counts, Math.ceil(expected * 1.3));
    const y = (v) => H - base - (H - base - top) * v / max;
    const bars = counts.map((c, n) => `<rect x="${(n * bar + 1).toFixed(2)}" y="${y(c).toFixed(2)}" width="${(bar - 2).toFixed(2)}" height="${Math.max(0, H - base - y(c)).toFixed(2)}" rx="1.5" fill="${FILL[colorOf(n)]}"><title>${n}：${c}回</title></rect>`).join('');
    const labels = [0, 6, 12, 18, 24, 30, 36].map(n => `<text x="${(n * bar + bar / 2).toFixed(2)}" y="${H - 3}" text-anchor="middle" class="st-tick">${n}</text>`).join('');
    const line = total > 0 ? `<line x1="0" x2="${W}" y1="${y(expected).toFixed(2)}" y2="${y(expected).toFixed(2)}" class="st-expected"/>` : '';
    return `<svg class="st-bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="数字ごとに出た回数の棒グラフ">${bars}${line}${labels}</svg>`;
}

// 割合の横棒（左から：名前・棒・回数）。expect は、偏りがないときの割合（0〜1）
function rate(label, n, total, expect, cls = '') {
    const share = total === 0 ? 0 : n / total;
    return `<div class="st-rate"><span class="st-name">${label}</span>`
        + `<span class="st-track"><i class="st-fill ${cls}" style="width:${(share * 100).toFixed(1)}%"></i><u class="st-mark" style="left:${(expect * 100).toFixed(1)}%"></u></span>`
        + `<span class="st-n">${n}<small>${pct(n, total)}</small></span></div>`;
}

export function statsHtml({ counts, history, spins }) {
    const s = statsOf(counts);
    if (s.total === 0) return '<p class="muted st-empty">まだ玉が回っていません。回すと、出た目がここに集まります。</p>';
    const ranked = counts.map((c, n) => ({ n, c })).sort((a, b) => b.c - a.c || a.n - b.n);
    const hot = ranked.slice(0, 3).filter(r => r.c > 0);
    const never = counts.map((c, n) => ({ n, c })).filter(r => r.c === 0).map(r => r.n);
    const recent = history.slice(-30).reverse();
    return `<section><h3>出た目（${spins}回）</h3><div class="st-recent">${recent.map(n => numberHtml(n)).join('')}</div></section>`
        + `<section><h3>数字ごとの回数</h3>${barsSvg(counts, s.total)}<p class="st-note">点線は、どの数字も同じ確率（${(100 / 37).toFixed(1)}%）で出たときの回数です。</p></section>`
        + `<section><h3>色・偶奇・ハイロー</h3>${rate('赤', s.red, s.total, 18 / 37, 'red')}${rate('黒', s.black, s.total, 18 / 37, 'black')}${rate('緑（0）', s.zero, s.total, 1 / 37, 'green')}`
        + `${rate('偶数', s.even, s.total, 18 / 37)}${rate('奇数', s.odd, s.total, 18 / 37)}${rate('ロー', s.low, s.total, 18 / 37)}${rate('ハイ', s.high, s.total, 18 / 37)}</section>`
        + `<section><h3>ダズン・コラム</h3>${s.dozens.map((n, i) => rate(`ダズン${i + 1}`, n, s.total, 12 / 37)).join('')}${s.columns.map((n, i) => rate(`コラム${i + 1}`, n, s.total, 12 / 37)).join('')}</section>`
        + `<section><h3>よく出た目</h3><div class="st-recent">${hot.map(r => `<span class="st-hot">${numberHtml(r.n)}<small>${r.c}回</small></span>`).join('') || '—'}</div>`
        + `${never.length > 0 && never.length < 37 ? `<p class="st-note">まだ出ていない目：${never.join('・')}</p>` : ''}</section>`;
}

