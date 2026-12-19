/**
 * カーリングの絵（Canvas 2D）。DOM に触れない（ctx と、描くものの情報だけを受け取る）
 * - 画面が縦長ならシートを縦に（手前が下、奥のハウスが上）、横長なら横に（手前が左、ハウスが右）描く
 * - 2チームは色と模様で見分ける：チーム0は赤い取っ手に白い点、チーム1は黄色い取っ手に黒い横棒
 */
import {
    SHEET_W, START_X, START_Y, STONE_R, HOG_Y, TEE_X, TEE_Y, BACK_Y, HOUSE_R, RINGS, AIM_SLOPE
} from './physics.js';

export const TEAM_COLORS = ['#d94b4b', '#f0c431'];
export const TEAM_NAMES = ['赤', '黄'];

const PAD_X = 0.45;                 // シートの左右の余白（m）
const Y_MIN = -0.9;                 // 手前の端（投げる位置の後ろ）
const Y_MAX = BACK_Y + 0.7;         // 奥の端

// 画面の大きさ w×h（CSS ピクセル）に合わせた配置
export function makeLayout(w, h) {
    const portrait = h >= w;
    const lenY = Y_MAX - Y_MIN;
    const lenX = SHEET_W + PAD_X * 2;
    const s = portrait ? Math.min(w / lenX, h / lenY) : Math.min(w / lenY, h / lenX);
    const cx = w / 2;
    const cy = h / 2;
    const ym = (Y_MIN + Y_MAX) / 2;
    const xm = SHEET_W / 2;
    const project = portrait
        ? (x, y) => [cx + (x - xm) * s, cy - (y - ym) * s]
        : (x, y) => [cx + (y - ym) * s, cy + (x - xm) * s];
    // 画面上のずれ（dx, dy ピクセル）を、シートの（横, 奥行き）メートルに直す
    const unit = portrait ? (dx, dy) => [dx / s, -dy / s] : (dx, dy) => [dy / s, dx / s];
    return { w, h, portrait, s, project, unit };
}

// ---- 部品 ----

function path(ctx, points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}

function circle(ctx, [x, y], r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
}

// 石：灰色の本体に、チームの色と模様の取っ手。angle は取っ手の向き（ラジアン）
export function drawStone(ctx, [x, y], r, seat, { angle = 0, alpha = 1, dashed = false } = {}) {
    ctx.save();
    ctx.globalAlpha = alpha;
    if (dashed) {
        // 止まる見込みの印：下地を薄く塗り、白の縁に濃い点線を重ねる（赤い円の上でも見える）
        ctx.fillStyle = TEAM_COLORS[seat];
        ctx.globalAlpha = alpha * 0.4;
        circle(ctx, [x, y], r * 1.05);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = Math.max(3, r * 0.4);
        circle(ctx, [x, y], r * 1.05);
        ctx.stroke();
        ctx.setLineDash([r * 0.5, r * 0.4]);
        ctx.strokeStyle = '#0b2f4a';
        ctx.lineWidth = Math.max(2, r * 0.22);
        ctx.stroke();
        ctx.restore();
        return;
    }
    // 影
    ctx.fillStyle = 'rgba(10, 30, 50, 0.28)';
    circle(ctx, [x + r * 0.12, y + r * 0.16], r);
    ctx.fill();
    // 本体
    const body = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    body.addColorStop(0, '#d4dae0');
    body.addColorStop(1, '#8e98a3');
    ctx.fillStyle = body;
    circle(ctx, [x, y], r);
    ctx.fill();
    ctx.strokeStyle = '#4c5762';
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.stroke();
    // 取っ手
    ctx.fillStyle = TEAM_COLORS[seat];
    circle(ctx, [x, y], r * 0.62);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40, 20, 10, 0.55)';
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.stroke();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (seat === 0) {
        ctx.fillStyle = '#fff';
        circle(ctx, [0, 0], r * 0.2);
        ctx.fill();
    } else {
        ctx.fillStyle = '#2b2a22';
        ctx.fillRect(-r * 0.5, -r * 0.11, r, r * 0.22);
    }
    ctx.restore();
}

// ---- シート ----

