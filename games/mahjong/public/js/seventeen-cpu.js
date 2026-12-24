/**
 * 17歩の CPU。自分のビュー（手元の34枚・ドラ表示牌・2人の捨て牌）だけで決める
 * 手作り：3面子までの組み合わせを作り、残りの形を足してテンパイを数え上げ、役と待ちを点数にする（打ち切りは数で決める）
 * - やさしい：テンパイなら何でもよい（満貫を気にしない）。捨て牌はでたらめ
 * - ふつう：満貫以上で、打点が一番高い手。捨て牌は、半分は安全な牌を選ぶ
 * - つよい：相手が持っていそうな待ちの枚数と打点で選ぶ。安全な牌から捨てる
 */

import { createRandom } from './random.js';
import { kindOf, isRed, isHonor, isDragon, isSimple, suitOf, numberOf, doraFromIndicator, toCounts, YAOCHU_KINDS } from './tiles.js';
import { handWaits, valueOf, MANGAN_BASE, HAND_SIZE } from './seventeen.js';

const TRIPLES_PER_POOL = 90;   // 3面子の組を、絞った枚の集まりごとに何組まで広げるか
const EVALUATE_PER_POOL = 120; // 同じく、点数まで数える手の数

const MELDS = [];
for (let k = 0; k < 34; k++) MELDS.push([k, k, k]);
for (let k = 0; k < 27; k++) if (k % 9 <= 6) MELDS.push([k, k + 1, k + 2]);

function viewSeed(view) {
    const me = view.players[view.you];
    let h = Math.imul(view.handNo, 2654435761) ^ Math.imul(view.you + 7, 40503) ^ Math.imul(me.discards.length + 1, 97);
    (me.pool ?? []).forEach(id => { h = Math.imul(h ^ id, 0x85EBCA6B); });
    return createRandom(h >>> 0);
}

// 見込みの良さ（点数を数える前の荒い順位付け）
function rough(kinds, dora) {
    let v = 0;
    const counts = new Map();
    const suits = new Set();
    let honors = 0;
    for (const k of kinds) {
        counts.set(k, (counts.get(k) ?? 0) + 1);
        if (k === dora) v += 3;
        if (isHonor(k)) honors++;
        else suits.add(suitOf(k));
    }
    if (suits.size === 1) v += honors ? 7 : 12;
    if (kinds.every(isSimple)) v += 2;
    counts.forEach((n, k) => { if (n >= 3) v += isDragon(k) || k === 27 ? 3 : 1; });
    return v;
}

// 上位 limit 件を残す入れ物
function keeper(limit) {
    let list = [];
    const trim = () => { list.sort((a, b) => b.score - a.score); list = list.slice(0, limit); };
    return {
        add(score, value) {
            list.push({ score, value });
            if (list.length > limit * 4) trim();
        },
        take() { trim(); return list.map(e => e.value); }
    };
}

// pool の枚数（長さ34）から作れるテンパイの13枚（種類の並び）を返す
function tenpaiShapes(counts, dora, found) {
    const c = [...counts];
    const top = keeper(EVALUATE_PER_POOL);
    const push = (kinds) => {
        const key = [...kinds].sort((a, b) => a - b).join();
        if (found.has(key)) return;
        found.add(key);
        top.add(rough(kinds, dora), kinds.slice());
    };
    const usable = MELDS.filter(m => (m[0] === m[2] ? c[m[0]] >= 3 : c[m[0]] && c[m[1]] && c[m[2]]));
    const fits = (m) => (m[0] === m[2] ? c[m[0]] >= 3 : c[m[0]] > 0 && c[m[1]] > 0 && c[m[2]] > 0);
    const use = (m, d) => { for (const k of m) c[k] -= d; };

    const triples = keeper(TRIPLES_PER_POOL);
    const picked = [];
    const dfs = (from) => {
        if (picked.length === 3) {
            const last = picked[2];
            triples.add(rough(picked.flatMap(i => usable[i]), dora), { picked: [...picked], from: last });
            return;
        }
        for (let i = from; i < usable.length; i++) {
            if (!fits(usable[i])) continue;
            use(usable[i], 1);
            picked.push(i);
            dfs(i);
            picked.pop();
            use(usable[i], -1);
        }
    };
    dfs(0);

    for (const { picked: three, from } of triples.take()) {
        const base = three.flatMap(i => usable[i]);
        three.forEach(i => use(usable[i], 1));
        const have = [];
        for (let k = 0; k < 34; k++) if (c[k]) have.push(k);
        // 4面子と1枚（単騎）
        for (let i = from; i < usable.length; i++) {
            const m = usable[i];
            if (!fits(m)) continue;
            use(m, 1);
            for (let k = 0; k < 34; k++) if (c[k]) push([...base, ...m, k]);
            use(m, -1);
        }
        // 雀頭と、もう1組の対子か搭子
        for (const p of have) {
            if (c[p] < 2) continue;
            c[p] -= 2;
            for (const a of have) {
                if (!c[a]) continue;
                if (c[a] >= 2) push([...base, p, p, a, a]);
                if (a < 27) {
                    for (const d of [1, 2]) {
                        if (a % 9 + d <= 8 && c[a + d]) push([...base, p, p, a, a + d]);
                    }
                }
            }
            c[p] += 2;
        }
        three.forEach(i => use(usable[i], -1));
    }

    // 七対子（6対子と1枚）
    const pairs = [];
    for (let k = 0; k < 34; k++) if (c[k] >= 2) pairs.push(k);
    if (pairs.length >= 6) {
        const chosen = [];
        const six = (from) => {
            if (chosen.length === 6) {
                for (let k = 0; k < 34; k++) if (c[k] && !chosen.includes(k)) push([...chosen.flatMap(p => [p, p]), k]);
                return;
            }
            for (let i = from; i < pairs.length; i++) { chosen.push(pairs[i]); six(i + 1); chosen.pop(); }
        };
        six(0);
    }
    // 国士無双
    const yao = YAOCHU_KINDS.filter(k => c[k]);
    if (yao.length === 13) push([...YAOCHU_KINDS]);
    if (yao.length >= 12) {
        for (const p of yao) {
            if (c[p] < 2) continue;
            for (const skip of yao) if (skip !== p) push([...yao.filter(k => k !== skip), p].slice(0, HAND_SIZE));
        }
    }
    return top.take();
}

