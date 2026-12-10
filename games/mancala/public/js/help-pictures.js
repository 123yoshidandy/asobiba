/**
 * 遊び方の図：盤と同じ部品（木の台・彫った穴・ガラス玉の種・ストア）で、小さな場面を描く
 * ui.js の renderHelp の文字列に ${pic('sow')} の形で入れる（docs/help-pictures.md）
 *   場面：setup / sow / skip / extra / capture / nocapture / end
 * 図の向きは盤と同じ（自分は下の段で左から右へ、右端がストア。相手は上の段で右から左へ、左端がストア）
 */

import { seedsHtml } from './art.js';

// 図の1マス。n は穴の種の数、store はストアの種の数。mark：from 選ぶ穴（金の白い輪）・land 最後の種が入る所（金の輪）・out 飛ばす・取られる所（赤い輪）
function cell({ c, r, n, store, mark = '', span = 0 }) {
    const style = `grid-column:${c};grid-row:${span ? `${r} / span ${span}` : r}`;
    if (store !== undefined) return `<div class="store ${mark}" style="${style}">${seedsHtml(store, 'store')}<span class="num">${store}</span></div>`;
    return `<div class="slot" style="${style}"><div class="pit ${mark}">${seedsHtml(n, 'pit', c + r)}${n ? `<span class="num">${n}</span>` : ''}</div></div>`;
}

const grid = (cols, rows, cells, pc = 38) => `<span class="pic-board" style="--pc:${pc}px;grid-template-columns:repeat(${cols}, var(--pc));grid-template-rows:repeat(${rows}, var(--pc))" aria-hidden="true">${cells.map(cell).join('')}</span>`;

// 盤全体（8列×2段）。me・opp は穴の種の数（左から k = 0〜5）、marks は { m0: 'from', o3: 'out', ms: 'land', os: 'out' } の形
function fullBoard({ me, opp, ms = 0, os = 0, marks = {}, pc = 30 }) {
    const cells = [{ c: 1, r: 1, store: os, span: 2, mark: marks.os }, { c: 8, r: 1, store: ms, span: 2, mark: marks.ms }];
    me.forEach((n, k) => cells.push({ c: 2 + k, r: 2, n, mark: marks[`m${k}`] }));
    opp.forEach((n, k) => cells.push({ c: 7 - k, r: 1, n, mark: marks[`o${k}`] }));
    return grid(8, 2, cells, pc);
}

