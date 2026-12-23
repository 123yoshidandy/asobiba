/**
 * 画面の決め方のうち、DOM に依存しないもの
 */

import Game from './game.js';

export const TAP_GUARD_MS = 450; // 画面が切り替わった直後は、指やマウスの二度押しを受け付けない

// キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
export const isEarlyTap = (detail, now, until) => detail > 0 && now < until;

// いちばん新しい怪物の番の行（標的・防御に答えたあとの行も含む）。新しい行がその中になければ null
export function monsterSummary(logs, since) {
    let start = logs.length - 1;
    while (start >= 0 && !(logs[start].head && logs[start].text.startsWith('怪物の番'))) start--;
    if (start < 0) return null;
    const lines = [logs[start]];
    for (const line of logs.slice(start + 1)) {
        if (line.head && line.text.endsWith('の手番')) break;
        lines.push(line);
    }
    return lines.some(line => line.n > since) ? lines : null;
}

// 仲間の直近の行動。mine は自分が動かす英雄の名前、others は仲間の名前
export function allyLines(logs, mine, others, max = 2) {
    const by = (names) => (line) => !line.head && names.some(name => line.text.startsWith(`${name}が`));
    const isMine = by(mine);
    const isOther = by(others);
    let from = logs.length;
    while (from > 0 && !isMine(logs[from - 1])) from--;
    return logs.slice(from).filter(isOther).slice(-max).map(line => line.text);
}

// 押せないアクションの理由
export function actReason(act, { mine, prompt, actionsLeft, hasItems, taskDone, courier }) {
    if (!mine) return prompt ? '怪物の番の答えを待っています' : '今はあなたの番ではありません';
    if (act === 'perk') return '特典を持っていません';
    if (actionsLeft <= 0) return 'アクションが残っていません';
    switch (act) {
        case 'pickup': return '拾えるアイテムがありません';
        case 'guide': return '同じ地点か隣の地点に村人がいません';
        case 'share': return '同じ地点にほかの英雄がいません';
        case 'advance': return hasItems ? '目的を進められる地点にいません' : 'アイテムを持っていません';
        case 'defeat':
            if (!taskDone) return '先に怪物の目的を果たします';
            return hasItems ? '目的を果たした怪物のいる地点にいません' : 'アイテムを持っていません';
        case 'special': return courier ? 'ほかの英雄が別の地点にいません' : 'この英雄には特殊なアクションがありません';
        default: return '今はできません';
    }
}

// 選んだアイテムで前進・退治ができない理由。できれば null（判定はルールと同じ）
export function useError(view, seat, kind, monsterIndex, items) {
    if (!items.length) return 'アイテムを選んでください';
    const rules = Object.assign(Object.create(Game.prototype), { players: view.players, monsters: view.monsters, bonusUsed: view.bonusUsed });
    return kind === 'defeat' ? rules.defeatError(seat, monsterIndex, items) : rules.advanceError(seat, monsterIndex, items);
}
