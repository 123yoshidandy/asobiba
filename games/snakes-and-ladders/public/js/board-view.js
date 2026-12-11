/**
 * 盤の描画部品（画面と、遊び方の図の両方が使う）
 * 盤は1枚の SVG（マス・はしご・ヘビ・番号）。長さの単位は「マス1つ = 1」で、横は cols、縦は rows に「ふりだし」の帯（START_H）を足した大きさ
 * 駒・印は SVG の上に HTML で置き、位置は盤の箱の中の割合（%）で決める。盤の幅が変わっても位置は変わらない
 */

import { gridPos } from './boards.js';
import { tokenHtml } from './art.js';

export const START_H = 0.8;
export const heightUnits = (board) => board.rows + START_H;
export const ratioOf = (board) => board.cols / heightUnits(board);

// 「ふりだし」の帯で、駒を置く位置（席ごとに、横に並べる）
const startPoint = (board, seat = 0) => ({ x: 0.62 + (seat % 4) * 0.56, y: board.rows + START_H / 2 });

// マスの中心（盤の単位）。0 はふりだしの帯
export function cellPoint(board, cell) {
    const g = gridPos(board, cell);
    return g.start ? startPoint(board, 0) : { x: g.col + 0.5, y: g.row + 0.5 };
}

// 駒を置く位置（盤の箱の中の割合）。同じマスに何人いても重ならないよう、席ごとに置く場所を変える
const SEAT_OFFSET = [[-0.22, -0.18], [0.22, -0.18], [-0.22, 0.2], [0.22, 0.2]];
export function tokenPosition(board, seat, cell) {
    const g = gridPos(board, cell);
    const p = g.start ? startPoint(board, seat) : { x: g.col + 0.5 + SEAT_OFFSET[seat % 4][0], y: g.row + 0.5 + SEAT_OFFSET[seat % 4][1] };
    return { left: p.x / board.cols * 100, top: p.y / heightUnits(board) * 100 };
}

// 印（目の候補の番号など）を置く位置：マスの右上
export function markPosition(board, cell) {
    const p = cellPoint(board, cell);
    return { left: (p.x + 0.26) / board.cols * 100, top: (p.y - 0.27) / heightUnits(board) * 100 };
}

const f = (n) => Math.round(n * 1000) / 1000;
const pt = (p) => `${f(p.x)} ${f(p.y)}`;
// 文字は、1マス = 100 の大きさで書いて、縮めて置く（SVG の文字が小さすぎると、ブラウザが大きく直してしまうため）
const at = (x, y) => `translate(${f(x)} ${f(y)}) scale(.01)`;

// ---- はしご ----
export function ladderSvg(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const half = 0.15;
    const trim = 0.12;
    const at = (s, side) => ({ x: a.x + ux * s + nx * side * half, y: a.y + uy * s + ny * side * half });
    const rails = [-1, 1].map(side => `<path class="lad-rail" d="M${pt(at(trim, side))}L${pt(at(len - trim, side))}"/>`).join('');
    const count = Math.max(2, Math.round((len - trim * 2) / 0.4));
    let rungs = '';
    for (let k = 0; k <= count; k++) {
        const s = trim + (len - trim * 2) * (k / count);
        rungs += `<path class="lad-rung" d="M${pt(at(s, -1))}L${pt(at(s, 1))}"/>`;
    }
    return `<g class="ladder">${rails}${rungs}</g>`;
}

// ---- ヘビ ----
const SNAKE_COLORS = ['#58c46f', '#b277e6', '#f2994a', '#3fb6d6'];

export function snakeSvg(head, tail, index = 0) {
    const dx = tail.x - head.x;
    const dy = tail.y - head.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const waves = Math.max(2, Math.round(len / 1.5));
    const sign = index % 2 === 0 ? 1 : -1;
    const N = 30;
    const center = [];
    for (let i = 0; i <= N; i++) {
        const t = i / N;
        const amp = 0.3 * Math.sin(Math.PI * t) ** 0.6 * sign * Math.sin(Math.PI * 2 * waves * t);
        center.push({ x: head.x + dx * t + nx * amp, y: head.y + dy * t + ny * amp });
    }
    const widthAt = (t) => 0.035 + 0.15 * (1 - t) ** 0.8;
    const left = [];
    const right = [];
    center.forEach((p, i) => {
        const prev = center[Math.max(0, i - 1)];
        const next = center[Math.min(N, i + 1)];
        const tx = next.x - prev.x;
        const ty = next.y - prev.y;
        const tl = Math.hypot(tx, ty) || 1;
        const w = widthAt(i / N);
        left.push({ x: p.x - ty / tl * w, y: p.y + tx / tl * w });
        right.push({ x: p.x + ty / tl * w, y: p.y - tx / tl * w });
    });
    const body = `M${left.map(pt).join('L')}L${right.reverse().map(pt).join('L')}Z`;
    const color = SNAKE_COLORS[index % SNAKE_COLORS.length];
    const spots = center.filter((_, i) => i % 4 === 2 && i < N - 3)
        .map((p, k) => `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(0.055 * (1 - k * 0.04))}" class="snake-spot"/>`).join('');
    // 頭：体の向きと反対へ、少し突き出す
    const hd = { x: center[1].x - center[0].x, y: center[1].y - center[0].y };
    const hl = Math.hypot(hd.x, hd.y) || 1;
    const hx = -hd.x / hl;
    const hy = -hd.y / hl;
    const hc = { x: head.x + hx * 0.06, y: head.y + hy * 0.06 };
    const eye = (side) => `<circle cx="${f(hc.x + hx * 0.07 - hy * side * 0.095)}" cy="${f(hc.y + hy * 0.07 + hx * side * 0.095)}" r=".06" class="snake-eye"/><circle cx="${f(hc.x + hx * 0.09 - hy * side * 0.095)}" cy="${f(hc.y + hy * 0.09 + hx * side * 0.095)}" r=".027" class="snake-pupil"/>`;
    const tongue = `<path class="snake-tongue" d="M${pt({ x: hc.x + hx * 0.2, y: hc.y + hy * 0.2 })}L${pt({ x: hc.x + hx * 0.34, y: hc.y + hy * 0.34 })}M${pt({ x: hc.x + hx * 0.34, y: hc.y + hy * 0.34 })}L${pt({ x: hc.x + hx * 0.41 - hy * 0.05, y: hc.y + hy * 0.41 + hx * 0.05 })}M${pt({ x: hc.x + hx * 0.34, y: hc.y + hy * 0.34 })}L${pt({ x: hc.x + hx * 0.41 + hy * 0.05, y: hc.y + hy * 0.41 - hx * 0.05 })}"/>`;
    return `<g class="snake" style="--snake:${color}"><path class="snake-body" d="${body}"/>${spots}${tongue}<ellipse class="snake-head" cx="${f(hc.x)}" cy="${f(hc.y)}" rx=".21" ry=".18" transform="rotate(${f(Math.atan2(hy, hx) * 180 / Math.PI)} ${f(hc.x)} ${f(hc.y)})"/>${eye(1)}${eye(-1)}</g>`;
}

