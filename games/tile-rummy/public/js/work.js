/**
 * 自分の番に、場を組み替える作業中の状態（画面だけで使う。確定するまで、ゲームには伝わらない）
 * table：作業中の場（タイルの並びの配列）、hand：作業中の手札
 * 手札のタイルは場へ出せる。場へ出したタイルは、手札へ戻せる。もとから場にあったタイルは、手札には戻せない
 * 組になる並びなら、自動で並べ直す（arrangeSet）。組にならない並びは、足した順のまま置く
 */

import { arrangeSet, analyzeSet, sortTiles, setKey, isJoker, colorOf, numberOf, COLOR_NAMES } from './game.js';

export function createWork(view) {
    return {
        table: view.table.map(set => [...set]),
        hand: [...view.hand],
        fixed: new Set(view.table.flat())   // もとから場にあったタイル
    };
}

export const cloneWork = (work) => ({ table: work.table.map(set => [...set]), hand: [...work.hand], fixed: work.fixed });

export function isChanged(work, view) {
    return work.hand.length !== view.hand.length
        || work.table.length !== view.table.length
        || work.table.some((set, i) => setKey(set) !== setKey(view.table[i]));
}

const tidy = (set) => arrangeSet(set) ?? set;

// 組にならない理由（どの組かが分かる短い文）。組になるなら null
export function setProblem(set) {
    if (arrangeSet(set)) return null;
    if (set.length < 3) return `${set.length}枚だけの組があります（3枚から）`;
    const plain = set.filter(t => !isJoker(t));
    const numbers = plain.map(numberOf);
    const colors = plain.map(colorOf);
    if (new Set(numbers).size === 1) {
        const twice = colors.find((c, i) => colors.indexOf(c) !== i);
        return twice ? `${numbers[0]}の組：${COLOR_NAMES[twice]}が2枚あります` : `${numbers[0]}の組：4枚までです`;
    }
    if (new Set(colors).size === 1) {
        const name = COLOR_NAMES[colors[0]];
        const twice = numbers.find((n, i) => numbers.indexOf(n) !== i);
        if (twice !== undefined) return `${name}の組：${twice}が2枚あります`;
        const sorted = [...numbers].sort((a, b) => a - b);
        for (let n = sorted[0]; n < sorted.at(-1); n++) if (!sorted.includes(n)) return `${name}の組：${n}が抜けています`;
    }
    return '色も数字もそろわない組があります';
}

/**
 * tiles を、target に動かす。target：{ set: 場の組の番号 } か { newSet: true } か { hand: true }
 * 返す値：{ ok: true } か { ok: false, error }
 */
export function moveTiles(work, tiles, target) {
    const moving = new Set(tiles);
    if (target.hand) {
        const stuck = tiles.find(t => work.fixed.has(t));
        if (stuck) return { ok: false, error: 'もとから場にあったタイルは、手札に戻せません' };
    }
    const inTable = (t) => work.table.some(set => set.includes(t));
    const sources = tiles.filter(t => work.hand.includes(t) || inTable(t));
    if (sources.length !== tiles.length) return { ok: false, error: 'そのタイルは動かせません' };
    if (target.set !== undefined && !work.table[target.set]) return { ok: false, error: 'その組はありません' };
    work.hand = work.hand.filter(t => !moving.has(t));
    work.table = work.table.map(set => set.filter(t => !moving.has(t)));
    if (target.hand) {
        work.hand = sortTiles([...work.hand, ...tiles]);
    } else if (target.newSet) {
        work.table.push(tidy([...tiles]));
    } else {
        work.table[target.set] = tidy([...work.table[target.set], ...tiles]);
    }
    work.table = work.table.filter(set => set.length > 0).map(tidy);
    return { ok: true };
}

// 組になっている組の数字（ジョーカーの数字を見せるため）。組になっていなければ null
export const valuesOf = (set) => analyzeSet(arrangeSet(set) ?? set)?.values ?? null;

// 最初の出しの合計：手札だけで作った組になっている組の数字の合計
export function freshPoints(work) {
    return work.table.reduce((sum, set) => {
        if (set.some(t => work.fixed.has(t))) return sum;
        return sum + (analyzeSet(set)?.points ?? 0);
    }, 0);
}
