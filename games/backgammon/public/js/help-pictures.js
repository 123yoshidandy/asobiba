/**
 * 遊び方の図：画面と同じ盤・駒・ダイス・キューブ（art.js）で盤全体を描き、viewBox で一部を切り取る
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：board / move / block / hit / pin / bearoff / cube
 */

import * as art from './art.js';
import { BAR, OFF } from './rules.js';

const { PW, R, RX, LX, TRAY_X, TRAY_W, BAR_X, BOTTOM, TOP, WIDTH, HEIGHT } = art;

// 白（下の人）から見た番号で駒を置く。dark も白から見た番号で書き、相手から見た番号に直す（バー・置き場はそのまま）
function boardOf(white, dark) {
    const side = (layout, flip) => {
        const a = new Array(26).fill(0);
        for (const [k, n] of Object.entries(layout)) {
            const i = Number(k);
            a[flip && i !== BAR && i !== OFF ? 25 - i : i] = n;
        }
        return a;
    };
    return [side(white, false), side(dark, true)];
}

// 盤を描いて、view = [x, y, w, h] を幅 width で切り取る
function boardPic({ white = {}, dark = {}, pins = [], view, width, draw, cls = '' }) {
    const [, , w, h] = view;
    const svg = art.el('svg', { viewBox: view.join(' '), width, height: Math.round(width * h / w), class: `pic-board ${cls}`, 'aria-hidden': 'true' });
    art.drawBoard(svg);
    const board = boardOf(white, dark);
    // pins：相手の駒を押さえている点（白から見た番号）
    if (pins.length) board.push(Array.from({ length: 26 }, (_, i) => (pins.includes(i) ? 2 : 0)));
    art.drawCheckers(art.el('g', {}, svg), board, 0);
    if (draw) draw(art.el('g', {}, svg));
    return svg.outerHTML;
}

// 白の駒がポイント k の index 番目にあるときの中心
const at = (k, index, count = index + 1) => art.checkerXY(0, 0, k, index, count);

// 選んだ駒の白い輪（ui.js の .selected と同じ）
const selected = (layer, [x, y]) => art.el('circle', { class: 'selected', cx: x, cy: y, r: R - 1 }, layer);

// 矢印（線と三角）
function arrowLine(layer, [x1, y1], [x2, y2], cls = 'pic-path') {
    art.el('path', { class: cls, d: `M${x1} ${y1} Q${(x1 + x2) / 2} ${Math.min(y1, y2) - 40} ${x2} ${y2}` }, layer);
    const a = Math.atan2(y2 - (Math.min(y1, y2) - 40), x2 - (x1 + x2) / 2);
    const p = (d, s) => `${x2 - 12 * Math.cos(a + s * d)},${y2 - 12 * Math.sin(a + s * d)}`;
    art.el('polygon', { class: `${cls}-head`, points: `${x2},${y2} ${p(0.45, 1)} ${p(0.45, -1)}` }, layer);
}

// ダイス（切り取りの右上の空いた所に置く）
const dice = (layer, values) => values.forEach((v, i) => art.drawDie(layer, v, RX + PW * 4.5 + i * 36, 334, 30));

const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;

// 右下（インナーボード 1〜6）の切り取り
const HOME = [RX - 2, 312, PW * 6 + 4, HEIGHT - 312];

