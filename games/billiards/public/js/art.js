/**
 * ビリヤードの絵の部品
 * - ボールの色と模様（番号の文字と、9〜15番の縞で見分ける。色だけに頼らない）は、盤（canvas）と、遊び方の図（SVG）で同じ
 * - drawBall：canvas にボールを描く（render.js が使う）
 * - tableSvg：台を SVG で描く（遊び方の図とタイトルの絵が使う。大きさは physics.js の寸法と同じ）
 */

import { TABLE_W, TABLE_H, R, POCKETS, HEAD_STRING_Y, FOOT_SPOT } from './physics.js';

export const RAIL = 9; // 台の枠（cm）

// ボールの色（1〜8 は単色、9〜15 は縞で、1〜7 と同じ色）。0 は手球
export const BALL_COLORS = {
    0: '#f6f3ea',
    1: '#f1c232',
    2: '#2a5cc8',
    3: '#d93a32',
    4: '#6d3fa8',
    5: '#f08a24',
    6: '#1f8f52',
    7: '#8c2d2d',
    8: '#1c1c1c',
    9: '#f1c232',
    10: '#2a5cc8',
    11: '#d93a32',
    12: '#6d3fa8',
    13: '#f08a24',
    14: '#1f8f52',
    15: '#8c2d2d'
};
// スヌーカー：赤は無地、色玉は点の数字（黄2・緑3・茶4・青5・桃6・黒7）を書く
export const SNOOKER_COLORS = ['#f6f3ea', ...Array(6).fill('#c8102e'), '#f1c232', '#1f8f52', '#7a4a21', '#2a5cc8', '#f48fb1', '#1c1c1c'];

export const CLOTH = '#1b7a55';
export const CLOTH_DARK = '#12603f';
export const WOOD = '#6b3f21';
export const WOOD_LIGHT = '#8a5530';

/**
 * canvas にボールを描く
 * (x, y)・r は、今の変換の座標（盤の cm）。angle は、番号の文字を起こす回転（盤が横向きのとき -π/2）
 */
