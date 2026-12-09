/**
 * 遊び方の図。ゲームの画面と同じ部品（art.js の絵・shape.js の切り口）で、小さなパズルを描く
 * ピース数の表は、ルールの定数（game.js の SIZES）から出す
 *
 * 場面：goal（絵をピースに切り分けた）・drag（トレイから盤へ）・tap（選んでタップ）・join（隣とつながる）
 *       toggles（枠と下絵）・zoom（拡大）・counts（ピース数の表）
 */

import { miniPuzzle, miniPiece } from './art.js';
import { SIZES, COUNTS } from './game.js';

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const noted = (html, note) => `<div class="pic-card">${html}<span class="pic-note">${note}</span></div>`;

const ALL = Array.from({ length: 12 }, (_, i) => i);
const base = { cols: 4, rows: 3, seed: 5 };

// トレイの見本（2〜3枚のピース）
const tray = (prefix, pieces, picture, selected = null) =>
    `<div class="mini-tray">${pieces.map((piece, i) => `<span class="${piece === selected ? 'sel' : ''}">${miniPiece({ ...base, picture, piece, prefix: `${prefix}${i}-`, size: 26 })}</span>`).join('')}</div>`;

const SCENES = {
    goal: () => `${miniPuzzle({ ...base, picture: 3, prefix: 'hg-', placed: ALL.filter(i => i !== 6 && i !== 9), moved: [{ piece: 6, dx: 170, dy: -34, rot: 14 }], width: 170 })}
        <div class="pic-cap">絵が<b>ピース</b>に切り分けてあります。ピースの形は、でこぼこの切り口で<b>隣と噛み合います</b>。</div>`,

    drag: () => `${noted(tray('hd-', [5, 2, 10], 3), 'トレイ')}${arrow}${noted(miniPuzzle({ ...base, picture: 3, prefix: 'hd2-', placed: ALL.filter(i => i !== 5), moved: [{ piece: 5, dx: 14, dy: -8, rot: 6 }], width: 96 }), '近くで離す')}
        <div class="pic-cap">ピースを<b>上へドラッグ</b>して、正しい場所の近くで離すと、<b>ぴたっとはまります</b>。</div>`,

    tap: () => `${noted(tray('ht-', [5, 2, 10], 3, 5), '① 選ぶ')}${arrow}${noted(miniPuzzle({ ...base, picture: 3, prefix: 'ht2-', placed: ALL.filter(i => i !== 5), glow: [5], width: 96 }), '② 場所をタップ')}
        <div class="pic-cap">トレイで<b>タップして選び</b>、盤の置きたい場所を<b>タップ</b>してもはまります。</div>`,

    join: () => `${noted(miniPuzzle({ ...base, picture: 3, prefix: 'hj-', placed: [0, 1, 5, 10], slots: 'frame', width: 100 }), 'はめる前')}${arrow}${noted(miniPuzzle({ ...base, picture: 3, prefix: 'hj2-', placed: [0, 1, 5, 6, 10], joined: true, slots: 'frame', width: 100 }), 'つながる')}
        <div class="pic-cap">隣どうしがはまると、境目の線が消えて<b>つながります</b>。つながった部分が、1枚の絵になっていきます。</div>`,

    toggles: () => `${noted(miniPuzzle({ ...base, picture: 8, prefix: 'hf-', placed: [0, 1, 4, 5], joined: true, slots: 'frame', width: 84 }), '枠（初め）')}${noted(miniPuzzle({ ...base, picture: 8, prefix: 'hf2-', placed: [0, 1, 4, 5], joined: true, slots: 'plain', width: 84 }), '枠なし')}${noted(miniPuzzle({ ...base, picture: 8, prefix: 'hf3-', placed: [0, 1, 4, 5], joined: true, slots: 'ghost', width: 84 }), '下絵')}
        <div class="pic-cap">下のボタンの<b>枠</b>と<b>下絵</b>で、盤の見え方を変えます。</div>`,

    zoom: () => `${noted(miniPuzzle({ ...base, picture: 7, prefix: 'hz-', placed: ALL.filter(i => i % 2 === 0), width: 110 }), '全体')}${arrow}${noted(miniPuzzle({ ...base, picture: 7, prefix: 'hz2-', placed: ALL.filter(i => i % 2 === 0), width: 110, viewBox: '-10 -10 220 165' }), '拡大')}
        <div class="pic-cap"><b>つまむ</b>と拡大・縮小、<b>なぞる</b>と動かせます。ボタン（＋ － 全体）でも。</div>`,

    counts: () => `<table class="pic-table">
        <tr><th>ピース</th>${COUNTS.map(n => `<th>${n}</th>`).join('')}</tr>
        <tr><th>並び</th>${COUNTS.map(n => `<td>${SIZES[n].cols}×${SIZES[n].rows}</td>`).join('')}</tr>
    </table>`
};

// [data-pic] の中身を入れる（起動のときに1回）
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (!scene) return;
        el.className = 'pic';
        el.innerHTML = scene();
    });
}
