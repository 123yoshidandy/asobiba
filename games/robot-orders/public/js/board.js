/**
 * 盤とロボットと命令の札の絵（SVG の文字列）。1マスは 10
 * 場面（scene）は { w, h, pits, belts: [x, y, 向き], flags: [x, y, 番号], walls: [x, y, 向き] }
 */

import { SIZE } from './boards.js';

export const COLORS = ['#ff6b5e', '#4fc3ff', '#ffd257', '#7be07b'];

const xy = (cell) => [cell % SIZE, Math.floor(cell / SIZE)];

export function sceneOf(board) {
    return {
        w: SIZE,
        h: SIZE,
        pits: [...board.pits].map(xy),
        belts: Object.entries(board.belts).map(([cell, dir]) => [...xy(Number(cell)), dir]),
        flags: board.flags.map((cell, i) => [...xy(cell), i + 1]),
        walls: board.wallList,
        starts: board.starts.map(xy)
    };
}

function groundSvg({ w, h, pits = [], belts = [], flags = [], walls = [], starts = [] }) {
    let out = `<rect class="floor" width="${w * 10}" height="${h * 10}"/>`;
    out += `<path class="lines" d="${Array.from({ length: w - 1 }, (_, i) => `M${(i + 1) * 10} 0V${h * 10}`).join('')}${Array.from({ length: h - 1 }, (_, i) => `M0 ${(i + 1) * 10}H${w * 10}`).join('')}"/>`;
    out += starts.map(([x, y], i) => `<circle class="start" cx="${x * 10 + 5}" cy="${y * 10 + 5}" r="3.6" style="--c:${COLORS[i]}"/>`).join('');
    out += belts.map(([x, y, dir]) => `<g transform="translate(${x * 10 + 5} ${y * 10 + 5}) rotate(${dir * 90})"><rect class="belt" x="-4.4" y="-4.8" width="8.8" height="9.6"/><path class="belt-arrow" d="M-2.6 2.2L0 -.4L2.6 2.2M-2.6-1.4L0-4L2.6-1.4"/></g>`).join('');
    out += pits.map(([x, y]) => `<g transform="translate(${x * 10 + 5} ${y * 10 + 5})"><circle class="pit" r="4.2"/><circle class="pit-core" r="2.4"/></g>`).join('');
    out += flags.map(([x, y, n]) => `<g transform="translate(${x * 10} ${y * 10})"><path class="pole" d="M2.2 9V1.2"/><path class="flag" d="M2.2 1.2H9L7.4 3.7L9 6.2H2.2Z"/><text class="flag-num" x="4.9" y="3.9">${n}</text></g>`).join('');
    const SIDES = [[0, 0, 10, 0], [10, 0, 10, 10], [0, 10, 10, 10], [0, 0, 0, 10]];
    out += walls.map(([x, y, side]) => {
        const [x1, y1, x2, y2] = SIDES[side];
        return `<line class="wall" x1="${x * 10 + x1}" y1="${y * 10 + y1}" x2="${x * 10 + x2}" y2="${y * 10 + y2}"/>`;
    }).join('');
    return out;
}

// 向いている方に目のある、四角いロボット
const robotBody = (seat) => `<rect class="body" x="-3.9" y="-3.6" width="7.8" height="7.6" rx="2"/><path class="nose" d="M0-5L2-3.2H-2Z"/><circle class="eye" cx="-1.7" cy="-1.7" r=".9"/><circle class="eye" cx="1.7" cy="-1.7" r=".9"/><text class="num" y="1.7">${seat + 1}</text>`;

export const robotTransform = (x, y, turn) => `translate(${x * 10 + 5}px, ${y * 10 + 5}px) rotate(${turn}deg)`;

// robots: [[x, y, 向き]]（席の順）
export function sceneSvg(scene, robots = [], { label = '盤' } = {}) {
    const bodies = robots.map(([x, y, dir], seat) => `<g class="robot" data-seat="${seat}" style="--c:${COLORS[seat]};transform:${robotTransform(x, y, dir * 90)}">${robotBody(seat)}</g>`).join('');
    return `<svg class="grid" viewBox="-1 -1 ${scene.w * 10 + 2} ${scene.h * 10 + 2}" role="img" aria-label="${label}">${groundSvg(scene)}<g class="ghost"></g>${bodies}</svg>`;
}

const ARROW = {
    f1: '<path d="M12 20V6M6 12l6-6 6 6"/>',
    f2: '<path d="M12 21V4M6 10l6-6 6 6M6 16l6-6 6 6"/>',
    f3: '<path d="M12 22V3M6 8l6-6 6 6M6 14l6-6 6 6M6 20l6-6 6 6"/>',
    b1: '<path d="M12 4v14M6 12l6 6 6-6"/>',
    l: '<path d="M18 21v-7a5 5 0 0 0-5-5H5M10 4L5 9l5 5"/>',
    r: '<path d="M6 21v-7a5 5 0 0 1 5-5h8M14 4l5 5-5 5"/>',
    u: '<path d="M7 21V10a5 5 0 0 1 10 0v8M12 14l5 5 5-5"/>'
};

export const cardSvg = (card) => `<svg class="card-art" viewBox="0 0 24 24" aria-hidden="true">${ARROW[card] ?? ''}</svg>`;
