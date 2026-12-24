/**
 * 盤の絵（Canvas 2D）。DOM に触れない（ctx と、描くものの情報だけを受け取る）
 * 盤は正方形で、flip なら 180° 回して描く（オンラインで席1のとき）
 * 2人の円盤は色と模様で見分ける：席0は黒檀に白い輪、席1は白木に黒い点
 */
import { BOARD_R, RING15, RING10, DISC_R, HOLE_R, PEG_R, PEGS } from './physics.js';

export const TEAM_NAMES = ['黒', '白'];
const EDGE = 1.17;   // 盤の外（溝と縁）まで含めた半径の倍率

export function makeLayout(w, h, flip = false) {
    const s = Math.min(w, h) / (BOARD_R * 2 * EDGE);
    const f = flip ? -1 : 1;
    return {
        w, h, s, flip,
        project: (x, y) => [w / 2 + x * s * f, h / 2 + y * s * f],
        // 画面の点（canvas 内の px）を、盤の座標に直す
        world: (px, py) => ({ x: (px - w / 2) / s * f, y: (py - h / 2) / s * f })
    };
}

const circle = (ctx, [x, y], r) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
};

const line = (ctx, a, b) => {
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
};

export function drawDisc(ctx, [x, y], r, seat, { alpha = 1, mark = false } = {}) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(20, 8, 0, .35)';
    circle(ctx, [x + r * 0.12, y + r * 0.18], r);
    ctx.fill();
    ctx.fillStyle = seat === 0 ? '#2b2320' : '#f6ead0';
    circle(ctx, [x, y], r);
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.strokeStyle = seat === 0 ? '#0d0907' : '#8a6a3c';
    ctx.stroke();
    if (seat === 0) {
        ctx.strokeStyle = '#f1e3c6';
        ctx.lineWidth = Math.max(1, r * 0.14);
        circle(ctx, [x, y], r * 0.52);
        ctx.stroke();
    } else {
        ctx.fillStyle = '#2b2320';
        circle(ctx, [x, y], r * 0.32);
        ctx.fill();
    }
    if (mark) {
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = Math.max(2, r * 0.22);
        circle(ctx, [x, y], r * 1.3);
        ctx.stroke();
    }
    ctx.restore();
}

function drawBoard(ctx, L) {
    const { project, s } = L;
    const c = project(0, 0);
    ctx.fillStyle = '#3a2114';
    circle(ctx, c, BOARD_R * EDGE * s);
    ctx.fill();
    ctx.fillStyle = '#130b07';                       // 溝
    circle(ctx, c, BOARD_R * 1.1 * s);
    ctx.fill();
    const wood = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], BOARD_R * 1.04 * s);
    wood.addColorStop(0, '#f3d9a4');
    wood.addColorStop(1, '#d9ac69');
    ctx.fillStyle = wood;
    circle(ctx, c, BOARD_R * 1.04 * s);
    ctx.fill();
    ctx.strokeStyle = '#6b4320';
    ctx.lineWidth = Math.max(1, 8 * s);
    for (const r of [BOARD_R, RING10, RING15]) {
        circle(ctx, c, r * s);
        ctx.stroke();
    }
    // 4分の1の区切り（10点の輪から外の線まで）
    const k = Math.SQRT1_2;
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) line(ctx, project(sx * RING10 * k, sy * RING10 * k), project(sx * BOARD_R * k, sy * BOARD_R * k));
    ctx.fillStyle = '#4a2c14';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.max(9, 70 * s)}px sans-serif`;
    for (const [value, r] of [['15', 215], ['10', 462], ['5', 808]]) ctx.fillText(value, ...[c[0] - r * s, c[1]]);
    // 穴
    ctx.fillStyle = '#1b0f08';
    circle(ctx, c, HOLE_R * s);
    ctx.fill();
    ctx.stroke();
    // 杭
    for (const [px, py] of PEGS) {
        const p = project(px, py);
        ctx.fillStyle = '#3d3a37';
        circle(ctx, p, Math.max(2, PEG_R * s));
        ctx.fill();
        ctx.fillStyle = '#d8d3cc';
        circle(ctx, [p[0] - PEG_R * s * 0.25, p[1] - PEG_R * s * 0.25], Math.max(1, PEG_R * s * 0.4));
        ctx.fill();
    }
}

/**
 * scene: { discs: [{ seat, x, y }], shooter: { seat, x, y } | null, aim: { x, y（向き。長さ1）, power } | null,
 *          pull: { from: {x,y}, to: {x,y} } | null, arc: 弾ける弧を示す席 | null, marks: 印を付ける円盤の id の一覧 }
 */
export function drawScene(ctx, L, scene) {
    const { project, s } = L;
    ctx.clearRect(0, 0, L.w, L.h);
    drawBoard(ctx, L);
    if (scene.arc !== null && scene.arc !== undefined) {
        const f = scene.arc === 0 ? 1 : -1;
        const mid = f * (L.flip ? -1 : 1) > 0 ? Math.PI / 2 : -Math.PI / 2;
        ctx.strokeStyle = 'rgba(255, 210, 63, .9)';
        ctx.lineWidth = Math.max(3, 26 * s);
        ctx.beginPath();
        ctx.arc(...project(0, 0), BOARD_R * s, mid - Math.PI / 4, mid + Math.PI / 4);
        ctx.stroke();
    }
    const marks = new Set(scene.marks ?? []);
    for (const d of scene.discs) drawDisc(ctx, project(d.x, d.y), DISC_R * s, d.seat, { mark: marks.has(d.id) });
    const sh = scene.shooter;
    if (sh) drawDisc(ctx, project(sh.x, sh.y), DISC_R * s, sh.seat, { alpha: 0.95 });
    if (sh && scene.aim) {
        const len = 180 + scene.aim.power * 900;
        ctx.save();
        ctx.setLineDash([Math.max(3, 30 * s), Math.max(3, 26 * s)]);
        ctx.strokeStyle = '#a4161a';
        ctx.lineWidth = Math.max(2, 14 * s);
        line(ctx, project(sh.x + scene.aim.x * DISC_R * 1.3, sh.y + scene.aim.y * DISC_R * 1.3), project(sh.x + scene.aim.x * len, sh.y + scene.aim.y * len));
        ctx.restore();
    }
    if (scene.pull) {
        ctx.strokeStyle = 'rgba(40, 20, 8, .7)';
        ctx.lineWidth = Math.max(2, 16 * s);
        ctx.lineCap = 'round';
        line(ctx, project(scene.pull.from.x, scene.pull.from.y), project(scene.pull.to.x, scene.pull.to.y));
        ctx.fillStyle = 'rgba(40, 20, 8, .7)';
        circle(ctx, project(scene.pull.to.x, scene.pull.to.y), Math.max(4, 28 * s));
        ctx.fill();
    }
}