export function drawBall(ctx, id, x, y, r, { angle = 0, alpha = 1, shadow = true, snooker = false } = {}) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    if (shadow) {
        ctx.fillStyle = 'rgba(0, 0, 0, .28)';
        ctx.beginPath();
        ctx.ellipse(r * 0.22, r * 0.3, r * 1.02, r * 0.98, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    const color = snooker ? SNOOKER_COLORS[id] : BALL_COLORS[id];
    const label = snooker ? (id >= 7 ? id - 5 : null) : id > 0 ? id : null;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.rotate(angle);
    if (id > 8 && !snooker) {
        // 縞：白地に、まん中に色の帯
        ctx.fillStyle = '#f6f3ea';
        ctx.fillRect(-r, -r, 2 * r, 2 * r);
        ctx.fillStyle = color;
        ctx.fillRect(-r, -r * 0.55, 2 * r, r * 1.1);
    } else {
        ctx.fillStyle = color;
        ctx.fillRect(-r, -r, 2 * r, 2 * r);
    }
    ctx.restore();
    if (label !== null) {
        // 番号の白い丸と数字
        ctx.rotate(angle);
        ctx.fillStyle = '#fbfaf4';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1b1b1b';
        ctx.font = `800 ${r * 0.78}px system-ui, -apple-system, 'Hiragino Sans', sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(label), 0, r * 0.04);
        ctx.rotate(-angle);
    }
    // つや
    const g = ctx.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.05, -r * 0.1, -r * 0.1, r * 1.1);
    g.addColorStop(0, 'rgba(255, 255, 255, .55)');
    g.addColorStop(0.25, 'rgba(255, 255, 255, .08)');
    g.addColorStop(1, 'rgba(0, 0, 0, .28)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, .35)';
    ctx.lineWidth = r * 0.06;
    ctx.stroke();
    ctx.restore();
}

let svgSeq = 0;

// SVG のボール（x, y は盤の cm）
function ballSvg(id, x, y, r, uid, opacity = 1) {
    const color = BALL_COLORS[id];
    const clip = `bc${uid}-${id}`;
    const body = id > 8
        ? `<rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill="#f6f3ea"/><rect x="${-r}" y="${-r * 0.55}" width="${2 * r}" height="${r * 1.1}" fill="${color}"/>`
        : `<rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill="${color}"/>`;
    const num = id > 0
        ? `<circle r="${r * 0.52}" fill="#fbfaf4"/><text y="${r * 0.3}" text-anchor="middle" font-size="${r * 0.78}" font-weight="800" font-family="system-ui,-apple-system,sans-serif" fill="#1b1b1b">${id}</text>`
        : '';
    return `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)})" opacity="${opacity}">
        <ellipse cx="${r * 0.22}" cy="${r * 0.3}" rx="${r * 1.02}" ry="${r * 0.98}" fill="rgba(0,0,0,.28)"/>
        <clipPath id="${clip}"><circle r="${r}"/></clipPath>
        <g clip-path="url(#${clip})">${body}</g>${num}
        <circle r="${r}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="${r * 0.06}"/>
        <ellipse cx="${-r * 0.35}" cy="${-r * 0.4}" rx="${r * 0.32}" ry="${r * 0.2}" fill="rgba(255,255,255,.4)" transform="rotate(-35 ${-r * 0.35} ${-r * 0.4})"/>
    </g>`;
}

/**
 * 台の SVG（文字列）
 * balls: [{ id, x, y, opacity? }]、lines: [{ x1, y1, x2, y2, color?, dash?, arrow?, width? }]、rings: [{ x, y, r?, color?, dash? }]
 * marks: [{ x, y, text, color? }]（文字や記号）、crop: { x, y, w, h }（台の一部を切り取る。盤の cm）
 * ballScale: 小さな図で見やすいように、ボールを大きく描く倍率（位置は変えない）
 */
export function tableSvg({ balls = [], lines = [], rings = [], marks = [], crop = null, guides = false, ballScale = 1, className = 'tbl' } = {}) {
    const uid = ++svgSeq;
    const box = crop ?? { x: -RAIL, y: -RAIL, w: TABLE_W + 2 * RAIL, h: TABLE_H + 2 * RAIL };
    const body = [];
    body.push(`<rect x="${-RAIL}" y="${-RAIL}" width="${TABLE_W + 2 * RAIL}" height="${TABLE_H + 2 * RAIL}" rx="7" fill="${WOOD}" stroke="${WOOD_LIGHT}" stroke-width="1"/>`);
    body.push(`<rect x="0" y="0" width="${TABLE_W}" height="${TABLE_H}" fill="${CLOTH}"/>`);
    body.push(`<rect x="0" y="0" width="${TABLE_W}" height="${TABLE_H}" fill="none" stroke="${CLOTH_DARK}" stroke-width="3"/>`);
    if (guides) {
        body.push(`<path d="M0 ${HEAD_STRING_Y}H${TABLE_W}" stroke="rgba(255,255,255,.25)" stroke-width=".6"/>`);
        body.push(`<circle cx="${FOOT_SPOT.x}" cy="${FOOT_SPOT.y}" r="1" fill="rgba(255,255,255,.35)"/>`);
    }
    for (const P of POCKETS) body.push(`<circle cx="${P.x}" cy="${P.y}" r="${P.r * 0.9}" fill="#0c0c0c"/>`);
    for (const l of lines) {
        const stroke = l.color ?? 'rgba(255,255,255,.9)';
        body.push(`<line x1="${l.x1.toFixed(2)}" y1="${l.y1.toFixed(2)}" x2="${l.x2.toFixed(2)}" y2="${l.y2.toFixed(2)}" stroke="${stroke}" stroke-width="${l.width ?? 1.1}" stroke-linecap="round"${l.dash ? ` stroke-dasharray="${l.dash}"` : ''}/>`);
        if (l.arrow) {
            // 矢じり（線の終わりに、線の向きで）
            const ang = Math.atan2(l.y2 - l.y1, l.x2 - l.x1);
            const h = 4.2;
            const px = (a) => [l.x2 - Math.cos(ang + a) * h, l.y2 - Math.sin(ang + a) * h].map(v => v.toFixed(2)).join(',');
            body.push(`<polygon points="${l.x2.toFixed(2)},${l.y2.toFixed(2)} ${px(0.45)} ${px(-0.45)}" fill="${stroke}"/>`);
        }
    }
    for (const b of balls) body.push(ballSvg(b.id, b.x, b.y, R * ballScale, uid, b.opacity ?? 1));
    for (const g of rings) body.push(`<circle cx="${g.x.toFixed(2)}" cy="${g.y.toFixed(2)}" r="${g.r ?? R}" fill="none" stroke="${g.color ?? 'rgba(255,255,255,.9)'}" stroke-width="1.1"${g.dash ? ` stroke-dasharray="${g.dash}"` : ''}/>`);
    for (const m of marks) body.push(`<text x="${m.x}" y="${m.y}" text-anchor="middle" dominant-baseline="central" font-size="${m.size ?? 14}" font-weight="800" fill="${m.color ?? '#fff'}" font-family="system-ui,-apple-system,sans-serif">${m.text}</text>`);
    return `<svg class="${className}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body.join('')}</svg>`;
}

// 手球の打点（上・中・下）の図：手球に打つ位置の点を描く
export function spinIconSvg(spin, size = 34) {
    const dy = spin === 1 ? -9 : spin === -1 ? 9 : 0;
    return `<svg viewBox="-16 -16 32 32" width="${size}" height="${size}" aria-hidden="true">
        <circle r="14" fill="#f6f3ea" stroke="rgba(0,0,0,.4)" stroke-width="1.2"/>
        <path d="M-14 0H14M0 -14V14" stroke="rgba(0,0,0,.15)" stroke-width="1"/>
        <circle cx="0" cy="${dy}" r="3.6" fill="#d93a32" stroke="#7d1812" stroke-width="1"/></svg>`;
}
