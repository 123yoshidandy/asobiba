/**
 * 終局のあとにコピーする棋譜（打った点の並び。列は左から A〜、行は下から 1〜。15路の真ん中は H8）。画面と保存に触れない
 */

import { sqName, BLACK, WHITE } from './rules.js';

const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
// 打った点を順に書くだけで対局を表せる遊び方（消える石・特別な手・秩序と混沌は出さない）
const VARIANT_NAMES = { standard: '', renju: '連珠', caro: 'カロ', misere: '逆ルール' };

export const canExport = (view) => Boolean(view?.over && view.result && view.history.length
    && Object.hasOwn(VARIANT_NAMES, view.variant) && view.field === 'plain' && !view.trio);

// level は CPU の強さの id（分からなければ省く）。出せない対局は null
export function recordText(view, { level = null } = {}) {
    if (!canExport(view)) return null;
    const player = (color) => {
        const side = view.colors.indexOf(color);
        if (view.players[side].isCPU) return `CPU${LEVEL_NAMES[level] ? `（${LEVEL_NAMES[level]}）` : ''}`;
        return view.coop ? 'ふたり（協力）' : 'プレイヤー';
    };
    const color = (c) => (c === BLACK ? '黒' : '白');
    const moves = view.history.map((sq, i) => `${i + 1}.${sqName(sq, view.size)}${view.swapAt === i + 1 ? '（ここで色を入れ替え）' : ''}`);
    const lines = [];
    for (let i = 0; i < moves.length; i += 10) lines.push(moves.slice(i, i + 10).join(' '));
    const name = VARIANT_NAMES[view.variant];
    return [
        `五目並べ ${view.size}路${name ? `（${name}）` : ''}`,
        `黒：${player(BLACK)}`,
        `白：${player(WHITE)}`,
        `結果：${view.result.winner === null ? '引き分け' : `${color(view.result.color)}の勝ち`}`,
        '',
        ...lines,
        ''
    ].join('\n');
}
