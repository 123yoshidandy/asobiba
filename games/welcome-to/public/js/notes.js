/**
 * 画面に出す短い知らせを、ビューから組み立てる（DOM に依存しない）
 */

import { canRaiseEstate, bisSpots, fenceSpots, planEstates } from './sheet.js';

const TURN_HEAD = /^第\d+手：/;

// 選んで使う効果に、使える場所があるか
export function hasEffectSpot(sheet, kind) {
    if (kind === 'surveyor') return fenceSpots(sheet).length > 0;
    if (kind === 'bis') return bisSpots(sheet).length > 0;
    if (kind === 'estate') return [1, 2, 3, 4, 5, 6].some(size => canRaiseEstate(sheet, size));
    return false;
}

// いま達成できる都市計画の番号（0〜2）
export function readyPlans(plans, me) {
    return plans.map((p, k) => k).filter(k => !me.plans[k] && !me.turn.plans.includes(k) && !!planEstates(me.sheet, plans[k]));
}

// 「次へ」で失うもの。なければ ''
export function endWarning(ready, effect) {
    const lost = [];
    if (ready.length) lost.push('都市計画を達成');
    if (effect) lost.push('効果を使用');
    return lost.length ? `${lost.join('・')}せずに次へ？` : '';
}

// 見せてよい記録：この手でほかの人が書いた内容は、手が終わるまで出さない
export function publicLogs(logs, over) {
    if (over) return logs;
    let head = -1;
    logs.forEach((l, i) => { if (TURN_HEAD.test(l.text)) head = i; });
    return head < 0 ? logs.filter(l => l.head) : logs.filter((l, i) => i <= head || l.head);
}

// その人の、終わった手のうちいちばん新しい行（名前は除く）
export function lastMove(logs, name) {
    for (let i = logs.length - 1; i >= 0; i--) {
        if (logs[i].text.startsWith(`${name}：`)) return logs[i].text.slice(name.length + 1);
    }
    return '';
}

// 画面に一度出す知らせ（1人用のカード・切り直し）
export function newNotices(logs, after) {
    return logs.filter(l => l.n > after && !l.text.includes('：') && !l.text.startsWith('ゲーム終了')).map(l => l.text);
}

const estateTotal = (p) => (p.score.estateCounts ?? []).reduce((a, b) => a + b, 0);

// 点が並んだときの決め手。並んでいなければ ''
export function tieText(players, winners) {
    const best = Math.max(...players.map(p => p.score.total));
    let tied = players.filter(p => p.score.total === best);
    if (tied.length < 2) return '';
    const keys = [['完成した家並みの数', estateTotal], ...[0, 1, 2, 3, 4, 5].map(i => [`${i + 1}軒の家並みの数`, p => p.score.estateCounts?.[i] ?? 0])];
    for (const [label, key] of keys) {
        const values = tied.map(key).sort((a, b) => b - a);
        const top = tied.filter(p => key(p) === values[0]);
        if (top.length === winners.length) return top.length === tied.length ? '同点で、家並みの数も同じ' : `同点のため、${label}で決定（${values.join('対')}）`;
        tied = top;
    }
    return '同点で、家並みの数も同じ';
}
