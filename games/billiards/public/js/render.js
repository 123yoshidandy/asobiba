/**
 * 盤（canvas）の描画
 * - 台は縦長（幅 TABLE_W × 長さ TABLE_H）。画面が横長のときは、台を横に倒して描く（レイアウトが大きくなる向きを選ぶ）
 * - 描くものは、盤の座標（cm）で書き、変換（拡大・回転・平行移動）は canvas の変換に任せる
 * - 狙いの補助線：手球から最初に当たるものまでの線、当たる位置（ゴースト）、当たったあとの的球と手球の向き。拡大鏡で、当たる所を大きく見せる
 */

import { TABLE_W as W, TABLE_H as H, R, POCKETS, HEAD_STRING_Y, FOOT_SPOT, traceAim, afterContact } from './physics.js';
import { drawBall, RAIL, CLOTH, CLOTH_DARK, WOOD, WOOD_LIGHT } from './art.js';

const LOUPE_ZOOM = 3.4;

export class TableRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.matrix = [1, 0, 0, 1, 0, 0];
        this.landscape = false;
        this.scale = 1;
        this.cssW = 0;
        this.cssH = 0;
        this.dpr = 1;
        this.resize();
    }

    // 描画面の大きさを、いまの表示の大きさに合わせる。変わったら true
    resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        if (w === this.cssW && h === this.cssH && dpr === this.dpr) return false;
        this.cssW = w;
        this.cssH = h;
        this.dpr = dpr;
        this.canvas.width = Math.max(1, Math.round(w * dpr));
        this.canvas.height = Math.max(1, Math.round(h * dpr));
        const full = { w: W + 2 * RAIL, h: H + 2 * RAIL };
        const portraitScale = Math.min(w / full.w, h / full.h);
        const landscapeScale = Math.min(w / full.h, h / full.w);
        this.landscape = landscapeScale > portraitScale * 1.02;
        const s = this.landscape ? landscapeScale : portraitScale;
        this.scale = s;
        if (this.landscape) {
            const ox = (w - full.h * s) / 2 + RAIL * s;
            const oy = (h - full.w * s) / 2 + RAIL * s;
            // 画面の x = ox + (H - y) s、画面の y = oy + x s（手前＝下側が左、奥が右）
            this.matrix = [0, s, -s, 0, ox + H * s, oy];
        } else {
            const ox = (w - full.w * s) / 2 + RAIL * s;
            const oy = (h - full.h * s) / 2 + RAIL * s;
            this.matrix = [s, 0, 0, s, ox, oy];
        }
        return true;
    }

    // 盤の座標 → 画面（css px）
    toScreen(x, y) {
        const [a, b, c, d, e, f] = this.matrix;
        return { x: a * x + c * y + e, y: b * x + d * y + f };
    }

    // 画面（css px）→ 盤の座標
    fromScreen(px, py) {
        const [a, b, c, d, e, f] = this.matrix;
        const det = a * d - b * c;
        return { x: (d * (px - e) - c * (py - f)) / det, y: (-b * (px - e) + a * (py - f)) / det };
    }

    // 数字を起こす角度（盤が横向きのとき、文字を元の向きに戻す）
    get upright() {
        return this.landscape ? -Math.PI / 2 : 0;
    }

    /**
     * scene: {
     *   balls: [{ id, x, y, scale?, alpha? }],
     *   aim: { dx, dy, power, spin, stick: bool, assist: bool } | null,
     *   placing: 'kitchen' | 'free' | null（手球を置く場面）, cueOk: 置こうとしている場所が正しいか,
     *   targets: 最初に当てるボールの番号の一覧（assist のとき印を付ける）,
     *   hint: { ball, pocket } | null, time: 秒（光る動きの時間）, shake: { x, y }（css px）
     * }
     */
    draw(scene) {
        const { ctx, dpr } = this;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, this.cssW, this.cssH);
        const shake = scene.shake ?? { x: 0, y: 0 };
        this.applyWorld(ctx, shake);
        this.paintWorld(ctx, scene, { loupe: false });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (scene.aim?.assist && scene.aim.target) this.paintLoupe(ctx, scene);
    }

    applyWorld(ctx, shake = { x: 0, y: 0 }) {
        const [a, b, c, d, e, f] = this.matrix;
        const dpr = this.dpr;
        ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, (e + shake.x) * dpr, (f + shake.y) * dpr);
    }

    // 台・ボール・補助線を、盤の座標で描く（拡大鏡でも同じものを描く）
    paintWorld(ctx, scene, { loupe }) {
        this.paintTable(ctx, scene);
        if (scene.placing === 'kitchen' && !loupe) this.paintKitchen(ctx);
        if (scene.hint?.pocket !== undefined && scene.hint?.pocket !== null) this.paintHintPocket(ctx, scene);
        const upright = this.upright;
        const ringed = scene.aim?.assist ? scene.targets ?? [] : [];
        for (const b of scene.balls) {
            if (ringed.includes(b.id)) this.paintRing(ctx, b.x, b.y, R * 1.55, 'rgba(255, 244, 160, .75)', [2.2, 2.2]);
            if (scene.hint?.ball === b.id) this.paintHintRing(ctx, b, scene.time ?? 0);
            drawBall(ctx, b.id, b.x, b.y, R * (b.scale ?? 1), { angle: upright, alpha: b.alpha ?? 1, snooker: scene.snooker });
        }
        if (scene.placing) {
            const cue = scene.balls.find(b => b.id === 0);
            if (cue) this.paintRing(ctx, cue.x, cue.y, R * 1.6, scene.cueOk === false ? 'rgba(255, 110, 90, .95)' : 'rgba(255, 255, 255, .85)', [1.6, 1.6], 0.9);
        }
        if (scene.aim) this.paintAim(ctx, scene, { loupe });
    }

    paintTable(ctx) {
        // 枠
        const r = 8;
        ctx.fillStyle = WOOD;
        roundRect(ctx, -RAIL, -RAIL, W + 2 * RAIL, H + 2 * RAIL, r);
        ctx.fill();
        ctx.strokeStyle = WOOD_LIGHT;
        ctx.lineWidth = 0.9;
        roundRect(ctx, -RAIL + 0.5, -RAIL + 0.5, W + 2 * RAIL - 1, H + 2 * RAIL - 1, r);
        ctx.stroke();
        // 目印（ダイヤ）
        ctx.fillStyle = 'rgba(240, 220, 170, .75)';
        for (let i = 1; i < 4; i++) {
            for (const y of [-RAIL / 2, H + RAIL / 2]) dot(ctx, W * i / 4, y, 0.85);
        }
        for (let i = 1; i < 8; i++) {
            if (i === 4) continue;
            for (const x of [-RAIL / 2, W + RAIL / 2]) dot(ctx, x, H * i / 8, 0.85);
        }
        // ラシャ
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, '#1e8660');
        g.addColorStop(0.5, CLOTH);
        g.addColorStop(1, '#176d4c');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = CLOTH_DARK;
        ctx.lineWidth = 3;
        ctx.strokeRect(0, 0, W, H);
        // ヘッドストリングとフットスポット
        ctx.strokeStyle = 'rgba(255, 255, 255, .22)';
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(0, HEAD_STRING_Y);
        ctx.lineTo(W, HEAD_STRING_Y);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, .3)';
        dot(ctx, FOOT_SPOT.x, FOOT_SPOT.y, 0.9);
        dot(ctx, W / 2, HEAD_STRING_Y, 0.9);
        // ポケット
        for (const P of POCKETS) {
            ctx.fillStyle = '#0a0a0a';
            ctx.beginPath();
            ctx.arc(P.x, P.y, P.r * 0.9, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(0, 0, 0, .45)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
        }
    }

    // ブレイクで、手球を置ける所（ヘッドストリングより手前）
    paintKitchen(ctx) {
        ctx.fillStyle = 'rgba(255, 255, 255, .08)';
        ctx.fillRect(0, HEAD_STRING_Y, W, H - HEAD_STRING_Y);
    }

    paintRing(ctx, x, y, r, color, dash, width = 0.7) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    paintHintRing(ctx, b, time) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 6);
        ctx.save();
        ctx.strokeStyle = `rgba(255, 214, 79, ${0.65 + 0.35 * pulse})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(b.x, b.y, R * (1.5 + 0.2 * pulse), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    paintHintPocket(ctx, scene) {
        const P = POCKETS[scene.hint.pocket];
        const pulse = 0.5 + 0.5 * Math.sin((scene.time ?? 0) * 6);
        ctx.save();
        ctx.strokeStyle = `rgba(255, 214, 79, ${0.6 + 0.4 * pulse})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(P.x, P.y, P.r * 1.15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    // 手球から打つ向きの補助線・キュー
    paintAim(ctx, scene, { loupe }) {
        const aim = scene.aim;
        const cue = scene.balls.find(b => b.id === 0);
        if (!cue) return;
        const targets = scene.balls.filter(b => b.id !== 0);
        const trace = traceAim(targets, cue.x, cue.y, aim.dx, aim.dy);
        aim.target = trace;
        if (aim.assist) {
            ctx.save();
            ctx.lineCap = 'round';
            // 手球から、当たる所（ゴースト）まで
            ctx.strokeStyle = 'rgba(255, 255, 255, .85)';
            ctx.lineWidth = loupe ? 0.45 : 0.7;
            ctx.setLineDash([3, 2.4]);
            ctx.beginPath();
            ctx.moveTo(cue.x, cue.y);
            ctx.lineTo(trace.x, trace.y);
            ctx.stroke();
            ctx.setLineDash([]);
            // ゴースト（当たる位置の手球）
            ctx.strokeStyle = 'rgba(255, 255, 255, .95)';
            ctx.lineWidth = 0.55;
            ctx.beginPath();
            ctx.arc(trace.x, trace.y, R, 0, Math.PI * 2);
            ctx.stroke();
            if (trace.kind === 'ball') {
                const t = targets.find(b => b.id === trace.ball);
                const after = afterContact(aim.dx, aim.dy, trace.nx, trace.ny);
                // 的球の向き（中心を結ぶ線の延長）：黄
                const len = wallDistance(t.x, t.y, trace.nx, trace.ny);
                ctx.strokeStyle = 'rgba(255, 226, 110, .95)';
                ctx.lineWidth = loupe ? 0.5 : 0.8;
                ctx.setLineDash([4, 2.4]);
                ctx.beginPath();
                ctx.moveTo(t.x, t.y);
                ctx.lineTo(t.x + trace.nx * len, t.y + trace.ny * len);
                ctx.stroke();
                ctx.setLineDash([]);
                const strong = 8 + 30 * Math.max(0, after.target.ratio);
                arrow(ctx, t.x, t.y, trace.nx, trace.ny, strong, 'rgba(255, 226, 110, 1)', 0.9);
                // 手球が当たったあとに進む向き：白
                if (after.cue) {
                    const cl = 6 + 22 * after.cue.ratio;
                    arrow(ctx, trace.x, trace.y, after.cue.dx, after.cue.dy, cl, 'rgba(255, 255, 255, 1)', 0.8);
                }
            } else {
                // クッションに当たる：跳ね返りを短く
                const rx = Math.abs(trace.x - R) < 0.01 || Math.abs(trace.x - (W - R)) < 0.01 ? -aim.dx : aim.dx;
                const ry = Math.abs(trace.y - R) < 0.01 || Math.abs(trace.y - (H - R)) < 0.01 ? -aim.dy : aim.dy;
                arrow(ctx, trace.x, trace.y, rx, ry, 22, 'rgba(255, 255, 255, .85)', 0.7);
            }
            ctx.restore();
        }
        if (aim.stick && !loupe) this.paintStick(ctx, cue, aim);
    }

    // キュー（打つ棒）：強さが大きいほど、手前へ引く
    paintStick(ctx, cue, aim) {
        const pull = 1.5 + (aim.power / 100) * 16;
        const tip = R + 0.8 + pull;
        const len = 118;
        const ex = -aim.dx;
        const ey = -aim.dy;
        const px = -ey;
        const py = ex;
        const t0 = { x: cue.x + ex * tip, y: cue.y + ey * tip };
        const t1 = { x: cue.x + ex * (tip + len), y: cue.y + ey * (tip + len) };
        const wTip = 0.55;
        const wButt = 1.35;
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, .22)';
        ctx.beginPath();
        ctx.moveTo(t0.x + px * wTip + 1, t0.y + py * wTip + 1.4);
        ctx.lineTo(t1.x + px * wButt + 1, t1.y + py * wButt + 1.4);
        ctx.lineTo(t1.x - px * wButt + 1, t1.y - py * wButt + 1.4);
        ctx.lineTo(t0.x - px * wTip + 1, t0.y - py * wTip + 1.4);
        ctx.fill();
        const g = ctx.createLinearGradient(t0.x, t0.y, t1.x, t1.y);
        g.addColorStop(0, '#e9d3a0');
        g.addColorStop(0.55, '#c8975a');
        g.addColorStop(0.6, '#2c2018');
        g.addColorStop(1, '#3a2a1c');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(t0.x + px * wTip, t0.y + py * wTip);
        ctx.lineTo(t1.x + px * wButt, t1.y + py * wButt);
        ctx.lineTo(t1.x - px * wButt, t1.y - py * wButt);
        ctx.lineTo(t0.x - px * wTip, t0.y - py * wTip);
        ctx.closePath();
        ctx.fill();
        // 先のチョーク色
        ctx.fillStyle = '#4f7fb8';
        ctx.beginPath();
        ctx.arc(t0.x, t0.y, wTip * 1.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // 拡大鏡：当たる所（ゴースト）のまわりを大きく見せる
    paintLoupe(ctx, scene) {
        const trace = scene.aim.target;
        const g = this.toScreen(trace.x, trace.y);
        const radius = Math.max(52, Math.min(this.cssW, this.cssH) * 0.19);
        const margin = 8;
        // 当たる所と重ならない側の上の角
        const cx = g.x < this.cssW / 2 ? this.cssW - radius - margin : radius + margin;
        const cy = radius + margin;
        const { dpr } = this;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = '#0d3a2a';
        ctx.fill();
        ctx.clip();
        // 拡大した世界：ゴーストの位置が拡大鏡の中心に来るように
        const [a, b, c, d, e, f] = this.matrix;
        const z = LOUPE_ZOOM;
        const ex = cx - (a * trace.x + c * trace.y + e) * z;
        const ey = cy - (b * trace.x + d * trace.y + f) * z;
        ctx.setTransform(a * z * dpr, b * z * dpr, c * z * dpr, d * z * dpr, (e * z + ex) * dpr, (f * z + ey) * dpr);
        this.paintWorld(ctx, { ...scene, hint: null, placing: null }, { loupe: true });
        ctx.restore();
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.strokeStyle = 'rgba(255, 255, 255, .9)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(0, 0, 0, .35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, radius + 1.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function dot(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
}

// 点から向き (ux, uy) へ、ボールの中心が動ける範囲の縁までの距離
function wallDistance(x, y, ux, uy) {
    let s = Infinity;
    if (ux > 1e-9) s = Math.min(s, (W - R - x) / ux);
    else if (ux < -1e-9) s = Math.min(s, (R - x) / ux);
    if (uy > 1e-9) s = Math.min(s, (H - R - y) / uy);
    else if (uy < -1e-9) s = Math.min(s, (R - y) / uy);
    return Math.max(0, Math.min(s, 400));
}

// 矢印（始点から向きへ、長さ len。先に矢じり）
function arrow(ctx, x, y, ux, uy, len, color, width) {
    const ex = x + ux * len;
    const ey = y + uy * len;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    const h = 2.8;
    ctx.beginPath();
    ctx.moveTo(ex + ux * h * 0.6, ey + uy * h * 0.6);
    ctx.lineTo(ex - ux * h + -uy * h * 0.55, ey - uy * h + ux * h * 0.55);
    ctx.lineTo(ex - ux * h - -uy * h * 0.55, ey - uy * h - ux * h * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}
