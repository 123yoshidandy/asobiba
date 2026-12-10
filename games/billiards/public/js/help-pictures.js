/**
 * 遊び方の図：画面の台と同じ部品（art.js の tableSvg・ボール・ポケット）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：rack（並べ方）/ first（当てる順）/ nine（9番で勝ち）/ pot（続ける・交代）/ foul（ファウル）/ aim（狙いの補助線）/ spin（打点）
 * 位置・向きは、physics.js の寸法と、狙いの計算（traceAim・afterContact）から出す
 */

import { tableSvg, spinIconSvg } from './art.js';
import { R, TABLE_W, TABLE_H, HEAD_SPOT, FOOT_SPOT, traceAim, afterContact, unit } from './physics.js';
import { rackBalls } from './game.js';

const NONE = { dash: '3 2.4' };
const BALL_SCALE = 1.6;          // 小さな図では、ボールを大きく描く（位置は台の寸法のまま）
const BR = R * BALL_SCALE;
const WHITE = 'rgba(255,255,255,.92)';
const YELLOW = '#ffe27a';

// 小さな台。px：図の幅（高さは切り取りの比から決める）。crop が小さいほど、ボールが大きく見える
function table(opts, note = '', px = 100) {
    const box = opts.crop ?? { w: TABLE_W + 18, h: TABLE_H + 18 };
    const svg = tableSvg({ guides: false, ballScale: BALL_SCALE, ...opts });
    const w = px;
    const h = Math.round(px * box.h / box.w);
    return `<div class="pic-labeled"><div class="tbl-wrap" style="width:${w}px;height:${h}px">${svg}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
}
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

// (ax, ay) から (bx, by) への線（始点・終点を、ボールの外に少し寄せる）
const line = (ax, ay, bx, by, extra = {}) => ({ x1: ax, y1: ay, x2: bx, y2: by, color: WHITE, ...extra });

// 狙いの計算から、手球 cue → 的球 target → ポケットの図の部品を作る
function aimFigure(cue, target, pocket) {
    const d = unit(target.x - cue.x, target.y - cue.y);
    const u = unit(pocket.x - target.x, pocket.y - target.y);
    // 的球をポケットへ向けるために、手球の中心が来る位置（ゴースト）
    const ghost = { x: target.x - u.dx * 2 * R, y: target.y - u.dy * 2 * R };
    const toGhost = unit(ghost.x - cue.x, ghost.y - cue.y);
    const trace = traceAim([{ id: target.id, x: target.x, y: target.y }], cue.x, cue.y, toGhost.dx, toGhost.dy);
    const after = afterContact(toGhost.dx, toGhost.dy, trace.nx, trace.ny);
    void d;
    return { ghost: { x: trace.x, y: trace.y }, trace, after };
}

const SCENES = {
    // 並べ方：三角のラックと手球
    rack: () => {
        const balls = rackBalls(() => 0.5);
        return `<div class="pic">${panel(table({
            crop: { x: -9, y: -9, w: TABLE_W + 18, h: 210 },
            balls: balls.map(b => ({ id: b.id, x: b.x, y: b.id === 0 ? HEAD_SPOT.y : b.y })),
            guides: true,
            lines: [line(HEAD_SPOT.x, HEAD_SPOT.y - R - 1, FOOT_SPOT.x, FOOT_SPOT.y + 12, { dash: NONE.dash, arrow: true })],
            marks: [{ x: 108, y: HEAD_SPOT.y - 6, text: '線の手前', size: 8, color: 'rgba(255,255,255,.7)' }]
        }, '1番が先頭・9番が真ん中', 112))}${caption([
            '手球と<b>1〜9番</b>の9個',
            '最初の1打は、<b>三角のラック</b>へ'
        ])}</div>`;
    },

    // 当てる順：最小の番号に先に当てる
    first: () => {
        const cue = { id: 0, x: 63.5, y: 200 };
        const three = { id: 3, x: 63.5, y: 120 };
        const five = { id: 5, x: 100, y: 160 };
        const crop = { x: -9, y: 95, w: TABLE_W + 18, h: 128 };
        return `<div class="pic">${panel(
            table({ crop, balls: [cue, three, five], lines: [line(cue.x, cue.y - BR, three.x, three.y + BR + 1, { dash: NONE.dash, arrow: true })] }, '○ 最小の3番へ', 84) +
            table({ crop, balls: [cue, three, five], lines: [line(cue.x + 4, cue.y - BR, five.x - 2, five.y + BR + 1, { dash: NONE.dash, arrow: true, color: '#ff8a7a' })], marks: [{ x: 100, y: 142, text: '✕', size: 16, color: '#ff6f5e' }] }, '✕ 5番に先に当たる', 84)
        )}${caption([
            '最初に当てるのは、台にある<b>最小の番号</b>',
            '落とすのは、どのボールでもよい'
        ])}</div>`;
    },

    // 9番で勝ち：1番で9番を押し出して入れる
    nine: () => {
        const cue = { id: 0, x: 52, y: 108 };
        const one = { id: 1, x: 84, y: 52 };
        const nine = { id: 9, x: 105, y: 22 };
        const pocket = { x: TABLE_W, y: 0 };
        const crop = { x: 20, y: -9, w: TABLE_W - 11, h: 132 };
        // 1番を9番へ当てて、9番をポケットへ（1番の中心が通る道を、1番から9番の向きに引く）
        const toNine = unit(nine.x - one.x, nine.y - one.y);
        return `<div class="pic">${panel(table({
            crop,
            balls: [cue, one, nine],
            lines: [
                line(cue.x + 2, cue.y - BR, one.x - 3, one.y + BR + 2, { dash: NONE.dash, arrow: true }),
                line(one.x + toNine.dx * (BR + 1), one.y + toNine.dy * (BR + 1), nine.x - toNine.dx * (BR + 1), nine.y - toNine.dy * (BR + 1), { color: YELLOW, arrow: true }),
                line(nine.x + 4, nine.y - 3.5, pocket.x - 4, pocket.y + 4, { color: YELLOW, arrow: true })
            ]
        }, '1番に当てて、9番が入る', 120))}${caption([
            '<b>9番を落としたら勝ち</b>',
            '最小の1番に先に当てていれば、押し出して入れてもよい'
        ])}</div>`;
    },

    // 続ける・交代：落とせたら続き、落とせなければ相手の番
    pot: () => {
        const crop = { x: -9, y: -9, w: 84, h: 84 };
        return `<div class="pic">${panel(
            table({ crop, balls: [{ id: 2, x: 14, y: 14 }], lines: [line(26, 26, 11, 11, { color: YELLOW, arrow: true })] }, '落とせた → もう一度', 84) + arrow +
            table({ crop, balls: [{ id: 2, x: 34, y: 30 }, { id: 0, x: 52, y: 56 }], lines: [line(40, 36, 24, 62, { color: '#ff8a7a', arrow: true })] }, '落ちない → 相手の番', 84)
        )}${caption([
            '落とせたら、<b>続けて</b>打てる',
            '落とせなければ、<b>相手の番</b>'
        ])}</div>`;
    },

    // ファウル：当たらない・別のボールに先に当たる・手球が落ちた
    foul: () => {
        const crop = { x: -9, y: 70, w: TABLE_W + 18, h: 118 };
        const cue = { id: 0, x: 63.5, y: 172 };
        return `<div class="pic">${panel(
            table({ crop, balls: [cue, { id: 4, x: 100, y: 100 }], lines: [line(cue.x - 4, cue.y - BR, 40, 84, { dash: NONE.dash, arrow: true, color: '#ff8a7a' })], marks: [{ x: 40, y: 78, text: '✕', size: 20, color: '#ff6f5e' }] }, '何にも当たらない', 82) +
            table({ crop, balls: [cue, { id: 3, x: 40, y: 98 }, { id: 6, x: 88, y: 130 }], lines: [line(cue.x + 3, cue.y - BR, 88, 130 + BR + 1, { dash: NONE.dash, arrow: true, color: '#ff8a7a' })] }, '先に別の番号', 82) +
            table({ crop: { x: 70, y: 150, w: 66, h: 110 }, balls: [{ id: 0, x: 108, y: 205 }, { id: 2, x: 100, y: 180 }], lines: [line(108, 205 - BR, 112, 250 - 4, { color: '#ff8a7a', arrow: true })] }, '手球が落ちた', 60)
        )}${caption([
            'ファウルのあと、相手は手球を<b>好きな所に置ける</b>',
            '9番が落ちても、勝ちにならず台に戻る'
        ])}</div>`;
    },

    // 狙いの補助線：当たる位置・的球と手球のそのあとの向き
    aim: () => {
        const cue = { id: 0, x: 70, y: 100 };
        const target = { id: 4, x: 34, y: 36 };
        const pocket = { x: 0, y: 0 };
        const { ghost, trace, after } = aimFigure(cue, target, pocket);
        const lines = [
            line(cue.x, cue.y, ghost.x, ghost.y, { dash: NONE.dash }),
            line(target.x, target.y, target.x + trace.nx * 30, target.y + trace.ny * 30, { color: YELLOW, arrow: true, width: 1.3 })
        ];
        if (after.cue) lines.push(line(ghost.x, ghost.y, ghost.x + after.cue.dx * 20, ghost.y + after.cue.dy * 20, { arrow: true }));
        return `<div class="pic">${panel(table({
            crop: { x: 8, y: 8, w: 62, h: 72 },
            ballScale: 1, // 当たる位置は寸法どおりに見せる（拡大して切り取る）
            balls: [cue, target],
            rings: [{ x: ghost.x, y: ghost.y, r: R, color: WHITE }],
            lines
        }, '白い輪：当たる所', 124))}${caption([
            '手球から、<b>最初に当たる所</b>までの線',
            '<b>黄</b>：的球の向き　<b>白</b>：手球のそのあと'
        ])}</div>`;
    },

    // 打点：フォロー・ストップ・ドロー
    spin: () => {
        const crop = { x: 10, y: 70, w: 107, h: 128 };
        const cue = { id: 0, x: 63.5, y: 170 };
        const ball = { id: 5, x: 63.5, y: 108 };
        const shot = line(cue.x, cue.y - BR, ball.x, ball.y + BR + 1, { dash: NONE.dash, arrow: true });
        const out = line(ball.x, ball.y - BR, ball.x, 82, { color: YELLOW, arrow: true });
        const item = (spin, name, lines) => `<div class="pic-spin">${spinIconSvg(spin, 30)}${table({ crop, balls: [{ ...cue, y: 170 }, ball], lines: [shot, out, ...lines] }, name, 62)}</div>`;
        return `<div class="pic">${panel(
            item(1, 'フォロー', [line(ball.x + 5, ball.y + 2, ball.x + 5, 86, { arrow: true })]) +
            item(0, 'ストップ', []) +
            item(-1, 'ドロー', [line(cue.x + 5, cue.y - R - 6, cue.x + 5, 178 + 12, { arrow: true })])
        )}${caption([
            '手球を打つ位置で、<b>当たったあとの動き</b>が変わる',
            '上＝前へ進む　中＝止まる　下＝戻る'
        ])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