function drawSheet(ctx, L) {
    const { project: p, s } = L;
    // まわり
    ctx.fillStyle = '#10283b';
    ctx.fillRect(0, 0, L.w, L.h);
    // 氷
    const [x0, y0] = p(0, Y_MIN);
    const [x1, y1] = p(SHEET_W, Y_MAX);
    const [g0x, g0y] = p(TEE_X, Y_MIN);
    const [g1x, g1y] = p(TEE_X, Y_MAX);
    const ice = ctx.createLinearGradient(g0x, g0y, g1x, g1y);
    ice.addColorStop(0, '#dff1fb');
    ice.addColorStop(1, '#f4fbff');
    ctx.fillStyle = ice;
    ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    // ペブル（氷の粒）の細かい点。決まった並びで描く（乱数は使わない）
    ctx.fillStyle = 'rgba(120, 170, 205, 0.18)';
    for (let i = 0; i < 90; i++) {
        const x = ((i * 37) % 97) / 97 * SHEET_W;
        const y = Y_MIN + ((i * 53) % 89) / 89 * (Y_MAX - Y_MIN);
        circle(ctx, p(x, y), Math.max(1, s * 0.03));
        ctx.fill();
    }
    // 外枠
    ctx.strokeStyle = '#6d8da6';
    ctx.lineWidth = Math.max(2, s * 0.08);
    ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));

    // ハウス（外から：12フット 青・8フット 白・4フット 赤・ボタン 白）
    const colors = ['#3f7cc4', '#f7fbff', '#d95050', '#f7fbff'];
    [RINGS[3], RINGS[2], RINGS[1], RINGS[0]].forEach((r, i) => {
        circle(ctx, p(TEE_X, TEE_Y), r * s);
        ctx.fillStyle = colors[i];
        ctx.fill();
        ctx.strokeStyle = 'rgba(30, 60, 90, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
    });

    // ライン
    const line = (a, b, color, width) => {
        path(ctx, [p(...a), p(...b)]);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
    };
    line([TEE_X, Y_MIN], [TEE_X, Y_MAX], 'rgba(30, 60, 90, 0.5)', 1.5);            // センターライン
    line([0, TEE_Y], [SHEET_W, TEE_Y], 'rgba(30, 60, 90, 0.5)', 1.5);              // ティーライン
    line([0, BACK_Y], [SHEET_W, BACK_Y], '#2d4f6b', Math.max(2, s * 0.06));         // バックライン
    line([0, HOG_Y], [SHEET_W, HOG_Y], '#c8423f', Math.max(3, s * 0.12));           // ホッグライン
    line([0, START_Y], [SHEET_W, START_Y], 'rgba(30, 60, 90, 0.35)', 1.5);          // 投げる位置の線

    // ラベル
    ctx.fillStyle = '#7a1f1d';
    ctx.font = `700 ${Math.max(9, Math.round(s * 0.26))}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const [lx, ly] = p(0.05, HOG_Y);
    ctx.fillText('ホッグライン', lx + (L.portrait ? 2 : 4), ly - (L.portrait ? 4 : 2));
}

// 向きの目安の線（投げ出す位置から、ティーラインまで）と、カールの向きの矢印
function drawAim(ctx, L, aim, power, curl, seat) {
    const { project: p, s } = L;
    const slope = aim * AIM_SLOPE;
    const end = [START_X + slope * TEE_Y, TEE_Y];
    ctx.save();
    ctx.setLineDash([s * 0.3, s * 0.22]);
    // 強さは線の太さで表す（強いほど太い）
    const thick = 0.03 + 0.2 * power;
    ctx.strokeStyle = 'rgba(30, 50, 80, 0.75)';
    ctx.lineWidth = Math.max(1.5, s * thick);
    path(ctx, [p(START_X, START_Y), p(...end)]);
    ctx.stroke();
    ctx.setLineDash([]);
    // 先の矢じり
    const a = p(...end);
    const b = p(START_X + slope * (TEE_Y - 0.9), TEE_Y - 0.9);
    const dx = a[0] - b[0];
    const dy = a[1] - b[1];
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const k = Math.max(7, s * (0.22 + 0.5 * power));
    path(ctx, [a, [a[0] - ux * k + uy * k * 0.6, a[1] - uy * k - ux * k * 0.6], [a[0] - ux * k - uy * k * 0.6, a[1] - uy * k + ux * k * 0.6]]);
    ctx.fillStyle = 'rgba(30, 50, 80, 0.75)';
    ctx.fill();
    ctx.restore();
    // カール：石の横に、曲がる向きの弧の矢印（時計回りは右へ、反時計回りは左へ）
    const side = curl === 'in' ? 1 : -1;
    const from = p(START_X + side * 0.45, START_Y + 0.9);
    const bend = p(START_X + side * 1.25, START_Y + 1.2);
    const to = p(START_X + side * 1.2, START_Y + 2.3);
    const hx = to[0] - bend[0];
    const hy = to[1] - bend[1];
    const hl = Math.sqrt(hx * hx + hy * hy) || 1;
    const head = Math.max(8, s * 0.34);
    const arrow = () => {
        ctx.beginPath();
        ctx.moveTo(from[0], from[1]);
        ctx.quadraticCurveTo(bend[0], bend[1], to[0], to[1]);
        ctx.stroke();
        const ux = hx / hl;
        const uy = hy / hl;
        path(ctx, [to, [to[0] - ux * head + uy * head * 0.6, to[1] - uy * head - ux * head * 0.6], [to[0] - ux * head - uy * head * 0.6, to[1] - uy * head + ux * head * 0.6]]);
        ctx.fill();
    };
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = Math.max(5, s * 0.2);
    arrow();
    ctx.strokeStyle = TEAM_COLORS[seat];
    ctx.fillStyle = TEAM_COLORS[seat];
    ctx.lineWidth = Math.max(3, s * 0.1);
    arrow();
    ctx.restore();
}

// 石を1つ描く（動いているものは取っ手が回る）
function drawStones(ctx, L, stones, highlight) {
    const r = Math.max(5, STONE_R * L.s);
    const marked = new Set(highlight ?? []);
    for (const st of stones) {
        const pt = L.project(st.x, st.y);
        if (marked.has(st.id)) {
            ctx.save();
            ctx.strokeStyle = '#f2a900';
            ctx.lineWidth = Math.max(2, r * 0.25);
            circle(ctx, pt, r * 1.35);
            ctx.stroke();
            ctx.restore();
        }
        drawStone(ctx, pt, r, st.seat, { angle: st.angle ?? 0 });
    }
}

// スイープ：石の進む先に、ブラシの跡を描く
function drawSweep(ctx, L, stone, frame) {
    const r = STONE_R * L.s;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = Math.max(2, r * 0.3);
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
        const jitter = ((frame + i * 3) % 6 - 3) * 0.05;
        const a = L.project(stone.x - 0.35 + i * 0.35 + jitter, stone.y + 0.55 + i * 0.05);
        const b = L.project(stone.x - 0.2 + i * 0.35 + jitter, stone.y + 0.8 + i * 0.05);
        path(ctx, [a, b]);
        ctx.stroke();
    }
    ctx.restore();
}

// scene:
//   stones: 描く石 [{ id, seat, x, y, angle? }]、aim: { aim, curl, seat }（なければ描かない）、hintTarget: { x, y, seat }
//   thrown: 動いている石の軌跡 [[x, y], ...]、sweeping: 掃いているか、frame: 描画の番号、shake: [dx, dy]（ピクセル）
//   highlight: 輪を付ける石の id、ghost: 投げる前の石を描く席（なければ描かない）
export function drawScene(ctx, L, scene) {
    ctx.save();
    ctx.clearRect(0, 0, L.w, L.h);
    if (scene.shake) ctx.translate(scene.shake[0], scene.shake[1]);
    drawSheet(ctx, L);
    if (scene.trail?.length > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(40, 90, 140, 0.4)';
        ctx.lineWidth = Math.max(2, L.s * 0.1);
        ctx.lineCap = 'round';
        path(ctx, scene.trail.map(([x, y]) => L.project(x, y)));
        ctx.stroke();
        ctx.restore();
    }
    if (scene.hintTarget) {
        drawStone(ctx, L.project(scene.hintTarget.x, scene.hintTarget.y), Math.max(5, STONE_R * L.s), scene.hintTarget.seat, { dashed: true });
    }
    if (scene.aim) drawAim(ctx, L, scene.aim.aim, scene.aim.power ?? 0.5, scene.aim.curl, scene.aim.seat);
    drawStones(ctx, L, scene.stones, scene.highlight);
    if (scene.ghost !== undefined && scene.ghost !== null) {
        drawStone(ctx, L.project(START_X, START_Y), Math.max(5, STONE_R * L.s), scene.ghost);
    }
    if (scene.sweeping && scene.sweepStone) drawSweep(ctx, L, scene.sweepStone, scene.frame ?? 0);
    ctx.restore();
}

// 石の取っ手の向き：動いた長さに応じて回る（カールの向きに回る）
export const spinAngle = (step, curl) => step * 0.018 * (curl === 'out' ? -1 : 1);

// ハウスの円の大きさ（遊び方の図などで使う）
export { HOUSE_R };
