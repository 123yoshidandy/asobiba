/**
 * ビューから分かることを組み立てる（推理の表の自動の印と、CPU・ヒントが使う）。見えていない情報は使わない
 * 札の置き場所は、席 0〜n-1 と、事件の封筒（番号 n）。level で使う手がかりを変える
 *   facts：自分の手札・見せてもらった札・「持っていない」
 *   own  ：自分の手札と見せてもらった札だけ
 *   full ：facts に加えて、「3枚のどれかを見せた」・手札の枚数・外れた答えから、ありえない置き方を消す
 */

import { CARD_COUNT, ROOM_BASE, kindOf, cardsOfKind } from './cards.js';

const NODE_LIMIT = 1200;    // 1回の確かめで調べる節の上限（超えたら「ありうる」のまま）

export function knowledge(view, level = 'full') {
    const n = view.players.length;
    const env = n;
    const state = {
        n, env,
        sizes: view.players.map(p => p.count),
        can: Array.from({ length: CARD_COUNT }, () => Array(n + 1).fill(true)),
        clauses: [],        // { seat, cards }：seat はこのうち少なくとも1枚を持つ
        nogoods: []         // 3枚とも封筒ではない組
    };
    const set = (card, loc) => state.can[card].forEach((_, i) => { if (i !== loc) state.can[card][i] = false; });
    if (view.you !== null) {
        for (let card = 0; card < CARD_COUNT; card++) {
            if (view.hand.includes(card)) set(card, view.you);
            else state.can[card][view.you] = false;
        }
    }
    for (const e of view.events) {
        if (e.t === 'accuse') {
            if (!e.ok) state.nogoods.push([e.suspect, e.tool, ROOM_BASE + e.room]);
            continue;
        }
        const cards = [e.suspect, e.tool, ROOM_BASE + e.room];
        if (e.card !== null && e.shower !== null) set(e.card, e.shower);
        if (level === 'own') continue;
        for (const seat of e.passed) cards.forEach(card => { state.can[card][seat] = false; });
        if (level === 'full' && e.shower !== null && e.card === null && e.shower !== view.you) state.clauses.push({ seat: e.shower, cards });
    }
    if (level !== 'full') return state;
    propagate(state);
    // 見つかった置き方に出てきた「札と場所」は、ありうると分かっているので、調べ直さない
    const seen = Array.from({ length: CARD_COUNT }, () => []);
    for (let card = 0; card < CARD_COUNT; card++) {
        for (let loc = 0; loc <= n; loc++) {
            if (!state.can[card][loc] || seen[card][loc] || holder(state, card) === loc) continue;
            const world = findWorld(state, { card, loc });
            if (world === false) {
                state.can[card][loc] = false;
                propagate(state);
            } else if (world) {
                world.forEach((at, other) => { seen[other][at] = true; });
            }
        }
    }
    return state;
}

// 置き場所が1つに決まっていれば、その番号。決まっていなければ null
export function holder(state, card) {
    let found = null;
    for (let loc = 0; loc <= state.n; loc++) {
        if (!state.can[card][loc]) continue;
        if (found !== null) return null;
        found = loc;
    }
    return found;
}

// 事件の答えになりうる札
export const envelopeCandidates = (state, kind) => cardsOfKind(kind).filter(card => state.can[card][state.env]);

function propagate(state) {
    const { n, env, can, sizes } = state;
    let changed = true;
    const drop = (card, loc) => {
        if (can[card][loc]) {
            can[card][loc] = false;
            changed = true;
        }
    };
    const fix = (card, loc) => { for (let i = 0; i <= n; i++) if (i !== loc) drop(card, i); };
    while (changed) {
        changed = false;
        for (let kind = 0; kind < 3; kind++) {
            const cards = cardsOfKind(kind);
            const sure = cards.find(card => holder(state, card) === env);
            if (sure !== undefined) cards.forEach(card => { if (card !== sure) drop(card, env); });
            const open = envelopeCandidates(state, kind);
            if (open.length === 1) fix(open[0], env);
        }
        for (let seat = 0; seat < n; seat++) {
            const possible = [];
            let sure = 0;
            for (let card = 0; card < CARD_COUNT; card++) {
                if (!can[card][seat]) continue;
                possible.push(card);
                if (holder(state, card) === seat) sure++;
            }
            if (sure === sizes[seat]) possible.forEach(card => { if (holder(state, card) !== seat) drop(card, seat); });
            else if (possible.length === sizes[seat]) possible.forEach(card => fix(card, seat));
        }
        for (const { seat, cards } of state.clauses) {
            const open = cards.filter(card => can[card][seat]);
            if (open.length === 1) fix(open[0], seat);
        }
    }
}