// 旗（ゴールの印）
const flag = (x, y) => `<path d="M${f(x - 0.12)} ${f(y + 0.22)}V${f(y - 0.22)}" class="flag-pole"/><path d="M${f(x - 0.12)} ${f(y - 0.22)}h.3l-.08.12.08.12h-.3z" class="flag-cloth"/>`;

// ---- 盤全体 ----
export function boardSvg(board) {
    const { cols, rows, goal } = board;
    const H = heightUnits(board);
    let cells = '';
    let numbers = '';
    for (let n = 1; n <= goal; n++) {
        const g = gridPos(board, n);
        const kind = n === goal ? 'goal' : (g.col + g.row) % 2 === 0 ? 'c0' : 'c1';
        cells += `<rect class="cell ${kind}" data-cell="${n}" x="${g.col + 0.025}" y="${g.row + 0.025}" width=".95" height=".95" rx=".12"/>`;
        numbers += `<text class="num${n === goal ? ' goal-num' : ''}" transform="${at(g.col + 0.1, g.row + 0.3)}">${n}</text>`;
    }
    const goalPos = gridPos(board, goal);
    const goalMark = `${flag(goalPos.col + 0.62, goalPos.row + 0.62)}<text class="goal-text" transform="${at(goalPos.col + 0.5, goalPos.row + 0.93)}" text-anchor="middle">ゴール</text>`;
    const start = `<rect class="start-pad" x=".03" y="${f(rows + 0.04)}" width="${cols - 0.06}" height="${f(START_H - 0.08)}" rx=".2"/><text class="start-text" transform="${at(startPoint(board, 3).x + 0.5, rows + START_H / 2 + 0.11)}">ふりだし</text>`;
    const ladders = Object.entries(board.ladders).map(([from, to]) => ladderSvg(cellPoint(board, Number(from)), cellPoint(board, to))).join('');
    const snakes = Object.entries(board.snakes).map(([from, to], i) => snakeSvg(cellPoint(board, Number(from)), cellPoint(board, to), i)).join('');
    return `<svg class="board-svg" viewBox="0 0 ${cols} ${f(H)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${cols}×${rows}の盤。はしご${Object.keys(board.ladders).length}、ヘビ${Object.keys(board.snakes).length}">${start}${cells}${ladders}${snakes}${numbers}${goalMark}</svg>`;
}

// 盤の箱：SVG と、駒（seats：[{ seat, pos, you }]）と、印（marks：[{ cell, text, kind }]）
export function boardHtml(board, { seats = [], marks = [] } = {}) {
    const tokens = seats.map(({ seat, pos, you }) => {
        const p = tokenPosition(board, seat, pos);
        return tokenHtml(seat, { you }).replace('class="token', `style="left:${f(p.left)}%;top:${f(p.top)}%" class="token`);
    }).join('');
    return `${boardSvg(board)}${tokens}${marksHtml(board, marks)}`;
}

// 印（marks：[{ cell, text, kind }]）
export function marksHtml(board, marks) {
    return marks.map(({ cell, text, kind }) => {
        const p = markPosition(board, cell);
        return `<span class="mark k-${kind}" data-mark="${text}" style="left:${f(p.left)}%;top:${f(p.top)}%">${text}</span>`;
    }).join('');
}

// 盤の箱の大きさの決め方（CSS の変数）
export const boardStyle = (board) => `--cols:${board.cols};--ratio:${f(ratioOf(board))}`;

// 目 1〜6 の行き先（previewMove の結果 o）を、ボタンの下の短い字と、印の種類にする
export function faceLabel(o) {
    if (o.kind === 'goal') return 'ゴール';
    if (o.kind === 'blocked') return '動けない';
    if (o.jump) return `${o.jump.kind === 'ladder' ? '↑' : '↓'}${o.to}`;
    return `→${o.to}`;
}

export function faceKind(o) {
    if (o.kind === 'goal') return 'goal';
    if (o.kind === 'blocked') return 'none';
    if (o.jump) return o.jump.kind === 'ladder' ? 'ladder' : 'snake';
    return 'walk';
}
