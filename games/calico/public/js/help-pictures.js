/**
 * 遊び方の図：盤と同じ部品（パッチ・目標タイル・猫・ボタンの図柄、art.js）で、小さな場面を描く
 * ui.js の renderHelp の文字列に ${pic('turn')} のように入れる（docs/help-pictures.md）
 *   場面：board / turn / button / rainbow / cat / goal
 */

import { patchSvg, tileSvg, goalSvg, catSvg, buttonSvg, hexPoints, COLOR_INFO } from './art.js';
import { COLORS, PATTERNS, BOARDS, GOALS, CATS, BEGINNER_GOALS, BUTTON_POINTS, RAINBOW_POINTS, HAND_SIZE, MARKET_SIZE } from './data.js';
import { BORDER, GOAL_CELLS, OPEN_CELLS, CELL_COUNT, cellCenter } from './board.js';

const S = 10; // ui.js の S と同じ（マスの中心から角まで）
const P = (color, pattern) => ({ color, pattern });
const tileId = (color, pattern) => COLORS.indexOf(color) * 18 + PATTERNS.indexOf(pattern) * 3;
const tile = (color, pattern, px = 30) => tileSvg(tileId(color, pattern), px, 'aria-hidden="true"');

// ui.js の renderBoard の tok と同じ（猫・ボタンの図柄を、影つきでマスの上に置く）
const tok = (href, x, y, size) => `<circle cx="${x}" cy="${y + size * 0.06}" r="${size * 0.48}" class="token-shadow"/><use href="#${href}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`;

// 六角の小さなまとまり。items：{ q, r（軸座標）, patch | goal | empty, cls, token }
function hexes(items, px) {
    const w = Math.sqrt(3) * S;
    const pos = items.map(it => ({ ...it, x: w * (it.q + it.r / 2), y: S * 1.5 * it.r }));
    const minX = Math.min(...pos.map(p => p.x)) - w / 2 - 1;
    const maxX = Math.max(...pos.map(p => p.x)) + w / 2 + 1;
    const minY = Math.min(...pos.map(p => p.y)) - S - 1;
    const maxY = Math.max(...pos.map(p => p.y)) + S + 1;
    const body = pos.map(p => {
        if (p.goal) return goalSvg(p.goal, p.x, p.y, S);
        if (p.patch) return patchSvg(p.patch, p.x, p.y, S, { cls: p.cls ?? '' });
        return `<polygon points="${hexPoints(p.x, p.y, S * 0.9)}" class="cell"/>`;
    }).join('') + pos.filter(p => p.token).map(p => p.token(p.x, p.y)).join('');
    const vw = maxX - minX;
    const vh = maxY - minY;
    return `<svg class="pic-hex" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" width="${px}" height="${(px * vh / vw).toFixed(1)}" aria-hidden="true">${body}</svg>`;
}

