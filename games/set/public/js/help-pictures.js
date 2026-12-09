/**
 * 遊び方の図：画面と同じカード（cardSvg）で、小さな場面を描く（docs/help-pictures.md）
 * index.html の [data-pic] の中に描く。色の印の設定が変わったら描き直す（main.js の renderHelpArt から呼ぶ）
 *   場面：traits / check / take / wrong / third
 */

import { cardSvg } from './card-art.js';
import { findSets, thirdCard, describeTrio, WRONG_PENALTY, LOCK_MS, BOARD_SIZE, SHAPE_NAMES, SHADING_NAMES, COLOR_NAMES } from './game.js';

// カードの番号：数 + 形×3 + 塗り×9 + 色×27（game.js の cardAttributes の逆）
const id = (number, shape, shading, color) => number + shape * 3 + shading * 9 + color * 27;
const TRAIT_NAMES = { number: '数', shape: '形', shading: '塗り', color: '色' };

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = rows => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const OK = '<span class="pic-mark ok">○</span>';
const NG = '<span class="pic-mark ng">✕</span>';

const SCENES = {
    // カードの4つの特徴：1つだけ変えて3通りを並べる
    traits: ({ card }) => {
        const rows = [
            ['number', [0, 1, 2].map(v => id(v, 0, 0, 0)), '1・2・3'],
            ['shape', [0, 1, 2].map(v => id(0, v, 0, 0)), SHAPE_NAMES.join('・')],
            ['shading', [0, 1, 2].map(v => id(0, 0, v, 0)), SHADING_NAMES.join('・')],
            ['color', [0, 1, 2].map(v => id(0, 0, 0, v)), COLOR_NAMES.join('・')]
        ];
        return `<div class="pic pic-traits">${rows.map(([key, cards, names]) => `<div class="pic-trait"><b>${TRAIT_NAMES[key]}</b><span class="pic-row">${cards.map(c => card(c, 'pic-xs')).join('')}</span><span class="pic-note">${names}</span></div>`).join('')}</div>`;
    },

    // 特徴ごとに見比べる：1つでも「2枚だけ同じ」ならセットではない
    check: ({ card }) => {
        const trio = [2, 2 + 3 + 27, 2 + 6];
        const lines = describeTrio(trio).map(({ key, same, different }) =>
            `${same || different ? OK : NG} ${TRAIT_NAMES[key]}：${same ? '3枚とも同じ' : different ? '3枚とも違う' : '<b>2枚だけ同じ</b>'}`);
        return `<div class="pic"><div class="pic-panel pic-col">${trio.map(c => card(c, 'pic-sm')).join('')}</div>${caption([...lines, `${NG} → セットではない`])}</div>`;
    },

    // 場の12枚から、セットの3枚をタップして取る
    take: ({ card }) => {
        const board = [0, 13, 26, 40, 50, 59, 66, 7, 33, 75, 20, 44].slice(0, BOARD_SIZE);
        const [set] = findSets(board);
        return `<div class="pic"><div class="pic-panel pic-board">${board.map(c => card(c, `pic-xs${set.includes(c) ? ' selected' : ''}`)).join('')}</div>${caption([
            'セットの3枚をタップ',
            `${OK} セットなら <b>+1点</b>`,
            '空いた所に山札から足す'
        ])}</div>`;
    },

    // セットでない3枚：1点減って、しばらく取れない
    wrong: ({ card }) => `<div class="pic"><div class="pic-panel pic-locked">${[4, 4 + 9, 4 + 27].map(c => card(c, 'pic-sm')).join('')}</div>${caption([
        `${NG} セットでない`,
        `<b>−${WRONG_PENALTY}点</b>、${LOCK_MS / 1000}秒は取れない`
    ])}</div>`,

    // 2枚を決めれば、3枚目は1通り
    third: ({ card }) => {
        const a = id(0, 2, 0, 1), b = id(2, 2, 1, 2);
        return `<div class="pic"><div class="pic-panel">${card(a, 'pic-sm')}${card(b, 'pic-sm')}${arrow}${card(thirdCard(a, b), 'pic-sm selected')}</div>${caption([
            '2枚を決めれば',
            '3枚目は1通りだけ'
        ])}</div>`;
    }
};

// root の中の [data-pic] に図を描く（marks：色の印を付けるか）
export function renderHelpPictures(root, { marks = false } = {}) {
    const card = (c, cls = '') => `<div class="card ${cls}">${cardSvg(c, { marks })}</div>`;
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw({ card });
    });
}
