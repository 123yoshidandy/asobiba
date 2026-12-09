/**
 * 遊び方の図：盤と同じ部品（boardHtml の公園・.zone の囲い・.token の手・dinoSvg・faceSvg）で、小さな場面を描く
 * help.js の文字列の中に ${pic('…')} で入れる（docs/help-pictures.md）
 *   場面：turn / die / forest / meadow / pairs / solo / trex
 * 恐竜とダイスの面の symbol は、ページの #sprites（main.js が入れる）を使う
 */

import { ZONES, FOREST_POINTS, MEADOW_POINTS, LOVE_PAIR_POINTS, TRIO_POINTS, KING_POINTS, ISLAND_POINTS, TREX_BONUS, DIE_FACES, HAND_SIZE } from './dinos.js';
import { dinoSvg, faceSvg } from './art.js';
import { boardHtml } from './board.js';
import { emptyPark, zoneScores } from './park.js';

// 囲い1つ（board.js の zoneHtml と同じクラス。点は pts で渡す。mark：'ok' で金の枠）
function zone(key, dinos, { pts = '', mark = '' } = {}) {
    const z = ZONES[key];
    const cap = Number.isFinite(z.capacity) ? z.capacity : 6;
    const slots = dinos.map(d => `<span class="slot filled">${dinoSvg(d)}</span>`);
    while (slots.length < cap) slots.push('<span class="slot"></span>');
    return `<div class="zone z-${key} area-${z.area} pic-zone pic-cap${cap}${mark ? ` pic-${mark}` : ''}">
        <span class="zone-head">${faceSvg(z.area, 'zone-area')}<span class="zone-name">${z.short}</span><span class="zone-pts">${pts}</span></span>
        <span class="slots ${Number.isFinite(z.capacity) ? `cap-${cap}` : 'cap-many'}">${slots.join('')}</span>
    </div>`;
}

const mini = (key) => dinoSvg(key, 'dino mini');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="置けない">✕</span>';
const OK = '<span class="pic-mark ok" aria-label="置ける">○</span>';
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;

const SCENES = {
    // 手から1匹を選んで置き、残りを左の人へ
    turn: () => {
        const hand = ['tri', 'stego', 'trex', 'brachio', 'para', 'tri'].slice(0, HAND_SIZE);
        const tokens = hand.map((d, i) => `<span class="token${i === 2 ? ' selected' : ' idle'}">${dinoSvg(d)}</span>`).join('');
        return `<div class="pic pic-stack"><div class="pic-hand">${tokens}</div>${caption([
            `${mini('trex')} 1匹を選んで、自分の公園に置く`,
            `残りの ${HAND_SIZE - 1}匹は、左の人へ渡す（←）`
        ])}</div>`;
    },

    // 配置ダイス「東」：川の右の囲いと川に置ける
    die: () => {
        const park = emptyPark();
        park.forest = ['tri'];
        park.trio = ['stego'];
        park.meadow = ['brachio'];
        const legal = new Map([['meadow', null], ['king', null], ['island', null], ['river', null]]);
        const board = boardHtml({ park, zoneScores: zoneScores([park], 0) }, { legal });
        return `<div class="pic pic-stack"><div class="pic-row"><span class="die-face pic-die">${faceSvg('toilet', 'die-icon')}</span>${caption([
            `ダイスが「${DIE_FACES.toilet.name}」なら`,
            '東の側の囲い（金の枠）か、川に置ける'
        ])}</div><div class="pic-park">${board}</div></div>`;
    },

    // 同じ種類の森：同じ種類だけを左から
    forest: () => `<div class="pic">${zone('forest', ['stego', 'stego', 'stego'], { pts: FOREST_POINTS[3] })}${caption([
        `${mini('stego')} ${OK} 同じ種類なら置ける`,
        `${mini('tri')} ${NG} 違う種類は置けない`,
        `3匹で <b>${FOREST_POINTS[3]}点</b>`
    ])}</div>`,

    // 違う種類の草原：違う種類だけを左から
    meadow: () => `<div class="pic">${zone('meadow', ['trex', 'tri', 'stego', 'para'], { pts: MEADOW_POINTS[4] })}${caption([
        `${mini('spino')} ${OK} まだいない種類なら置ける`,
        `${mini('tri')} ${NG} もういる種類は置けない`,
        `4匹で <b>${MEADOW_POINTS[4]}点</b>`
    ])}</div>`,

    // 恋人の草原と3匹の木
    pairs: () => `<div class="pic">${labeled(zone('love', ['tri', 'tri', 'para', 'para', 'spino'], { pts: LOVE_PAIR_POINTS * 2 }), `2組 = ${LOVE_PAIR_POINTS}+${LOVE_PAIR_POINTS}点`)}${labeled(zone('trio', ['trex', 'brachio', 'para'], { pts: TRIO_POINTS }), `ちょうど3匹で ${TRIO_POINTS}点`)}</div>`,

    // 王の座とひとりぼっちの島
    solo: () => `<div class="pic">${zone('king', ['brachio'], { pts: KING_POINTS })}${caption([
        `自分の ${mini('brachio')} 3匹、相手は2匹`,
        `→ 多く持っている人がいないので <b>${KING_POINTS}点</b>`
    ])}${zone('island', ['spino'], { pts: ISLAND_POINTS })}${caption([
        `${mini('spino')} は公園にこの1匹だけ`,
        `→ <b>${ISLAND_POINTS}点</b>（2匹目を置くと0点）`
    ])}</div>`,

    // ティラノのボーナス：ティラノがいる囲い1つごとに +1
    trex: () => `<div class="pic"><div class="pic-row">${zone('trio', ['trex', 'trex', 'tri'], { mark: 'ok' })}${zone('king', ['trex'], { mark: 'ok' })}</div>${caption([
        `${mini('trex')} がいる囲いが2つ`,
        `→ <b>+${TREX_BONUS * 2}点</b>（同じ囲いに2匹でも +${TREX_BONUS}）`
    ])}</div>`
};

export const pic = (name) => SCENES[name]();

