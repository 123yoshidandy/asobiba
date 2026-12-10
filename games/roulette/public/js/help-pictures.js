/**
 * 遊び方の図：画面と同じ盤・円盤・チップ（table-view.js の tableHtml、art.js の wheelSvg・chipHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 払いの倍率・数字の範囲は、ゲームの判定（betNumbers・betMultiplier）から出す
 *   場面：wheel / table / straight / street / outside / payout / zero
 */

import { wheelSvg, numberHtml } from './art.js';
import { tableHtml, glowOf, marksOf } from './table-view.js';
import { betNumbers, betMultiplier, colorOf, REDS } from './game.js';

const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const item = (body, text = '') => `<div class="pic-card">${body}${text ? `<span class="pic-note">${text}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const unionGlow = (...keys) => new Set(keys.flatMap(key => [...glowOf(key)]));
const miniTable = (opts) => `<div class="pic-table" inert>${tableHtml({ spots: true, ...opts, cls: `mini ${opts.cls ?? ''}` })}</div>`;

const SCENES = {
    // 円盤：玉が入った数字が、結果
    wheel: () => pic(`${item(`<div class="pic-wheel">${wheelSvg({ ball: 17 })}</div>`, '玉が 17 に入った')}${caption([
        '円盤には <b>0〜36 の37マス</b>',
        '玉が入った数字で、当たりが決まる',
        `17 は ${numberHtml(17)}（${colorOf(17) === 'black' ? '黒' : '赤'}）`
    ])}`),

    // 盤の見かた：全体
    table: () => pic(`${miniTable({ cls: 'whole' })}${caption([
        '上：<b>0</b>',
        '中：<b>1〜36</b>（横3つが1行）',
        '左：<b>ダズン</b>（12個）',
        '右：<b>ロー・偶数・赤・黒・奇数・ハイ</b>',
        '下：<b>コラム</b>（縦12個）'
    ])}`),

    // 数字・スプリット
    straight: () => {
        const marks = marksOf([{ key: 'n:5', amount: 50 }, { key: 's:8-9', amount: 10 }]);
        return pic(`${miniTable({ rows: [0, 4], marks, glow: unionGlow('n:5', 's:8-9') })}${caption([
            '数字をタップ：<b>ストレート</b>（36倍）',
            '数字のあいだの丸：<b>スプリット</b>（隣り合う2つ・18倍）',
            '5 に 50、8 と 9 に 10 を置いたところ'
        ])}`);
    },

    // ストリート・コーナー・ライン
    street: () => {
        const marks = marksOf([{ key: 't:4', amount: 10 }, { key: 'c:8', amount: 10 }, { key: 'l:7', amount: 10 }]);
        return pic(`${miniTable({ rows: [0, 5], marks, glow: unionGlow('t:4', 'c:8', 'l:7') })}${caption([
            '左の端の丸：<b>ストリート</b>（横3つ・12倍）',
            '行のあいだの丸：<b>ライン</b>（横6つ・6倍）',
            '4つの角の丸：<b>コーナー</b>（四角の4つ・9倍）'
        ])}`);
    },

    // 外側の賭け
    outside: () => {
        const marks = marksOf([{ key: 'red', amount: 50 }, { key: 'doz:2', amount: 10 }, { key: 'col:3', amount: 10 }]);
        return pic(`${miniTable({ marks, spots: false, cls: 'whole' })}${caption([
            '<b>赤・黒</b>、<b>偶数・奇数</b>、<b>ハイ・ロー</b>：2倍',
            '<b>ダズン</b>（左の3つ）、<b>コラム</b>（下の3つ）：3倍',
            `赤の数字は ${REDS.length} 個。0 は緑`
        ])}`);
    },

    // 払い：賭けの種類ごとの倍率と数字の数
    payout: () => {
        const rows = [
            ['ストレート', 'n:17'], ['スプリット', 's:8-9'], ['ストリート', 't:7'], ['コーナー', 'c:8'], ['ライン', 'l:7'],
            ['コラム・ダズン', 'doz:1'], ['赤黒・偶奇・ハイロー', 'red']
        ];
        return pic(`<div class="pic-stack">${rows.map(([name, key], i) => `<div class="pic-line"><b class="pic-rank ${i === 0 ? 'best' : ''}">${betNumbers(key).length}個</b><span>${name}</span><b class="pic-gain">${betMultiplier(key)}倍</b></div>`).join('')}</div>${caption([
            `10 を賭けて当たると、<b>${10 * betMultiplier('n:17')}</b>（ストレート）が戻る`,
            '賭けた分を含む額が戻る'
        ])}`);
    },

    // 0 のとき
    zero: () => {
        const marks = marksOf([{ key: 'red', amount: 50 }, { key: 'n:0', amount: 10 }]);
        return pic(`${item(`<div class="pic-wheel small">${wheelSvg({ ball: 0 })}</div>`, '0 が出た')}${arrow}${miniTable({ marks, glow: new Set([0]), cls: 'whole' })}${caption([
            '0 に賭けていれば <b>36倍</b>',
            '0 とのスプリットや、0 を含む数字の賭けも当たる',
            '赤・偶数・ダズンなどの外側は<b>外れ</b>（返金なし）'
        ])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