/**
 * 手がかりに合う置き方を1つ探す。見つかれば札ごとの置き場所の配列、ないと分かれば false、打ち切ったら null
 * force：{ card, loc } を置いたと仮定する。random があれば、調べる順を混ぜる（置き方の見本を作る）
 */
export function findWorld(state, force = null, random = null) {
    const { n, env, can, sizes, clauses, nogoods } = state;
    const where = Array(CARD_COUNT).fill(-1);
    const count = Array(n).fill(0);
    const envelope = [-1, -1, -1];
    let nodes = 0;
    const allowed = (card, loc) => {
        if (!can[card][loc]) return false;
        if (loc === env) return envelope[kindOf(card)] < 0;
        return count[loc] < sizes[loc];
    };
    // 探索の節ごとに呼ぶので、札の一覧は先に作っておく
    const kinds = [0, 1, 2].map(cardsOfKind);
    const consistent = () => {
        for (let kind = 0; kind < 3; kind++) {
            if (envelope[kind] >= 0) continue;
            let left = false;
            for (const c of kinds[kind]) if (where[c] < 0 && can[c][env]) { left = true; break; }
            if (!left) return false;
        }
        for (let i = 0; i < clauses.length; i++) {
            const { seat, cards } = clauses[i];
            const room = count[seat] < sizes[seat];
            const [a, b, c] = cards;
            if (!(where[a] === seat || where[b] === seat || where[c] === seat
                || (room && ((where[a] < 0 && can[a][seat]) || (where[b] < 0 && can[b][seat]) || (where[c] < 0 && can[c][seat]))))) return false;
        }
        for (let i = 0; i < nogoods.length; i++) {
            const [a, b, c] = nogoods[i];
            if (where[a] === env && where[b] === env && where[c] === env) return false;
        }
        return true;
    };
    const put = (card, loc) => {
        where[card] = loc;
        if (loc === env) envelope[kindOf(card)] = card;
        else count[loc]++;
    };
    const take = (card, loc) => {
        where[card] = -1;
        if (loc === env) envelope[kindOf(card)] = -1;
        else count[loc]--;
    };
    const search = () => {
        if (++nodes > NODE_LIMIT) return null;
        // 置ける所がいちばん少ない札を選ぶ（一覧は、選んだ札の分だけ作る）
        let best = -1;
        let fewest = Infinity;
        for (let card = 0; card < CARD_COUNT; card++) {
            if (where[card] >= 0) continue;
            let size = 0;
            for (let loc = 0; loc <= n; loc++) if (allowed(card, loc)) size++;
            if (!size) return false;
            if (size < fewest) {
                best = card;
                fewest = size;
                if (size === 1) break;
            }
        }
        const options = [];
        if (best >= 0) for (let loc = 0; loc <= n; loc++) if (allowed(best, loc)) options.push(loc);
        if (best < 0) return count.every((c, seat) => c === sizes[seat]) && envelope.every(c => c >= 0) ? where.slice() : false;
        if (random) {
            for (let i = options.length - 1; i > 0; i--) {
                const j = Math.floor(random() * (i + 1));
                [options[i], options[j]] = [options[j], options[i]];
            }
        }
        let cut = false;
        for (const loc of options) {
            put(best, loc);
            const found = consistent() ? search() : false;
            take(best, loc);
            if (found) return found;
            if (found === null) cut = true;
            if (nodes > NODE_LIMIT) return null;
        }
        return cut ? null : false;
    };
    if (force) {
        if (!allowed(force.card, force.loc)) return false;
        put(force.card, force.loc);
        if (!consistent()) return false;
    }
    return search();
}
