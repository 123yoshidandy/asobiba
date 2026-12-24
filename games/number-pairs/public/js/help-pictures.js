/**
 * 遊び方の図：小さな盤で、消せる2つと消せない2つを示す
 *   場面：match（数の条件）・place（位置の条件）・wrap（行の終わりと次の行の始め）
 * ○・✕ は、ルール（game.js）の pairProblem で出す
 */

import { pairProblem, COLS } from './game.js';

const pad = (row) => [...row, ...Array(COLS - row.length).fill(0)];

export const SCENES = {
    match: [
        { cells: [7, 3], pick: [0, 1], caption: '7 と 3 は、足して10' },
        { cells: [5, 5], pick: [0, 1], caption: '同じ数どうし' },
        { cells: [2, 6], pick: [0, 1], caption: 'どちらでもない' }
    ],
    place: [
        { cells: [...pad([4, 8]), ...pad([1, 6])], pick: [0, 10], caption: 'ななめで隣り合う' },
        { cells: [...pad([9, 2]), ...pad([0, 5]), ...pad([4, 1])], pick: [1, 19], caption: '間に数字があると組にできない' },
        { cells: [3, 0, 0, 7], pick: [0, 3], caption: '間が消えていれば組にできる' }
    ],
    wrap: [
        { cells: [...[0, 0, 0, 0, 0, 0, 0, 0, 8], ...pad([2])], pick: [8, 9], caption: '行の終わりと、次の行の始めもつながる' }
    ]
};

export const SCENE_NAMES = Object.keys(SCENES);

export const okOf = (scene) => !pairProblem({ cells: scene.cells }, ...scene.pick);

function miniBoard(scene) {
    const rows = [];
    const width = Math.max(...scene.pick.map(i => (i % COLS) + 1), 4);
    const columns = Math.min(COLS, width);
    for (let at = 0; at < scene.cells.length; at += COLS) {
        for (let c = 0; c < columns; c++) {
            const i = at + c;
            const value = scene.cells[i];
            rows.push(`<span class="pic-num${value ? '' : ' gone'}${scene.pick.includes(i) ? ' picked' : ''}">${value || ''}</span>`);
        }
    }
    return `<span class="pic-grid" style="grid-template-columns: repeat(${columns}, 1fr)">${rows.join('')}</span>`;
}

export const sceneHtml = (name) => SCENES[name].map((scene) => {
    const ok = okOf(scene);
    return `<span class="pic-panel" role="img" aria-label="${scene.caption}：${ok ? '消せる' : '消せない'}">${miniBoard(scene)}</span>`
        + `<span class="pic-cap">${ok ? '○' : '✕'} ${scene.caption}</span>`;
}).join('');

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
