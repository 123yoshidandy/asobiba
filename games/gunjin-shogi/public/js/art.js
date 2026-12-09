/**
 * 駒の絵（自前の SVG）
 * - 自分の駒：先が上を向いた五角形（将棋の駒の向き）。明るい地に、太い実線の枠。駒の名前が見える
 * - 相手の駒：先が下を向いた五角形。暗い地に、破線の枠。種類は「？」（終局のあとは名前が見える）
 *   色だけでなく、向き・枠の線・地の明るさ・「？」で区別する
 * - 動いた駒は、駒の下に点を付ける（1つ：動いた、2つ：2マス以上動いた、3つ：3マス以上動いた）。相手の目にも見える情報
 */

import { TYPES } from './rules.js';

const MINE = 'M20 2 L36 11 L37 44 L3 44 L4 11 Z';
const FOE = 'M20 44 L36 35 L37 2 L3 2 L4 35 Z';

// 名前を縦に並べる（2文字は大きく、3文字は小さく）
function nameText(name, top) {
    const chars = [...name];
    const size = chars.length >= 3 ? 11.5 : 16.5;
    const gap = chars.length >= 3 ? 10.2 : 15;
    const start = top + (chars.length >= 3 ? 5 : 8);
    return chars.map((ch, i) => `<text class="piece-char" x="20" y="${start + gap * i}" font-size="${size}" text-anchor="middle" dominant-baseline="central">${ch}</text>`).join('');
}

/**
 * 駒の SVG。type が null なら、種類の見えない駒
 * options: { mine: 自分の駒か, moved, reach, cls }
 */
export function pieceSvg(type, { mine = true, moved = false, reach = 0, cls = '' } = {}) {
    const known = type && TYPES[type];
    const dots = mine ? 0 : (reach >= 3 ? 3 : reach === 2 ? 2 : moved ? 1 : 0);
    const marks = Array.from({ length: dots }, (_, i) => `<circle class="piece-dot" cx="${20 + (i - (dots - 1) / 2) * 6.5}" cy="${mine ? 40 : 31}" r="2"/>`).join('');
    const label = known ? TYPES[type].name : '相手の駒';
    return `<svg class="piece ${mine ? 'mine' : 'foe'} ${known ? type : 'hidden'} ${cls}" viewBox="0 0 40 46" role="img" aria-label="${label}">
        <path class="face" d="${mine ? MINE : FOE}"/>
        ${known ? nameText(TYPES[type].name, mine ? 13 : 4) : '<text class="piece-char hid" x="20" y="18" font-size="17" text-anchor="middle" dominant-baseline="central">？</text>'}
        ${marks}
    </svg>`;
}

// 参考の図：動き方（遊び方の図で使う）。
export const MOVE_NOTE = {
    step: '縦横に1マス',
    rider: '縦横に2マスまで（飛び越せない）',
    tank: '前へ2マスまで、横と後ろへ1マス',
    flyer: '縦横に4マスまで（飛び越せる）',
    none: '動かない'
};
