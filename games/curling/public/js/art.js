/**
 * カーリングの絵（SVG の文字列）：得点の欄のアイコン・タイトルの絵・遊び方の図
 * 画面の Canvas（render.js）と同じ色と模様：チーム0は赤い取っ手に白い点、チーム1は黄色い取っ手に黒い横棒
 */
import { SHEET_W, HOG_Y, TEE_X, TEE_Y, BACK_Y, RINGS, STONE_R, START_X } from './physics.js';
import { TEAM_COLORS } from './render.js';

const f = (n) => Number(n.toFixed(3));

// 石（中心 cx, cy・半径 r の SVG の部品）
export function stoneParts(seat, cx = 0, cy = 0, r = STONE_R, { dashed = false } = {}) {
    if (dashed) {
        return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 1.05)}" fill="none" stroke="${TEAM_COLORS[seat]}" stroke-width="${f(r * 0.25)}" stroke-dasharray="${f(r * 0.5)} ${f(r * 0.4)}"/>`;
    }
    const mark = seat === 0
        ? `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.2)}" fill="#fff"/>`
        : `<rect x="${f(cx - r * 0.5)}" y="${f(cy - r * 0.11)}" width="${f(r)}" height="${f(r * 0.22)}" fill="#2b2a22"/>`;
    return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="#9aa4ae" stroke="#4c5762" stroke-width="${f(r * 0.1)}"/>`
        + `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.62)}" fill="${TEAM_COLORS[seat]}" stroke="rgba(40,20,10,.55)" stroke-width="${f(r * 0.08)}"/>${mark}`;
}

// 1つの石のアイコン（得点の欄・状態の行で使う）。px：大きさ
export function stoneIcon(seat, px = 18) {
    return `<svg class="stone-icon" viewBox="-1 -1 2 2" width="${px}" height="${px}" aria-hidden="true">${stoneParts(seat, 0, 0, 0.92)}</svg>`;
}

// シートの一部を切り取った図（メートルの範囲 x0〜x1・y0〜y1）
//   stones：[{ seat, x, y, dashed?, ring? }]、paths：[{ points: [[x, y], ...], dashed?, color?, arrow? }]
//   labels：[{ x, y, text, anchor? }]（文字は図の外に傾かずに置く）、lines：ハウスやラインを描くか
export function sheetSvg({ x0 = 0, x1 = SHEET_W, y0 = HOG_Y - 0.6, y1 = BACK_Y + 0.4, px = 110, stones = [], paths = [], labels = [], lines = true } = {}) {
    const w = x1 - x0;
    const h = y1 - y0;
    const sx = (x) => f(x - x0);
    const sy = (y) => f(y1 - y); // SVG は下向きが + なので、奥（y が大きい方）を上にする
    const parts = [`<rect x="0" y="0" width="${f(w)}" height="${f(h)}" fill="#e9f5fc"/>`];
    if (lines) {
        [[RINGS[3], '#3f7cc4'], [RINGS[2], '#f7fbff'], [RINGS[1], '#d95050'], [RINGS[0], '#f7fbff']].forEach(([r, color]) => {
            parts.push(`<circle cx="${sx(TEE_X)}" cy="${sy(TEE_Y)}" r="${r}" fill="${color}" stroke="rgba(30,60,90,.45)" stroke-width="0.02"/>`);
        });
        const hline = (y, color, width) => {
            if (y >= y0 && y <= y1) parts.push(`<line x1="0" y1="${sy(y)}" x2="${f(w)}" y2="${sy(y)}" stroke="${color}" stroke-width="${width}"/>`);
        };
        hline(HOG_Y, '#c8423f', 0.12);
        hline(TEE_Y, 'rgba(30,60,90,.5)', 0.03);
        hline(BACK_Y, '#2d4f6b', 0.07);
        parts.push(`<line x1="${sx(TEE_X)}" y1="0" x2="${sx(TEE_X)}" y2="${f(h)}" stroke="rgba(30,60,90,.4)" stroke-width="0.03"/>`);
    }
    parts.push(`<rect x="0" y="0" width="${f(w)}" height="${f(h)}" fill="none" stroke="#6d8da6" stroke-width="0.1"/>`);
    for (const p of paths) {
        const pts = p.points.map(([x, y]) => `${sx(x)},${sy(y)}`).join(' ');
        parts.push(`<polyline points="${pts}" fill="none" stroke="${p.color ?? '#28507a'}" stroke-width="0.09" stroke-linecap="round" stroke-linejoin="round"${p.dashed ? ' stroke-dasharray="0.3 0.2"' : ''}/>`);
        if (p.arrow) {
            const [a, b] = [p.points.at(-2), p.points.at(-1)];
            const dx = b[0] - a[0];
            const dy = -(b[1] - a[1]);
            const len = Math.sqrt(dx * dx + dy * dy) || 1;
            const ux = dx / len;
            const uy = dy / len;
            const bx = Number(sx(b[0]));
            const by = Number(sy(b[1]));
            const k = 0.42;
            parts.push(`<polygon points="${f(bx)},${f(by)} ${f(bx - ux * k + uy * k * 0.55)},${f(by - uy * k - ux * k * 0.55)} ${f(bx - ux * k - uy * k * 0.55)},${f(by - uy * k + ux * k * 0.55)}" fill="${p.color ?? '#28507a'}"/>`);
        }
    }
    for (const s of stones) {
        if (s.ring) parts.push(`<circle cx="${sx(s.x)}" cy="${sy(s.y)}" r="${f(STONE_R * 1.45)}" fill="none" stroke="#f2a900" stroke-width="0.09"/>`);
        parts.push(stoneParts(s.seat, Number(sx(s.x)), Number(sy(s.y)), STONE_R * 1.05, { dashed: s.dashed }));
    }
    const fontSize = Math.max(0.3, w * 0.08);
    for (const l of labels) {
        parts.push(`<text x="${sx(l.x)}" y="${sy(l.y)}" font-size="${f(fontSize)}" font-weight="700" fill="${l.color ?? '#1f3a57'}" text-anchor="${l.anchor ?? 'start'}" font-family="sans-serif">${l.text}</text>`);
    }
    return `<svg class="sheet-pic" viewBox="0 0 ${f(w)} ${f(h)}" style="width:${px}px;height:${Math.round(px * h / w)}px" role="img" aria-hidden="true">${parts.join('')}</svg>`;
}

// タイトルの絵：ハウスの前の石
export function titleArt() {
    return sheetSvg({
        y0: TEE_Y - 3, y1: TEE_Y + 2.4, px: 190,
        stones: [
            { seat: 0, x: TEE_X + 0.25, y: TEE_Y + 0.1 }, { seat: 1, x: TEE_X - 0.7, y: TEE_Y + 0.8 },
            { seat: 1, x: TEE_X + 0.55, y: TEE_Y - 0.95 }, { seat: 0, x: START_X - 0.3, y: TEE_Y - 2.2 }
        ],
        paths: [{ points: [[START_X + 0.9, TEE_Y - 3], [START_X + 0.2, TEE_Y - 1.5], [TEE_X + 0.25, TEE_Y - 0.3]], dashed: true, arrow: true }]
    });
}
