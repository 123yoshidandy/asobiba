/**
 * 分かれ目の調べ方（DOM に依存しない。乱数は使わない）
 * 形の点は当てにならないので、読みで勝ち負けがはっきりした手（五・止められない四・四の連続 VCF）だけを印にする
 * - 勝ちを逃した手：勝ち切る手があったのに打たなかった
 * - 負けになった手：打ったあと相手に勝ち切る手ができ、ほかに打てば防げた
 */

import { Position, findVcf, VALUE } from './ai.js';
import { sqName, COLOR_NAME } from './rules.js';

export const THRESHOLD = 100000;
const DECIDED = 1000000;
const DEPTH = 16;
const NODES = 6000;       // VCF を読む手の上限
const ALTERNATIVES = 12;  // 負けを防ぐ手を探す数

// 調べない対局（理由を返す）
export function unsupported(view) {
    const ok = !view.trio && ['standard', 'renju', 'caro'].includes(view.variant) && view.field !== 'gravity';
    return ok ? null : 'この遊び方では、分かれ目を調べません';
}

export function turningInfo(from, next) {
    const last = next.lastMove;
    if (!last || last.sq === undefined || last.sq === null) return null;
    const color = next.board[last.sq];
    if (color !== 1 && color !== 2) return null;
    return { board: [...from.board], size: from.size, color, sq: last.sq, field: from.field, renju: from.variant === 'renju', ...(from.variant === 'caro' ? { caro: true } : {}) };
}

const vcf = (pos, color) => findVcf(pos, color, DEPTH, { left: NODES });

// color が sq に打ったあと：'win'（勝ち切れる）・'loss'（相手が勝ち切れる）・'open'
export function outcome(pos, sq, color) {
    const other = 3 - color;
    if (pos.value(sq, color) >= VALUE.FIVE) return 'win';
    pos.place(sq, color);
    let result = 'open';
    if (pos.scan(other).wins.length) result = 'loss';
    else {
        const fives = pos.scan(color).wins;
        // カロでは、1手で2つの五をまとめて止められることがある
        const stop = pos.caro && fives.length >= 2 ? pos.stopper(fives, color) : -1;
        if (fives.length >= 2 && stop < 0) result = 'win';
        else if (fives.length >= 1) {
            const block = stop >= 0 ? stop : fives[0];
            if (pos.renju && other === 1 && pos.foulAt(block)) result = 'win';
            else {
                pos.place(block, other);
                if (!pos.scan(other).wins.length && vcf(pos, color)) result = 'win';
                pos.remove(block);
            }
        } else if (vcf(pos, other)) result = 'loss';
    }
    pos.remove(sq);
    return result;
}

export function judgeAt({ board, size, color, sq, field, renju, caro }) {
    const pos = new Position(board, size, { field, renju, caro });
    const { wins, threats, moves } = pos.scan(color);
    const winning = wins.length ? wins[0] : threats.length ? null : vcf(pos, color)?.[0] ?? null;
    const played = outcome(pos, sq, color);
    const mark = (best, bestScore, score) => ({ seat: color, color, played: sqName(sq, size), best: sqName(best, size), to: best, bestScore, score });
    if (winning !== null) return played === 'win' ? null : mark(winning, DECIDED, 0);
    if (played !== 'loss') return null;
    const order = [...moves].sort((a, b) => b.attack * 1.1 + b.defense - (a.attack * 1.1 + a.defense) || a.sq - b.sq).map(m => m.sq);
    const safe = [...threats, ...order.slice(0, ALTERNATIVES)].find(s => s !== sq && !(renju && color === 1 && pos.foulAt(s)) && outcome(pos, s, color) !== 'loss');
    return safe === undefined ? null : mark(safe, 0, -DECIDED);
}

export function describe(mark) {
    return { who: COLOR_NAME[mark.color], played: mark.played, best: mark.best };
}