const panel = (body, cls = '') => `<div class="pic-panel${cls ? ` ${cls}` : ''}">${body}</div>`;
const note = (text) => `<span class="pic-note">${text}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const sel = (body) => `<span class="pic-sel">${body}</span>`;
const dim = (body) => `<span class="pic-dim">${body}</span>`;
const btnTok = (color) => (x, y) => tok(`btn-${color}`, x - 0.38 * S, y + 0.36 * S, S * 0.7);
const catTok = (cat) => (x, y) => tok(`cat-${cat}`, x + 0.22 * S, y - 0.2 * S, S * 1.12);

const SCENES = {
    // 盤の見方：縁は印刷のパッチ、3マスは目標タイル、点線の22マスに置く
    board: () => {
        const parts = [];
        for (let cell = 0; cell < CELL_COUNT; cell++) {
            const { x, y } = cellCenter(cell, S);
            const spot = GOAL_CELLS.indexOf(cell);
            const b = BORDER.indexOf(cell);
            if (spot >= 0) parts.push(goalSvg(BEGINNER_GOALS[spot], x, y, S));
            else if (b >= 0) parts.push(patchSvg(BOARDS[0].edges[b], x, y, S, { cls: 'edge' }));
            else parts.push(`<polygon points="${hexPoints(x, y, S * 0.9)}" class="cell"/>`);
        }
        const pts = Array.from({ length: CELL_COUNT }, (_, c) => cellCenter(c, S));
        const minX = Math.min(...pts.map(p => p.x)) - S;
        const maxX = Math.max(...pts.map(p => p.x)) + S;
        const maxY = Math.max(...pts.map(p => p.y)) + S * 1.05;
        const vw = maxX - minX;
        const vh = maxY + S * 1.05;
        const svg = `<svg class="pic-hex" viewBox="${minX.toFixed(1)} ${(-S * 1.05).toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" width="136" height="${(136 * vh / vw).toFixed(1)}" aria-hidden="true">${parts.join('')}</svg>`;
        return `<div class="pic">${panel(svg)}${caption([
            '外の1周：盤に印刷のパッチ',
            `文字のマス：目標タイル（${GOAL_CELLS.length}枚）`,
            `点線の${OPEN_CELLS.length}マスにパッチを置く`
        ])}</div>`;
    },

    // 手番：手札から1枚を置き、市場から1枚を取る
    turn: () => {
        const placed = hexes([
            { q: 0, r: 0, patch: P('green', 'dots') },
            { q: 1, r: 0, patch: P('sky', 'ferns'), cls: 'last' },
            { q: 0, r: 1, patch: P('navy', 'vines') }
        ], 50);
        return `<div class="pic">${panel(`<div class="pic-row">${note('手札')}${sel(tile('sky', 'ferns'))}${tile('pink', 'flowers')}${arrow}${placed}</div>
            <div class="pic-row">${note('市場')}${dim(tile('yellow', 'stripes'))}${sel(tile('purple', 'quatrefoil'))}${dim(tile('navy', 'dots'))}${arrow}${note('手札へ')}</div>`, 'pic-col')}${caption([
            `① 手札の${HAND_SIZE}枚から1枚を置く`,
            `② 市場の${MARKET_SIZE}枚から1枚を取る`
        ])}</div>`;
    },

    // ボタン：同じ色が3枚つながると1つ
    button: () => {
        const svg = hexes([
            { q: 0, r: 0, patch: P('pink', 'dots') },
            { q: 1, r: 0, patch: P('pink', 'ferns'), token: btnTok('pink') },
            { q: 0, r: 1, patch: P('pink', 'vines') },
            { q: 2, r: 0, patch: P('green', 'dots') },
            { q: 1, r: 1, patch: P('yellow', 'flowers') }
        ], 96);
        return `<div class="pic">${panel(svg)}${caption([
            `${colorChip('pink')}ピンクが3枚つながった`,
            `→ ${buttonSvg('pink', 18)} ボタン1つ（<b>${BUTTON_POINTS}点</b>）`,
            '同じまとまりを広げても増えない'
        ])}</div>`;
    },

    // 虹のボタン：6色のボタンがそろう
    rainbow: () => `<div class="pic">${panel(`${COLORS.map(c => buttonSvg(c, 24)).join('')}${arrow}${buttonSvg('rainbow', 30)}`)}${caption([
        `6色そろうと虹のボタン（<b>+${RAINBOW_POINTS}点</b>）`
    ])}</div>`,

    // 猫：好きな模様のまとまりが、枚数か形になると来る
    cat: () => {
        const count = hexes([
            { q: 0, r: 0, patch: P('yellow', 'dots') },
            { q: 1, r: 0, patch: P('navy', 'dots'), token: catTok('millie') },
            { q: 0, r: 1, patch: P('green', 'dots') }
        ], 62);
        const line = hexes([
            { q: 0, r: 0, patch: P('pink', 'stripes') },
            { q: 1, r: 0, patch: P('sky', 'stripes'), token: catTok('rumi') },
            { q: 2, r: 0, patch: P('purple', 'stripes') }
        ], 84);
        const item = (svg, cat, text) => `<div class="pic-item">${panel(svg)}<span>${catSvg(cat, 18)}${CATS[cat].name}：${text} <b>${CATS[cat].points}点</b></span></div>`;
        return `<div class="pic pic-items">${item(count, 'millie', `同じ模様${CATS.millie.size}枚以上`)}${item(line, 'rumi', `まっすぐ${CATS.rumi.size}枚`)}</div>`;
    },

    // 目標タイル：まわりの6枚の色か模様の数が形に合う
    goal: () => {
        const g = GOALS.aaabbb;
        const ring = [[1, 0, 'yellow', 'stripes'], [1, -1, 'yellow', 'ferns'], [0, -1, 'yellow', 'dots'], [-1, 0, 'navy', 'flowers'], [-1, 1, 'navy', 'quatrefoil'], [0, 1, 'navy', 'vines']];
        const svg = hexes([{ q: 0, r: 0, goal: 'aaabbb' }, ...ring.map(([q, r, c, p]) => ({ q, r, patch: P(c, p) }))], 96);
        return `<div class="pic">${panel(svg)}${caption([
            `色が${colorChip('yellow')}3つと${colorChip('navy')}3つ`,
            `→ ${g.label}（${g.text}）に合う`,
            `色か模様の片方：<b class="pic-one">${g.one}点</b>／両方：<b class="pic-both">${g.both}点</b>`
        ])}</div>`;
    }
};

// 色の名前の前の小さな六角（色だけに頼らず、文字も添える）
function colorChip(color) {
    return `<svg class="pic-chip" viewBox="-10 -10 20 20" width="14" height="14" aria-hidden="true"><polygon points="${hexPoints(0, 0, 9.6)}" fill="${COLOR_INFO[color].hex}"/></svg>`;
}

export const pic = (name) => SCENES[name]();