// 自分の穴1段とストア（7列×1段）。穴の種の数 6つと、ストア。marks は { 0: 'from', 6: 'land' }
const lane = (seeds, store, marks = {}) => grid(7, 1, [...seeds.map((n, k) => ({ c: 1 + k, r: 1, n, mark: marks[k] })), { c: 7, r: 1, store, mark: marks[6] }], 34);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const down = '<span class="pic-arrow" aria-hidden="true">↓</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
// 前と後を縦に並べる（盤が幅いっぱいになるので、横には並べない）
const vpanel = (before, after) => `<div class="pic-panel v">${before}${down}${after}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // はじめの盤
    setup: () => `<div class="pic">${panel(fullBoard({ me: [4, 4, 4, 4, 4, 4], opp: [4, 4, 4, 4, 4, 4] }))}${caption([
        '各穴に<b>4個</b>。ストアは空',
        '<b>下の段が自分</b>、右端が自分のストア。上の段が相手で、左端が相手のストア'
    ])}</div>`,

    // 選んだ穴の種を、隣から1つずつ
    sow: () => `<div class="pic">${vpanel(lane([4, 4, 4, 4, 4, 4], 0, { 1: 'from' }), lane([4, 0, 5, 5, 5, 5], 0, { 2: 'land', 3: 'land', 4: 'land', 5: 'land' }))}${caption([
        '選んだ穴（白い輪）の<b>4個</b>を、<b>右隣から1つずつ</b>入れる',
        '下の段は右へ、ストアのあとは上の段を左へ進む（反時計回り）'
    ])}</div>`,

    // 相手のストアは飛ばす
    skip: () => `<div class="pic">${panel(fullBoard({ me: [5, 4, 4, 4, 4, 0], opp: [5, 5, 5, 5, 5, 5], ms: 1, os: 0, marks: { m5: 'from', m0: 'land', os: 'out' } }))}${caption([
        '右端の穴の<b>8個</b>：自分のストア、相手の穴6つ、<b>相手のストアは飛ばして</b>、自分の穴1つ目'
    ])}</div>`,

    // 最後がストアならもう一度
    extra: () => `<div class="pic">${vpanel(lane([4, 4, 4, 3, 4, 4], 0, { 3: 'from' }), lane([4, 4, 4, 0, 5, 5], 1, { 6: 'land' }))}${caption([
        '最後の1個が<b>自分のストア</b>に入ったら、<b>もう一度</b>まける'
    ])}</div>`,

    // 空の穴で終わると、向かいを取る
    capture: () => `<div class="pic">${vpanel(grid(5, 2, [
        { c: 5, r: 1, store: 5, span: 2 },
        { c: 1, r: 2, n: 2, mark: 'from' }, { c: 2, r: 2, n: 0 }, { c: 3, r: 2, n: 0, mark: 'land' }, { c: 4, r: 2, n: 3 },
        { c: 1, r: 1, n: 4 }, { c: 2, r: 1, n: 1 }, { c: 3, r: 1, n: 3, mark: 'out' }, { c: 4, r: 1, n: 2 }
    ]), grid(5, 2, [
        { c: 5, r: 1, store: 9, span: 2, mark: 'land' },
        { c: 1, r: 2, n: 0 }, { c: 2, r: 2, n: 1 }, { c: 3, r: 2, n: 0 }, { c: 4, r: 2, n: 3 },
        { c: 1, r: 1, n: 4 }, { c: 2, r: 1, n: 1 }, { c: 3, r: 1, n: 0 }, { c: 4, r: 1, n: 2 }
    ]))}${caption([
        '最後の1個が自分の<b>空の穴</b>に入り、<b>向かいに種がある</b>と、向かいの3個と最後の1個、合わせて<b>4個</b>をストアへ取る'
    ])}</div>`,

    // 取れない場合
    nocapture: () => `<div class="pic-stack">
        <div class="pic">${panel(`${grid(2, 2, [
            { c: 1, r: 2, n: 1, mark: 'from' }, { c: 2, r: 2, n: 0, mark: 'land' }, { c: 1, r: 1, n: 3 }, { c: 2, r: 1, n: 0, mark: 'out' }
        ])}${arrow}${grid(2, 2, [
            { c: 1, r: 2, n: 0 }, { c: 2, r: 2, n: 1 }, { c: 1, r: 1, n: 3 }, { c: 2, r: 1, n: 0 }
        ])}`)}${caption(['向かいの穴が<b>空</b>なら、取れない（種は穴に残る）'])}</div>
        <div class="pic">${panel(`${grid(3, 2, [
            { c: 3, r: 1, store: 0, span: 2 }, { c: 1, r: 2, n: 3 }, { c: 2, r: 2, n: 2, mark: 'from' }, { c: 1, r: 1, n: 2 }, { c: 2, r: 1, n: 0, mark: 'land' }
        ])}${arrow}${grid(3, 2, [
            { c: 3, r: 1, store: 1, span: 2 }, { c: 1, r: 2, n: 3 }, { c: 2, r: 2, n: 0 }, { c: 1, r: 1, n: 2 }, { c: 2, r: 1, n: 1 }
        ])}`)}${caption(['<b>相手の側</b>の空の穴で終わっても、取れない'])}</div>
    </div>`,

    // 終わりと残りの種
    end: () => `<div class="pic">${vpanel(fullBoard({ me: [0, 0, 0, 0, 0, 1], opp: [0, 2, 0, 0, 3, 0], ms: 24, os: 18, marks: { m5: 'from' } }), fullBoard({ me: [0, 0, 0, 0, 0, 0], opp: [0, 0, 0, 0, 0, 0], ms: 25, os: 23, marks: { ms: 'land', os: 'land' } }))}${caption([
        '自分の側の穴が<b>すべて空</b>になったら終わり',
        '相手の側に残った5個は、<b>相手のストアへ</b>入る。25 対 23 で、ストアの多い方の勝ち'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
