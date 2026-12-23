/**
 * 画面に出す短い知らせを、ビューから組み立てる（DOM に依存しない）
 */

import {
    BOARD, nextInn, SPACE_TYPES, PANORAMAS, ENCOUNTERS, encounterKind, springValue, TRAVELERS, dishOf
} from './data.js';

// 自分が受けた効果（events のうち、自分の席のものだけ）。なければ ''
export function ownEffectText(events, seat, traveler) {
    if (seat === null || seat === undefined) return '';
    const parts = [];
    events.filter(e => e.seat === seat).forEach(e => {
        if (e.type === 'encounter') {
            const found = ENCOUNTERS[encounterKind(e.card)];
            parts.push(`${found.name}に出会った：${found.text}${traveler === 'umegae' ? '（大道芸人で＋1点・1文）' : ''}`);
        } else if (e.type === 'spring') {
            parts.push(`温泉：＋${springValue(e.card) + (traveler === 'mitsukuni' ? 1 : 0)}点`);
        } else if (e.type === 'coins') {
            parts.push(`畑：＋${e.amount}文`);
        } else if (e.type === 'panorama') {
            parts.push(`${PANORAMAS[e.kind].name}の景色${e.value}：＋${e.value}点`);
        } else if (e.type === 'souvenir') {
            parts.push(`土産：＋${e.points}点`);
        }
    });
    return parts.join('／');
}

// 自分の最後の操作より後の記録（なければ直近の行）。新しい行が下
export function recentLogs(logs, name, limit) {
    let from = 0;
    for (let i = logs.length - 1; i >= 0; i--) {
        if (logs[i].startsWith(`${name}が`) || logs[i].startsWith(`${name}は`)) {
            from = i + 1;
            break;
        }
    }
    const after = logs.slice(from);
    return (after.length ? after : logs).slice(-limit);
}

// 自分が動かす番に、pos へ進めない理由。分からなければ ''
export function stopReason(view, pos) {
    const token = view.tokens[view.mover];
    if (!token || !BOARD[pos] || view.moves.includes(pos)) return '';
    if (pos <= token.pos) return '道は前にしか進めません';
    if (pos > nextInn(token.pos)) return '宿場は追い越せません';
    if (view.tokens.filter(t => t.pos === pos).length >= view.capacity[pos]) return 'このマスは埋まっています';
    if (token.player === null) return '';
    const player = view.players[token.player];
    const { type } = BOARD[pos];
    if ((type === 'village' || type === 'temple') && player.coins < 1) return `お金がないので、${SPACE_TYPES[type].name}には止まれません`;
    if (PANORAMAS[type] && player.panoramas[type] >= PANORAMAS[type].size) return `${PANORAMAS[type].name}の景色は完成しています`;
    return '';
}

// 宿場で、その食事を選べない理由
export function mealReason(player, card, price) {
    if (player.meals.some(c => dishOf(c) === dishOf(card))) return 'この料理はもう食べました';
    const traveler = TRAVELERS[player.traveler]?.name;
    return player.coins < price ? `お金が足りません（${price}文）` : `${traveler ?? 'この旅人'}は、この料理を選べません`;
}

// 寺の寄付の文数（終局の表の下に出す）。neutral は2人のときの中立の旅人
export function donationText(players, neutral) {
    const list = players.map(p => `${p.name} ${p.donations}文`);
    if (neutral !== null && neutral !== undefined) list.push(`中立 ${neutral}文`);
    return `寺の寄付：${list.join('・')}`;
}

// 点が並んだときの決め手。並んでいなければ ''
export function tieText(players, winners) {
    const best = Math.max(...players.map(p => p.score));
    const top = players.filter(p => p.score === best);
    if (top.length < 2) return '';
    if (winners.length === top.length) return `${best}点で並び、称号の数も同じ`;
    const counts = [...top].sort((a, b) => b.achievements.length - a.achievements.length).map(p => p.achievements.length);
    return `${best}点で並んだため、称号の数で決定（${counts.join('対')}）`;
}
