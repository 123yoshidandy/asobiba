/**
 * 遊び方の図。ゲームの画面と同じ牌（art.js）で、小さな盤を描く
 * 取れるか・取れないかは、ルールの関数（game.js の isFree）で決める。手で決めない
 *
 * 場面：goal（同じ絵柄の取れる牌を2枚）・free（取れる牌・取れない牌）・pair（ちがう絵柄・取れない牌は消せない）
 *       layouts（盤の形の一覧）・shuffle（並べ替えのボタン）・zoom（拡大のボタン）
 */

import { geometryOf, isFree, LAYOUTS, LAYOUT_IDS, SHUFFLE_CHOICES } from './game.js';
import { tileHtml } from './art.js';

const noted = (html, note) => `<div class="pic-card">${html}<span class="pic-note">${note}</span></div>`;

const APPLE = 0;
const STAR = 12;
const HEART = 13;
const FLOWER = 19;

const CW = 15; // 半マス1つの幅
const CH = 17.5; // 半マス1つの高さ
const LIFT = 4; // 1層上がるごとの、上と左へのずれ

/**
 * 小さな盤。positions は牌の位置（game.js と同じ x・y・z）、kinds は牌ごとの絵柄
 * ring：丸で囲む牌の番号（取る2枚など）。取れない牌は、画面と同じに暗くする
 */
function miniBoard(positions, kinds, { ring = [] } = {}) {
    const geom = geometryOf(positions);
    const tiles = kinds.slice();
    const depth = geom.size.depth - 1;
    const W = Math.ceil(geom.size.w * CW + depth * LIFT);
    const H = Math.ceil(geom.size.h * CH + depth * LIFT);
    const order = positions.map((p, i) => i).sort((a, b) => positions[a].z - positions[b].z || positions[a].y - positions[b].y || positions[a].x - positions[b].x);
    const cells = order.map(i => {
        const p = positions[i];
        const cls = [isFree(geom, tiles, i) ? '' : 'blocked', ring.includes(i) ? 'pic-on' : ''].join(' ');
        return `<span class="mini-cell ${cls}" style="left:${(depth - p.z) * LIFT + p.x * CW}px;top:${(depth - p.z) * LIFT + p.y * CH}px">${tileHtml(kinds[i])}</span>`;
    }).join('');
    return { geom, tiles, html: `<div class="mini" style="width:${W}px;height:${H}px">${cells}</div>` };
}

// 1枚（target）が取れるかを見せる小さな盤
function example(positions, kinds, target, note) {
    const board = miniBoard(positions, kinds, { ring: [target] });
    const free = isFree(board.geom, board.tiles, target);
    return noted(board.html, `${note}<br><span class="pic-mark ${free ? 'ok' : 'ng'}">${free ? '取れる' : '取れない'}</span>`);
}

// 盤の形の、上から見た小さな絵（層ごとに少しずらす）
function thumbnail(positions) {
    const geom = geometryOf(positions);
    const u = 4;
    const depth = geom.size.depth - 1;
    const W = geom.size.w * u + depth * 2;
    const H = geom.size.h * u * 1.2 + depth * 2;
    const rects = positions.map((p, i) => i).sort((a, b) => positions[a].z - positions[b].z).map(i => {
        const p = positions[i];
        const shade = 92 - p.z * 14;
        return `<rect x="${(depth - p.z) * 2 + p.x * u}" y="${(depth - p.z) * 2 + p.y * u * 1.2}" width="${2 * u - 0.8}" height="${2 * u * 1.2 - 0.8}" rx="1.2" fill="hsl(44 40% ${shade}%)" stroke="rgba(0,0,0,.45)" stroke-width=".5"/>`;
    }).join('');
    return `<svg width="${Math.ceil(W)}" height="${Math.ceil(H)}" viewBox="0 0 ${Math.ceil(W)} ${Math.ceil(H)}" aria-hidden="true">${rects}</svg>`;
}

const SCENES = {
    goal: () => {
        const row = [0, 2, 4, 6].map(x => ({ x, y: 0, z: 0 }));
        const board = miniBoard(row, [APPLE, STAR, HEART, APPLE], { ring: [0, 3] });
        return `${board.html}<div class="pic-cap">同じ絵柄の、<b>取れる牌</b>を2枚押すと消えます。</div>`;
    },

    free: () => {
        const flat = [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }];
        const stacked = [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }];
        return `${example(flat, [STAR, HEART, FLOWER], 0, '左が空いている')}${example(flat, [STAR, HEART, FLOWER], 1, '左右とも牌')}${example(stacked, [STAR, HEART, FLOWER], 0, '上に牌がある')}
            <div class="pic-cap">取れるのは、<b>上に牌がなく</b>、<b>左か右が空いている</b>牌です。</div>`;
    },

    pair: () => {
        const row = [0, 2, 4, 6].map(x => ({ x, y: 0, z: 0 }));
        const different = miniBoard(row, [APPLE, STAR, HEART, FLOWER], { ring: [0, 3] });
        const buried = miniBoard(row, [APPLE, STAR, APPLE, HEART], { ring: [0, 2] });
        return `${noted(different.html, '<span class="pic-mark ng">絵柄がちがう</span>')}${noted(buried.html, '<span class="pic-mark ng">片方が取れない</span>')}
            <div class="pic-cap">2枚とも取れて、絵柄が同じでなければ、消えません。</div>`;
    },

    layouts: () => `${LAYOUT_IDS.map(id => noted(thumbnail(LAYOUTS[id].positions), `${LAYOUTS[id].label}<br>${LAYOUTS[id].positions.length}枚・${LAYOUTS[id].kinds}種類`)).join('')}
        <div class="pic-cap">どの絵柄も4枚ずつです。</div>`,

    shuffle: () => `<span class="pic-chip">並べ替え <b>${SHUFFLE_CHOICES[2]}</b></span>
        <div class="pic-cap">取れるペアがなくなったら、残りの牌を<b>必ず消し切れる並び</b>に置き直します。回数には限りがあります。</div>`,

    zoom: () => `<span class="pic-chip">拡大 <b>×1.6</b></span>
        <div class="pic-cap">盤を大きくして、牌を押しやすくします。大きくしたときは、指でなぞって盤を動かします。</div>`
};

// [data-pic] の中身を入れる（起動のときに1回）
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (!scene) return;
        el.className = 'pic';
        el.innerHTML = scene();
    });
}
