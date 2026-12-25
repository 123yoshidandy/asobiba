/**
 * 盤の絵（SVG の文字列）。ゲーム画面・タイトルの絵・遊び方の図で同じものを使う
 * 色だけに頼らず、頭には席の番号を書く
 */

export const COLORS = ['#35d6e8', '#ffa23a', '#9be15d', '#ff7ac0'];
export const COLOR_NAMES = ['水色', 'だいだい', 'きみどり', 'もも色'];
const CELL = 10;
const ARROWS = ['M5 1.5 8.5 7h-7z', 'M8.5 5 3 8.5v-7z', 'M5 8.5 1.5 3h7z', 'M1.5 5 7 1.5v7z'];

// { n, walls, riders: [{ path, alive, dir }] }。marks：{ cells: [マス], hint: マス, next: { seat, cell, dir } }
export function boardSvg({ n, walls = [], riders }, { cells = [], hint = null, next = null, label = '盤' } = {}) {
    const x = (c) => (c % n) * CELL;
    const y = (c) => Math.floor(c / n) * CELL;
    const cx = (c) => x(c) + CELL / 2;
    const cy = (c) => y(c) + CELL / 2;
    const size = n * CELL;
    const lines = Array.from({ length: n - 1 }, (_, i) => `M${(i + 1) * CELL} 0V${size}M0 ${(i + 1) * CELL}H${size}`).join('');
    const blocks = walls.map(c => `<rect class="wall" x="${x(c) + 0.8}" y="${y(c) + 0.8}" width="${CELL - 1.6}" height="${CELL - 1.6}" rx="1.5"/>`).join('');
    const trails = riders.map((r, i) => {
        const points = r.path.map(c => `${cx(c)},${cy(c)}`).join(' ');
        const start = r.path[0];
        const head = r.path.at(-1);
        return `<g class="rider${r.alive ? '' : ' out'}" style="--c:${COLORS[i]}">
            <rect class="base" x="${x(start) + 1.5}" y="${y(start) + 1.5}" width="${CELL - 3}" height="${CELL - 3}" rx="1"/>
            <polyline class="trail" points="${points}"/>
            <circle class="head" cx="${cx(head)}" cy="${cy(head)}" r="4.6"/>
            <text class="num" x="${cx(head)}" y="${cy(head) + 0.3}">${i + 1}</text>
            ${r.alive ? '' : `<path class="crash" d="M${cx(head) - 4} ${cy(head) - 4}l8 8m0-8l-8 8"/>`}
        </g>`;
    }).join('');
    const targets = cells.map(c => `<rect class="target${c === hint ? ' recommended' : ''}" x="${x(c) + 1}" y="${y(c) + 1}" width="${CELL - 2}" height="${CELL - 2}" rx="2" data-cell="${c}"/>`).join('');
    const arrow = next ? `<path class="next-arrow" style="--c:${COLORS[next.seat]}" transform="translate(${x(next.cell)} ${y(next.cell)})" d="${ARROWS[next.dir]}"/>` : '';
    return `<svg class="grid" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}"><rect class="floor" width="${size}" height="${size}" rx="3"/><path class="lines" d="${lines}"/>${blocks}${trails}${targets}${arrow}</svg>`;
}

// 小さな見本：[x, y] の並びから
export function sampleSvg(n, riders, { walls = [], label = '見本' } = {}) {
    const cell = ([x, y]) => y * n + x;
    return boardSvg({ n, walls: walls.map(cell), riders: riders.map(r => ({ path: r.path.map(cell), alive: r.alive !== false, dir: 0 })) }, { label });
}
