/**
 * 遊び方の図（画面と同じタイルの部品で描く。数字は game.js の slide() で計算する）
 * index.html の [data-pic="<名前>"] の中に入れる
 */

import { slide, LEVELS, DIR_ARROWS } from './game.js';
import { staticBoardHtml } from './art.js';

const caption = (text) => `<p class="pic-cap">${text}</p>`;
const pic = (inner) => `<div class="pic">${inner}</div>`;
const arrow = (text = '→') => `<span class="pic-arrow" aria-hidden="true">${text}</span>`;
const row = (cells, label, highlight) => staticBoardHtml(cells, cells.length, { label, highlight });

// 1行を滑らせる（動かない行は、そのまま返す）
const slideRow = (cells) => {
    // 1行だけを滑らせるため、n×n の盤の先頭の行に置いて、先頭の行だけ取り出す
    const n = cells.length;
    const board = [...cells, ...new Array(n * (n - 1)).fill(0)];
    return slide(board, n, 'left').board.slice(0, n);
};

export const SCENES = {
    // 目標：目標のタイルを作る
    goal: () => {
        const board = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        board[5] = 2048;
        board[6] = 256;
        board[9] = 8;
        return pic(`${staticBoardHtml(board, 4, { label: '2048のタイルがある盤', highlight: { 5: 'ok' } })}${caption('同じ数字を合体させて、<strong>2048</strong> のタイルを作ります。')}`);
    },
    // 滑る：全部のタイルが向きに滑る
    slide: () => {
        const before = [0, 2, 0, 4];
        const after = slideRow(before);
        return pic(`${row(before, '動かす前')}${arrow()}${row(after, `${DIR_ARROWS.left}に動かしたあと`)}${caption(`${DIR_ARROWS.left} に動かすと、全部のタイルが左へ寄ります。`)}`);
    },
    // 合体：同じ数字がぶつかると2倍
    merge: () => {
        const before = [2, 2, 4, 0];
        const after = slideRow(before);
        return pic(`${row(before, '動かす前', { 0: 'ok', 1: 'ok' })}${arrow()}${row(after, '動かしたあと', { 0: 'ok' })}${caption('同じ数字がぶつかると、<strong>合体して2倍</strong>になります（2 + 2 = 4）。')}`);
    },
    // 1回だけ：合体してできたタイルは、同じ手でもう一度は合体しない
    once: () => {
        const before = [2, 2, 2, 2];
        const after = slideRow(before);
        const before2 = [4, 2, 2, 0];
        const after2 = slideRow(before2);
        return pic(`<div class="pic-stack">${row(before, '2が4つ')}${arrow('↓')}${row(after, '4が2つ')}</div><div class="pic-stack">${row(before2, '4・2・2')}${arrow('↓')}${row(after2, '4・4')}</div>${caption('1回の操作で、合体できるのは<strong>1タイルにつき1回</strong>です。できた 4 は、その手ではもう合体しません。')}`);
    },
    // 出現：動くたびに新しいタイル
    spawn: () => {
        const board = [2, 0, 0, 4, 0, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 2];
        return pic(`${staticBoardHtml(board, 4, { label: '新しいタイルが現れた盤', highlight: { 9: 'new' } })}${caption('動かすたびに、空きマスに<strong>2 か 4</strong> のタイルが1つ現れます。')}`);
    },
    // 動けない：ゲームオーバー
    stuck: () => {
        const board = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2];
        return pic(`${staticBoardHtml(board, 4, { label: '動かせない盤', highlight: { 0: 'ng', 5: 'ng', 10: 'ng', 15: 'ng' } })}${caption('盤が埋まって、<strong>合体できる組もなくなる</strong>と、ゲームオーバーです。')}`);
    },
    // 難しさ：盤の大きさと目標
    levels: () => {
        const mini = (n) => staticBoardHtml(new Array(n * n).fill(0).map((_, i) => (i === 0 ? 2 : i === n + 1 ? 4 : 0)), n, { label: `${n}×${n}の盤` });
        const one = (id) => `<div class="pic-stack">${mini(LEVELS[id].size)}<span class="pic-note">${LEVELS[id].label}：目標 ${LEVELS[id].target}</span></div>`;
        return pic(`${one('easy')}${one('normal')}${one('hard')}`);
    },
    // ヒント：おすすめの向き
    hint: () => {
        const board = [2, 4, 8, 16, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0];
        return pic(`${staticBoardHtml(board, 4, { label: 'ヒントの例' })}<div class="pic-stack"><span class="dpad-sample"><span class="dp up">↑</span><span class="dp left recommended">←</span><span class="dp right">→</span><span class="dp down">↓</span></span></div>${caption('ヒントは、おすすめの向きのボタンを光らせます。')}`);
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneHtml = (name) => SCENES[name]();

// [data-pic] の中に図を入れる
export function renderHelpPictures(root = document) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const scene = SCENES[el.dataset.pic];
        if (scene) el.innerHTML = scene();
    }
}
