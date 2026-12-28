/**
 * 画面に出す短い理由（書けない欄を押したとき・ヒント）。画面にはよらない
 */

import { UPPER, faceOf, pointsFor, sheetsOf, nextInOrder, nameOf, isMaxiSheet, bonusAtOf } from './game.js';

// 3列の view から、column の列だけを見た view を作る（1列ならそのまま）
export function columnView(view, column) {
    if (!view?.columnOptions) return view;
    return {
        ...view,
        options: view.columnOptions[column],
        joker: view.jokers[column],
        players: view.players.map(p => ({ ...p, scores: sheetsOf(p)[column] }))
    };
}

// view の人が category の欄に書けない理由。書けるときと、自分の番でないときは null
export function blockedReason(view, category) {
    if (!view || view.phase !== 'play' || view.turn !== view.you || view.options[category]) return null;
    const scores = view.players[view.you].scores;
    if (scores[category] !== null) return 'その欄は記入済みです';
    const next = view.inOrder ? nextInOrder(scores) : null;
    if (next && next !== category) return `上から順：先に「${nameOf(next, view.maxi)}」を埋めます`;
    if (!view.rolled) return '先に「振る」を押してください';
    if (!view.joker) return 'その欄には書けません';
    const upper = UPPER[view.dice[0] - 1];
    return view.options[upper]
        ? `ジョーカー：上段の「${nameOf(upper)}」に書きます`
        : 'ジョーカー：下段の空いている欄に書きます';
}

// ヒントの手（command）をすすめる理由。scores はその人の得点表。言えることがなければ ''
// sheets は列ごとの得点表（3列の遊び方で、上段ボーナスがまだの列を見分ける）
export function hintReason(scores, dice, command, inOrder = false, sheets = [scores]) {
    if (command.type === 'score') {
        // 上から順は、書く欄を選べない（3列の列選びは、理由を添えない）
        if (inOrder) return pointsFor(scores, dice, command.category).bonus > 0 ? 'ヤッツィーボーナスが入る' : '';
        return scoreReason(scores, dice, command.category);
    }
    const kept = dice.filter((d, i) => d > 0 && command.keep?.[i]);
    return dice.every(d => d > 0) ? keepReason(scores, kept, sheets) : '';
}

function scoreReason(scores, dice, category) {
    const { points, bonus } = pointsFor(scores, dice, category);
    if (bonus > 0) return 'ヤッツィーボーナスが入る';
    if (points === 0) return '捨てるならここ';
    if (UPPER.includes(category)) {
        const upper = UPPER.reduce((s, c) => s + (scores[c] ?? 0), 0);
        const maxi = isMaxiSheet(scores);
        return upper < bonusAtOf(maxi) && points >= (maxi ? 4 : 3) * faceOf(category) ? '上段ボーナスに近づく' : 'ほかに書くより損が少ない';
    }
    if (category === 'chance') return '高い合計を点にする';
    if (['threeKind', 'fourKind', 'fiveKind', 'onePair', 'twoPairs'].includes(category)) return '合計が点になる';
    return '役がそろっている';
}

// face の欄が空いていて、上段ボーナスをまだ取っていない得点表があるか
function bonusAhead(sheets, face) {
    const category = UPPER[face - 1];
    return sheets.some(s => s[category] === null
        && UPPER.reduce((sum, c) => sum + (s[c] ?? 0), 0) < bonusAtOf(isMaxiSheet(s)));
}

function keepReason(scores, kept, sheets) {
    if (kept.length === 0) return '全部振り直して役を狙う';
    const open = (c) => scores[c] === null;
    const faces = [...new Set(kept)];
    if (faces.length === kept.length && kept.length >= 3 && Math.max(...kept) - Math.min(...kept) <= 4
        && (open('smallStraight') || open('largeStraight'))) return 'ストレートを狙う';
    if (faces.length === 1 && kept.length >= 2) {
        if (open('yahtzee') && kept.length >= 3) return 'ヤッツィーを狙う';
        return bonusAhead(sheets, faces[0]) ? '上段ボーナスに近づく' : '同じ目を集める';
    }
    if (faces.length === 2 && kept.length >= 4 && open('fullHouse')) return 'フルハウスを狙う';
    if (kept.every(d => d >= 4)) return '高い目を残す';
    return '';
}
