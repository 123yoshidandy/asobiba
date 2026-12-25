/**
 * 遊び方の図：盤と同じ木（art.js の treeShape）と日の当たり方（board.js）で描く
 * index.html の [data-pic] の中に描く。場面：shade（影と光）/ grow（育てて切る）
 */
import { treeShape, centerOf, SEAT_MARKS } from './art.js';
import { CELLS, cellAt, shaded, incomeOf } from './board.js';
import { GROW_COST, COLLECT_COST, SIZE_NAMES } from './game.js';

// まん中の横1列に置く見本。sun = 0 は、影が右へ伸びる
export const EXAMPLE = { sun: 0, row: [[-3, 0, 2], [-2, 1, 1], [-1, 1, 3], [1, 0, 2]] };   // [q, 席, 大きさ]
export function exampleTrees() {
    const trees = Array(CELLS.length).fill(null);
    for (const [q, seat, size] of EXAMPLE.row) trees[cellAt(q, 0)] = { seat, size };
    return trees;
}

const hexPoints = ([x, y], r) => Array.from({ length: 6 }, (_, k) => {
    const a = Math.PI / 180 * (60 * k - 30);
    return `${(x + r * Math.cos(a)).toFixed(2)},${(y + r * Math.sin(a)).toFixed(2)}`;
}).join(' ');

function shadeSvg() {
    const trees = exampleTrees();
    const dark = shaded(trees, EXAMPLE.sun);
    const cells = [-3, -2, -1, 0, 1].map(q => {
        const i = cellAt(q, 0);
        const p = centerOf(i);
        return `<polygon points="${hexPoints(p, 9.6)}" fill="#bcd98a" stroke="#5b7a3a" stroke-width=".6"/>`
            + (trees[i] ? treeShape(trees[i].seat, trees[i].size, p, dark.has(i)) : '')
            + (dark.has(i) ? `<polygon points="${hexPoints(p, 9.4)}" fill="#1a2440" opacity=".25"/><text x="${p[0]}" y="17" font-size="5" text-anchor="middle" fill="#fff">影</text>` : '');
    }).join('');
    const sun = '<circle cx="-68" cy="0" r="6.5" fill="#ffd23f" stroke="#e08a00" stroke-width="1.2"/><text x="-68" y="17" font-size="5" text-anchor="middle" fill="#fff">日</text>';
    return `<svg viewBox="-76 -12 104 32" width="290" height="89" aria-hidden="true">${sun}${cells}</svg>`;
}

const tree = (size) => `<span class="fig-group"><svg viewBox="-10 -10 20 20" width="44" height="44" aria-hidden="true">${treeShape(0, size, [0, 0])}</svg><span class="fig-note">${SIZE_NAMES[size]}</span></span>`;
const step = (label) => `<span class="fig-step">${label}<br>→</span>`;

export const SCENES = {
    shade: () => {
        const light = incomeOf(exampleTrees(), EXAMPLE.sun, 2);
        return `<div class="fig"><div class="fig-panel" role="img" aria-label="日は左。高さ2の木の影が右の高さ1の木に、高さ3の木の影が右の高さ2の木に落ちる">${shadeSvg()}</div>
            <div class="fig-cap">影の中の木は光を生みません。自分より高い木は暗くなりません<br>この日の光：${SEAT_MARKS[0]} <b>${light[0]}</b>・${SEAT_MARKS[1]} <b>${light[1]}</b></div></div>`;
    },
    grow: () => `<div class="fig"><div class="fig-panel fig-nowrap" role="img" aria-label="種、小の木、中の木、大の木の順に育てる。かかる光は${GROW_COST.join('、')}">${tree(0)}${GROW_COST.map((cost, i) => step(`光${cost}`) + tree(i + 1)).join('')}</div>
        <div class="fig-cap">大の木は<b>光${COLLECT_COST}</b>で切って点にします</div></div>`
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
