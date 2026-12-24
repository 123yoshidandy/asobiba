/**
 * 盤の描画（canvas）。絵はすべて図形で描く
 */

import { W, H, idx, isFloor, visibleSet, GEAR } from './game.js';

export const COLORS = {
    bg: '#0c0b14', wall: '#4a4462', wallTop: '#625a80', floor: '#2a2740', floorLine: '#332f4d',
    gold: '#ffc861', text: '#f3f0ff', muted: '#a9a3c4', red: '#ff6b5e'
};

const poly = (ctx, points, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
};
const dot = (ctx, x, y, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};
const box = (ctx, x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };

export function text(ctx, value, x, y, { size = 12, color = COLORS.text, align = 'center' } = {}) {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

// 1マスの絵。座標は 0〜100 で描いて、cell の大きさに合わせる
const ART = {
    hero(c) {
        poly(c, [[30, 48], [70, 48], [80, 90], [20, 90]], '#3f8cff');
        dot(c, 50, 32, 19, '#ffd9b0');
        poly(c, [[28, 30], [50, 4], [72, 30]], '#ff9f43');
        dot(c, 43, 35, 3, '#2a1a10');
        dot(c, 57, 35, 3, '#2a1a10');
    },
    rat(c) {
        dot(c, 52, 62, 24, '#b7a08a');
        dot(c, 30, 50, 15, '#c9b39d');
        dot(c, 28, 34, 8, '#f0a3a3');
        dot(c, 26, 50, 3, '#201410');
        box(c, 70, 74, 24, 5, '#f0a3a3');
    },
    bat(c) {
        poly(c, [[50, 46], [6, 24], [18, 68], [32, 56], [42, 70]], '#8e6fd8');
        poly(c, [[50, 46], [94, 24], [82, 68], [68, 56], [58, 70]], '#8e6fd8');
        dot(c, 50, 52, 17, '#a98ef0');
        dot(c, 44, 49, 3.5, '#ff5d5d');
        dot(c, 56, 49, 3.5, '#ff5d5d');
    },
    beetle(c) {
        dot(c, 50, 56, 32, '#2f9e8f');
        dot(c, 50, 24, 14, '#1f6f66');
        box(c, 48, 30, 4, 58, '#134b45');
        for (const y of [38, 58, 78]) { box(c, 8, y, 14, 6, '#1f6f66'); box(c, 78, y, 14, 6, '#1f6f66'); }
    },
    lizard(c) {
        poly(c, [[14, 46], [46, 28], [62, 44], [86, 78], [96, 62], [92, 92], [66, 86], [36, 84], [34, 62]], '#e8603c');
        dot(c, 34, 44, 4, '#fff3b0');
        poly(c, [[14, 46], [2, 58], [6, 38]], '#ffd166');
    },
    shade(c) {
        poly(c, [[20, 90], [22, 44], [36, 20], [64, 20], [78, 44], [80, 90], [68, 76], [56, 90], [44, 76], [32, 90]], 'rgba(160, 190, 255, .75)');
        dot(c, 40, 44, 6, '#101030');
        dot(c, 60, 44, 6, '#101030');
    },
    warden(c) {
        box(c, 24, 34, 52, 52, '#8b8f9c');
        box(c, 32, 10, 36, 26, '#a5a9b8');
        box(c, 38, 20, 9, 6, '#ffcf3f');
        box(c, 55, 20, 9, 6, '#ffcf3f');
        box(c, 6, 36, 18, 40, '#6f7380');
        box(c, 76, 36, 18, 40, '#6f7380');
        poly(c, [[50, 46], [62, 60], [50, 76], [38, 60]], '#ff6b5e');
    },
    heal(c) { flask(c, '#ff5d73'); },
    power(c) {
        dot(c, 50, 60, 24, '#ffb03a');
        poly(c, [[50, 38], [56, 14], [74, 20]], '#63c46b');
    },
    knife(c) {
        poly(c, [[80, 12], [86, 34], [48, 68], [36, 56]], '#e6ecf5');
        poly(c, [[34, 54], [50, 72], [40, 80], [28, 68]], '#c28a3c');
        poly(c, [[30, 70], [38, 78], [22, 92], [14, 84]], '#8a5a2b');
    },
    fire(c) { scroll(c, '#ff6b3d'); },
    sleep(c) { scroll(c, '#7b7bff'); },
    warp(c) { scroll(c, '#3fd6b0'); },
    map(c) { scroll(c, '#d8b45a'); },
    leap(c) {
        poly(c, [[18, 82], [40, 30], [84, 12], [70, 48], [44, 68]], '#bfe9ff');
        poly(c, [[18, 82], [66, 28], [62, 26], [14, 78]], '#5a9ec4');
    },
    weapon(c) {
        poly(c, [[50, 8], [62, 24], [58, 62], [42, 62], [38, 24]], '#dfe6f2');
        box(c, 28, 62, 44, 9, '#ffc861');
        box(c, 44, 71, 12, 21, '#8a5a2b');
    },
    shield(c) {
        poly(c, [[20, 18], [80, 18], [76, 62], [50, 90], [24, 62]], '#b98a4e');
        poly(c, [[32, 28], [68, 28], [65, 58], [50, 74], [35, 58]], '#8fa6c9');
    },
    stairs(c) {
        box(c, 12, 12, 76, 76, '#08070d');
        ['#c9c2e6', '#9f97c2', '#776f9c', '#514a72'].forEach((color, i) => box(c, 16 + i * 14, 18 + i * 17, 68 - i * 14, 14, color));
    },
    chest(c) {
        box(c, 16, 38, 68, 46, '#a86a2c');
        poly(c, [[16, 38], [24, 20], [76, 20], [84, 38]], '#c98a3e');
        box(c, 16, 46, 68, 7, '#ffd166');
        box(c, 43, 46, 14, 18, '#ffd166');
    }
};

function flask(c, color) {
    box(c, 40, 12, 20, 12, '#c28a3c');
    box(c, 42, 24, 16, 18, '#dfe6f2');
    dot(c, 50, 62, 26, '#dfe6f2');
    dot(c, 50, 64, 20, color);
}

function scroll(c, color) {
    box(c, 26, 18, 48, 64, '#f4ead0');
    box(c, 20, 14, 60, 10, '#c9b98e');
    box(c, 20, 76, 60, 10, '#c9b98e');
    dot(c, 50, 50, 14, color);
}

export function drawArt(ctx, name, x, y, cell) {
    const art = ART[name] ?? (GEAR[name] ? ART[GEAR[name].slot] : null);
    if (!art) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(cell / 100, cell / 100);
    art(ctx);
    ctx.restore();
}

export function drawTile(ctx, floor, x, y, cell) {
    if (floor) {
        box(ctx, x, y, cell, cell, COLORS.floorLine);
        box(ctx, x + 1, y + 1, cell - 1, cell - 1, COLORS.floor);
    } else {
        box(ctx, x, y, cell, cell, COLORS.wall);
        box(ctx, x, y, cell, Math.max(2, cell * 0.22), COLORS.wallTop);
    }
}

// 主人公を中心にした盤。view = { width, height, cell }。戻り値は、押した位置をマスに直すための原点
export function drawBoard(ctx, state, { width, height, cell }, { flash = [], path = [], aim = null, final = false } = {}) {
    const p = state.player;
    const ox = Math.round(width / 2 - (p.x + 0.5) * cell);
    const oy = Math.round(height / 2 - (p.y + 0.5) * cell);
    const seen = visibleSet(state);
    box(ctx, 0, 0, width, height, COLORS.bg);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = idx(x, y);
            const px = ox + x * cell;
            const py = oy + y * cell;
            if (px + cell < 0 || py + cell < 0 || px > width || py > height || !state.explored[i]) continue;
            drawTile(ctx, state.map[i] === 1, px, py, cell);
            if (state.stairs.x === x && state.stairs.y === y) drawArt(ctx, final ? 'chest' : 'stairs', px, py, cell);
            const item = state.items.find(it => it.x === x && it.y === y);
            if (item) drawArt(ctx, item.kind, px + cell * 0.1, py + cell * 0.1, cell * 0.8);
            if (!seen.has(i)) box(ctx, px, py, cell, cell, 'rgba(8, 6, 16, .55)');
            if (aim?.(x, y)) box(ctx, px + 2, py + 2, cell - 4, cell - 4, 'rgba(120, 220, 255, .38)');
        }
    }
    for (const step of path) dot(ctx, ox + (step.x + 0.5) * cell, oy + (step.y + 0.5) * cell, cell * 0.1, 'rgba(255, 200, 97, .8)');
    for (const enemy of state.enemies) {
        if (!seen.has(idx(enemy.x, enemy.y))) continue;
        const px = ox + enemy.x * cell;
        const py = oy + enemy.y * cell;
        drawArt(ctx, enemy.kind, px, py, cell);
        if (enemy.sleep > 0) text(ctx, 'z', px + cell * 0.82, py + cell * 0.2, { size: cell * 0.38, color: '#bcd0ff' });
    }
    drawArt(ctx, 'hero', ox + p.x * cell, oy + p.y * cell, cell);
    for (const f of flash) {
        if (f.from) {
            ctx.strokeStyle = 'rgba(255, 140, 60, .85)';
            ctx.lineWidth = cell * 0.28;
            ctx.beginPath();
            ctx.moveTo(ox + (f.from.x + 0.5) * cell, oy + (f.from.y + 0.5) * cell);
            ctx.lineTo(ox + (f.x + 0.5) * cell, oy + (f.y + 0.5) * cell);
            ctx.stroke();
        } else {
            text(ctx, `-${f.damage}`, ox + (f.x + 0.5) * cell, oy + (f.y + 0.1) * cell, { size: Math.max(14, cell * 0.45), color: f.hurt ? COLORS.red : COLORS.gold });
        }
    }
    return { ox, oy, cell };
}

// 右上の小さな地図（知っている所だけ）
export function drawMinimap(ctx, state, width, size = 3) {
    const x0 = width - W * size - 6;
    const y0 = 6;
    box(ctx, x0 - 2, y0 - 2, W * size + 4, H * size + 4, 'rgba(0, 0, 0, .55)');
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (state.explored[idx(x, y)] && isFloor(state, x, y)) box(ctx, x0 + x * size, y0 + y * size, size, size, '#8d86a8');
        }
    }
    const mark = (at, color) => box(ctx, x0 + at.x * size - 1, y0 + at.y * size - 1, size + 2, size + 2, color);
    if (state.explored[idx(state.stairs.x, state.stairs.y)]) mark(state.stairs, COLORS.gold);
    mark(state.player, '#4fb0ff');
}