const SCENES = {
    // 盤の見方：白は 24 → 1 へ回り、右下のインナーボードに集める
    board: () => boardPic({
        white: { 24: 2, 13: 5, 8: 3, 6: 5 },
        dark: { 1: 2, 12: 5, 17: 3, 19: 5 },
        view: [0, 0, WIDTH, HEIGHT],
        width: 196,
        cls: 'pic-whole',
        draw: (layer) => {
            art.el('rect', { class: 'pic-home', x: RX, y: BOTTOM - 180, width: PW * 6, height: 180 }, layer);
            art.el('path', { class: 'pic-route', d: `M${RX + PW * 5.5} ${TOP + 70} H${LX + PW / 2} V${BOTTOM - 70} H${RX + PW * 5.5}` }, layer);
            art.el('polygon', { class: 'pic-route-head', points: `${RX + PW * 5.5 + 26},${BOTTOM - 70} ${RX + PW * 5.5 - 4},${BOTTOM - 88} ${RX + PW * 5.5 - 4},${BOTTOM - 52}` }, layer);
            const t = (x, y, s) => { const n = art.el('text', { class: 'pic-label', x, y }, layer); n.textContent = s; };
            t(RX + PW * 5.5, TOP + 40, '24');
            t(RX + PW * 3, BOTTOM - 120, 'インナー');
            t(RX + PW * 5.5, BOTTOM - 30, '1');
        }
    }) + `<div class="pic-cap pic-side"><div>白は <b>24 → 1</b> へ</div><div>右下の 1〜6 に集めて、外へ出す</div></div>`,

    // 3と1：駒を押すと、行き先に使う目が出る
    move: () => `<div class="pic pic-stack">${boardPic({
        white: { 6: 3, 5: 1 },
        view: HOME,
        width: 270,
        draw: (layer) => {
            dice(layer, [3, 1]);
            selected(layer, at(6, 2));
            art.drawTarget(layer, ...at(5, 1), '1');
            art.drawTarget(layer, ...at(3, 0), '3');
            art.drawTarget(layer, ...at(2, 0), '3+1');
        }
    })}${caption(['1個で続けても（3+1）、分けてもよい', 'ゾロ目なら<b>4回</b>動かせる'])}</div>`,

    // 相手の駒が2個以上のポイントには止まれない
    block: () => `<div class="pic pic-stack">${boardPic({
        white: { 6: 2 },
        dark: { 3: 2 },
        view: HOME,
        width: 270,
        draw: (layer) => {
            dice(layer, [3]);
            selected(layer, at(6, 1));
            const g = art.drawTarget(layer, ...at(3, 2), '✕');
            g.classList.add('pic-ng');
        }
    })}${caption(['相手の駒が<b>2個以上</b>のポイントには止まれない'])}</div>`,

    // 1個だけの相手の駒（ブロット）に止まると、バーへ送る
    hit: () => {
        const bar = [BAR_X, art.checkerXY(0, 1, BAR, 0, 1)[1]];
        return `<div class="pic pic-stack">${boardPic({
            white: { 6: 1, 4: 1 },
            dark: { [BAR]: 1 },
            view: [RX - 42, 246, PW * 6 + 44, HEIGHT - 246],
            width: 260,
            draw: (layer) => {
                arrowLine(layer, at(6, 1), at(4, 0));
                art.el('circle', { class: 'pic-ghost', cx: at(6, 1)[0], cy: at(6, 1)[1], r: R - 2 }, layer);
                arrowLine(layer, [at(4, 0)[0], at(4, 0)[1] - 10], [bar[0] + 14, bar[1] + 6], 'pic-path hit');
                const label = art.el('text', { class: 'pic-bar', x: BAR_X, y: bar[1] + 48 }, layer);
                label.textContent = 'バー';
            }
        })}${caption(['ブロットに止まると、相手の駒は<b>バー</b>へ'])}</div>`;
    },

    // プラコト：1個の相手の駒に重ねると、動けなくなる
    pin: () => `<div class="pic pic-stack">${boardPic({
        white: { 3: 1, 6: 2 },
        dark: { 3: 1 },
        pins: [3],
        view: HOME,
        width: 270
    })}${caption(['下の駒は、上の駒がいなくなるまで<b>動けない</b>'])}</div>`,

    // ベアオフ：6の目で、6に駒がなければ一番高い4から出せる
    bearoff: () => `<div class="pic pic-stack">${boardPic({
        white: { 4: 1, 2: 2, 1: 1, [OFF]: 5 },
        dark: {},
        view: [RX - 2, 312, TRAY_X + TRAY_W + 6 - RX, HEIGHT - 312],
        width: 280,
        draw: (layer) => {
            dice(layer, [6]);
            selected(layer, at(4, 0));
            art.drawTarget(layer, TRAY_X + TRAY_W / 2, BOTTOM - 84, '6');
        }
    })}${caption(['6のポイントに駒がないので、一番高い4から出せる'])}</div>`,

    // ダブリングキューブ
    cube: () => {
        const svg = art.el('svg', { viewBox: `${BAR_X - 20} ${BOTTOM - 42} 40 40`, width: 36, height: 36, class: 'pic-cube', 'aria-hidden': 'true' });
        art.drawCube(svg, { owner: 0, value: 2 }, 0);
        return `<div class="pic"><div class="pic-labeled">${svg.outerHTML}<span class="pic-note">ダブル</span></div>${caption(['<b>受ける</b>：このゲームの点が2倍', '<b>降りる</b>：今の点で負け'])}</div>`;
    }
};

// root の中の [data-pic] に図を描く（盤の色のグラデーションは addDefs のあとで描く）
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (!draw) return;
        const html = draw();
        node.innerHTML = html.startsWith('<div class="pic') ? html : `<div class="pic">${html}</div>`;
    });
}
