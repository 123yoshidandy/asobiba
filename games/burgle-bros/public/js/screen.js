/**
 * 画面の判定（押せない理由・知らせに残す行・負けの原因・二度押し）。DOM に依存しない
 */

import { MAX_DICE } from './data.js';
import { tileAt, known, peekTargets, peekCost, canUp, canDown, canRoof, canAddDie, canCrack, canHack, juiceTargets, canSpot, topFloor } from './rules.js';

const NEWS_MAX = 4;
// 見つかった・警報・金庫。見逃すと困る行
const ALERT = /隠密 残り|洗面所に隠れた|捕まった|透明スーツ|警報が鳴った|金庫が開いた/;

// 画面が切り替わった直後の、指やマウスの click は無視する（キーボードの click は detail が 0 なので通す）
export const ignoreTap = (detail, now, until) => detail > 0 && now < until;

// 手番の人がそのアクションを使えない理由。使えるなら null
export function actionReason(v, seat, act) {
    const p = v.players[seat];
    const fl = v.floors[p.floor];
    const inSafe = known(v, p.floor, p.cell, 'safe');
    switch (act) {
        case 'peek':
            if (!peekTargets(v, seat).length) return 'のぞける部屋がありません（となりのまだめくっていない部屋をのぞけます）';
            return peekCost(v, seat) > v.actionsLeft ? 'アクションが足りません' : null;
        case 'addDie':
            if (canAddDie(v, seat)) return null;
            if (!inSafe) return 'ダイスは、めくった金庫室にいるときに足せます';
            if (fl.safe.cracked) return 'この階の金庫はもう開いています';
            if (fl.safe.dice >= MAX_DICE) return `ダイスは${MAX_DICE}個までです`;
            return 'ダイスを足すにはアクションが2つ要ります';
        case 'crack':
            if (canCrack(v, seat)) return null;
            if (!inSafe) return '解錠は、めくった金庫室にいるときにできます';
            if (fl.safe.cracked) return 'この階の金庫はもう開いています';
            return '先に「ダイス」を足します（アクション2つ）';
        case 'stairs':
            if (canUp(v, seat) || canDown(v, seat) || canRoof(v, seat)) return null;
            if (p.floor === topFloor(v) && tileAt(v, p.floor, p.cell).revealed && tileAt(v, p.floor, p.cell).type === 'stairs') return '屋上へは、すべての金庫を開けてから出られます';
            return '階段の部屋か、下の階の階段の真上で使えます';
        case 'more':
            return canHack(v, seat) || juiceTargets(v, seat).length || canSpot(v, seat) ? null : 'ここで使えるハックや得意はありません';
        default:
            return null;
    }
}

// 知らせに出す行：前の自分の手番からの大事な行を残し、残りは新しい順に足す。並びは起きた順
export function newsLines(logs, from) {
    const pool = logs.filter(l => l.n > from && !/の番$/.test(l.text));
    const alerts = pool.filter(l => ALERT.test(l.text)).slice(-(NEWS_MAX - 1));
    const rest = pool.filter(l => !ALERT.test(l.text)).slice(-(NEWS_MAX - alerts.length));
    return [...alerts, ...rest].sort((a, b) => a.n - b.n);
}

// 捕まった原因の行
export function caughtCause(logs) {
    return [...logs].reverse().find(l => l.text.includes('隠れきれずに捕まった'))?.text ?? '';
}
