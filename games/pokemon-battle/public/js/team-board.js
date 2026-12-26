/**
 * 編成の画面の小さな盤：並び順が、開始の段のどこに立つかを見せる
 * 後手の席は盤を180度回して描くので、自分の画面ではどちらの席でも同じ見え方になる
 */

import { W, SPECIES, TYPES, startCell } from './data.js';

const typeBg = (types) => {
    const [a, b = a] = types.map(t => TYPES[t].color);
    return `background:linear-gradient(135deg, ${a} 0 50%, ${b} 50% 100%)`;
};

// moving：入れ替える1匹目の番号（選んでいなければ null）。fixed：見るだけの盤（押せない）
export function boardHtml(team, moving = null, fixed = false) {
    return team.map((t, i) => {
        const { x } = startCell(0, i);
        const sp = SPECIES[t.id];
        const label = `aria-label="${i + 1}番目 ${sp.name}（開始の段の左から${x + 1}列目・${W}列中）"`;
        const face = `<span class="avatar small" style="${typeBg(sp.types)}">${sp.short}</span>`;
        if (fixed) return `<span class="tb-cell fixed" role="img" style="grid-column:${x + 1}" ${label}>${face}</span>`;
        return `<button type="button" class="tb-cell${moving === i ? ' on' : ''}" data-pos="${i}" style="grid-column:${x + 1}" aria-pressed="${moving === i}"
            ${label}>${face}</button>`;
    }).join('');
}

export const boardNote = (team, moving = null) => (moving === null
    ? '開始の位置（自分の段の左から順）。2匹を順に押すと入れ替わります'
    : `${SPECIES[team[moving].id].name}と入れ替える相手を押してください（もう一度押すと、やめる）`);

// a 番目と b 番目を入れ替えた、新しい並び
export function swapOrder(team, a, b) {
    const next = [...team];
    [next[a], next[b]] = [team[b], team[a]];
    return next;
}