// 種類の並びを、手元の牌の番号にする（赤とドラを先に使う）
function toTiles(pool, kinds) {
    const rest = [...pool].sort((a, b) => Number(isRed(b)) - Number(isRed(a)));
    return kinds.map(k => rest.splice(rest.findIndex(id => kindOf(id) === k), 1)[0]).sort((a, b) => a - b);
}

// 作れる手と、待ちごとの点数の一覧
export function candidateHands(view) {
    const me = view.players[view.you];
    const pool = me.pool;
    const counts = toCounts(pool);
    const dora = doraFromIndicator(kindOf(view.doraIndicators[0]));
    const found = new Set();
    const restricted = (ok) => counts.map((n, k) => (ok(k) ? n : 0));
    const pools = [counts, restricted(isSimple), ...[0, 1, 2].map(s => restricted(k => isHonor(k) || suitOf(k) === s))];
    const ctx = {
        seatWind: me.seatWind, roundWind: view.handNo > 4 ? 28 : 27, dealer: view.you === view.dealer,
        doraIndicators: view.doraIndicators
    };
    const list = [];
    for (const part of pools) {
        for (const kinds of tenpaiShapes(part, dora, found)) {
            const tiles = toTiles(pool, kinds);
            const waits = handWaits(tiles);
            if (!waits.length) continue;
            list.push({
                tiles,
                waits: waits.map(kind => {
                    const r = valueOf(tiles, kind, ctx);
                    return { kind, base: r?.base ?? 0, han: r?.han ?? 0, left: 4 - counts[kind] };
                })
            });
        }
    }
    return list;
}

// 手の良さ。つよいは待ちの枚数と打点、ふつうは打点だけ
function rate(hand, level, counts) {
    const gain = (w) => (w.base >= MANGAN_BASE ? Math.sqrt(w.base) : w.han >= 3 ? 8 : 0);
    if (level === 'normal') return Math.max(0, ...hand.waits.map(w => (w.base >= MANGAN_BASE ? w.base : 0)));
    const total = hand.waits.reduce((s, w) => s + w.left * gain(w), 0);
    // 当たり牌を捨てずに17枚そろわない手は、終わりにフリテンになる
    const inHand = toCounts(hand.tiles);
    const blocked = hand.waits.reduce((s, w) => s + counts[w.kind] - inHand[w.kind], 0);
    return blocked > 4 ? total * 0.4 : total;
}

export function chooseHand(view, level = 'normal') {
    const list = candidateHands(view);
    if (!list.length) return null;
    if (level === 'easy') return list[Math.floor(viewSeed(view)() * list.length)].tiles;
    const counts = toCounts(view.players[view.you].pool);
    let best = null;
    let top = -1;
    for (const hand of list) {
        const value = rate(hand, level, counts);
        if (value > top) { best = hand; top = value; }
    }
    return best.tiles;
}

// 捨てる牌の危なさ（0 は当たらないと分かる牌）
function danger(view, kind) {
    const me = view.players[view.you];
    const other = view.players[1 - view.you];
    const theirs = new Set(other.discards.map(kindOf));
    // 相手が捨てた種類はフリテン、自分が捨てて通った種類は当たらなかった
    if (theirs.has(kind) || me.discards.some(id => kindOf(id) === kind)) return 0;
    const seen = toCounts([...me.pool, ...me.hand, ...other.discards, ...view.doraIndicators])[kind];
    const dora = doraFromIndicator(kindOf(view.doraIndicators[0])) === kind ? 4 : 0;
    if (isHonor(kind)) return (seen >= 3 ? 1 : seen === 2 ? 4 : 7) + dora;
    const n = numberOf(kind);
    let base = n === 1 || n === 9 ? 5 : n === 2 || n === 8 ? 7 : 9;
    const sides = [-3, 3].filter(d => n + d >= 1 && n + d <= 9);
    const covered = sides.filter(d => theirs.has(kind + d)).length;
    if (covered && covered === sides.length) base *= 0.4;
    else if (covered) base *= 0.7;
    if (seen >= 3) base *= 0.6;
    return base + dora;
}

function chooseDiscard(view, level) {
    const me = view.players[view.you];
    const random = viewSeed(view);
    const all = view.options.discards;
    if (level === 'easy') return all[Math.floor(random() * all.length)];
    const waits = new Set(handWaits(me.hand));
    const safeFromFuriten = all.filter(id => !waits.has(kindOf(id)));
    const tiles = safeFromFuriten.length ? safeFromFuriten : all;
    if (level === 'normal' && random() < 0.5) return tiles[Math.floor(random() * tiles.length)];
    return tiles.map(id => ({ id, v: danger(view, kindOf(id)) + (isRed(id) ? 1 : 0) })).sort((a, b) => a.v - b.v || a.id - b.id)[0].id;
}

export function decideSeventeen(view, level = 'normal') {
    const o = view.options;
    if (!o) return null;
    if (o.type === 'next') return { type: 'next' };
    if (o.type === 'select') {
        const tiles = chooseHand(view, level);
        return tiles ? { type: 'select', tiles } : null;
    }
    return { type: 'discard', tile: chooseDiscard(view, level) };
}
