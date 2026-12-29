/**
 * つよいの読み（ワイルドなしだけ）：見えていない札を何度も配り直し、出し方の候補ごとに、局の終わりまで打って比べる。
 * ほかの人の本当の手札は使わない。回数で打ち切る。
 * 読みの中の手札は、先に組（単騎・ペア・3枚と翼・順子・連続ペア・飛行機・爆弾・ロケット）に分けておき、組を単位にして打つ。
 * 数字は 0〜12 が 3〜2、13・14 がジョーカー
 */

import { DECK, rankOf } from './game.js';

const SINGLE = 1;
const PAIR = 2;
const TRIPLE = 3;
const STRAIGHT = 4;
const PAIRS = 5;
const PLANE = 6;
const BOMB = 7;
const ROCKET = 8;
const KIND = { single: SINGLE, pair: PAIR, triple: TRIPLE, triple1: TRIPLE, triple2: TRIPLE, straight: STRAIGHT, pairs: PAIRS, plane: PLANE, plane1: PLANE, plane2: PLANE, bomb: BOMB, rocket: ROCKET };
const TOP = 11; // 順子などに入れられる、いちばん上の数字（A）

// 組：type と len（順子・連続ペア・飛行機の長さ）、wing（翼の1組の枚数。0〜2）、key（比べる数字）、ranks（使う札の数字）
const group = (type, key, ranks, len = 1, wing = 0) => ({ type, key, ranks, len, wing });

// 数字ごとの枚数 c（15個）を、組に分ける
export function split(c) {
    c = c.slice();
    const groups = [];
    const use = (ranks) => { for (const r of ranks) c[r]--; return ranks; };
    if (c[13] && c[14]) groups.push(group(ROCKET, 14, use([13, 14])));
    for (let r = 0; r < 13; r++) if (c[r] === 4) groups.push(group(BOMB, r, use([r, r, r, r])));
    for (let r = 0; r <= TOP; r++) {
        let end = r;
        while (end <= TOP && c[end] === 3) end++;
        const len = end - r;
        if (len < 2) continue;
        const ranks = [];
        for (let k = r; k < end; k++) ranks.push(k, k, k);
        groups.push(group(PLANE, r, use(ranks), len));
    }
    // 順子：ばらの札を3枚以上使う5枚から始めて、ばらの札で伸ばす
    for (let r = 0; r <= TOP - 4; r++) {
        let lone = 0;
        let k = r;
        for (; k < r + 5 && c[k] > 0; k++) if (c[k] === 1) lone++;
        if (k < r + 5 || lone < 3) continue;
        while (k <= TOP && c[k] === 1) k++;
        const ranks = [];
        for (let i = r; i < k; i++) ranks.push(i);
        groups.push(group(STRAIGHT, r, use(ranks), ranks.length));
    }
    for (let r = 0; r <= TOP; r++) {
        let end = r;
        while (end <= TOP && c[end] === 2) end++;
        const len = end - r;
        if (len < 3) continue;
        const ranks = [];
        for (let k = r; k < end; k++) ranks.push(k, k);
        groups.push(group(PAIRS, r, use(ranks), len));
    }
    for (let r = 0; r < 15; r++) {
        if (!c[r]) continue;
        const n = c[r];
        groups.push(group(n, r, use(Array(n).fill(r))));
    }
    // 3枚と飛行機に、弱い単騎かペアを翼として付ける
    for (const g of groups) {
        if (g.type !== TRIPLE && g.type !== PLANE) continue;
        for (const [type, wing] of [[SINGLE, 1], [PAIR, 2]]) {
            const wings = groups.filter(w => !w.used && w.type === type && w.key < TOP).slice(0, g.len);
            if (wings.length < g.len) continue;
            for (const w of wings) { w.used = true; g.ranks = [...g.ranks, ...w.ranks]; }
            g.wing = wing;
            break;
        }
    }
    return groups.filter(g => !g.used);
}

const fits = (g, f) => (g.type === ROCKET ? true : g.type === BOMB ? f.type !== ROCKET && (f.type !== BOMB || g.key > f.key)
    : g.type === f.type && g.len === f.len && g.wing === f.wing && g.key > f.key);

// 手番の人の打ち方。出す組の位置を返す（パスは -1）
function policy(s, random, options) {
    const seat = s.turn;
    const groups = s.groups[seat];
    const enemyMin = seat === s.landlord ? Math.min(s.counts[(seat + 1) % 3], s.counts[(seat + 2) % 3]) : s.counts[s.landlord];
    const f = s.field;
    if (!f) {
        if (groups.length === 1) return 0;
        let best = -1;
        let score = Infinity;
        for (let i = 0; i < groups.length; i++) {
            const g = groups[i];
            let value = g.key - g.ranks.length * options.many + random() * options.noise;
            if (g.type >= BOMB) value += 100;
            // 相手が残り1枚なら単騎、2枚ならペアで始めない（出すなら強いものから）
            if ((enemyMin === 1 && g.type === SINGLE) || (enemyMin === 2 && g.type === PAIR)) value = 60 - g.key;
            if (value < score) { score = value; best = i; }
        }
        // 味方が残り1枚なら、いちばん弱い単騎を出して上がらせる
        if (seat !== s.landlord && s.counts[3 - seat - s.landlord] === 1) {
            let low = -1;
            for (let i = 0; i < groups.length; i++) if (groups[i].type === SINGLE && (low < 0 || groups[i].key < groups[low].key)) low = i;
            if (low >= 0 && groups[low].key < 9) return low;
        }
        return best;
    }
    const mate = seat !== s.landlord && s.owner !== s.landlord;
    let best = -1;
    let bomb = -1;
    for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        if (!fits(g, f)) continue;
        if (g.type >= BOMB && f.type !== g.type) { if (bomb < 0 || g.key < groups[bomb].key) bomb = i; }
        else if (best < 0 || g.key < groups[best].key) best = i;
    }
    // 農民は、味方の場には、上がれるときだけ出す
    if (mate) return groups.length === 1 && (best === 0 || bomb === 0) ? 0 : -1;
    if (best < 0 && (f.type === SINGLE || f.type === PAIR)) best = breakUp(s, f, enemyMin);
    if (best >= 0) {
        // 手札が多いうちは、2 とジョーカーを出し惜しむ
        if (groups[best].key >= 12 && enemyMin > 4 && groups.length > 3 && random() < options.hold) return -1;
        return best;
    }
    if (bomb >= 0 && (enemyMin <= options.bombAt || groups.length <= 2)) return bomb;
    return -1;
}

// 単騎・ペアに返すために、ペアや3枚を崩す。崩したら、新しい組の位置を返す
function breakUp(s, f, enemyMin) {
    const groups = s.groups[s.turn];
    const need = f.type === SINGLE ? 1 : 2;
    let at = -1;
    for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        if (g.type > TRIPLE || g.type <= need || g.key <= f.key) continue;
        if (at < 0 || g.key < groups[at].key) at = i;
    }
    // 強い札か、相手が上がりそうなときだけ崩す
    if (at < 0 || (groups[at].key < 11 && enemyMin > 3)) return -1;
    const g = groups[at];
    const used = Array(need).fill(g.key);
    const rest = g.ranks.slice();
    for (const r of used) rest.splice(rest.indexOf(r), 1);
    const left = Array(15).fill(0);
    for (const r of rest) left[r]++;
    const others = [];
    for (let r = 0; r < 15; r++) if (left[r]) others.push(group(left[r], r, Array(left[r]).fill(r)));
    groups.splice(at, 1, group(need, g.key, used), ...others);
    return at;
}

// 出して（null はパス）、次の番へ
function act(s, g) {
    const seat = s.turn;
    if (g) {
        s.counts[seat] -= g.ranks.length;
        if (g.type >= BOMB) s.bombs++;
        s.field = g;
        s.owner = seat;
        s.passes = 0;
        if (!s.counts[seat]) { s.out = seat; return; }
    } else if (++s.passes >= 2) {
        s.field = null;
        s.passes = 0;
        s.turn = s.owner;
        return;
    }
    s.turn = (seat + 1) % 3;
}

function shuffle(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

const countsOf = (ranks) => {
    const c = Array(15).fill(0);
    for (const r of ranks) c[r]++;
    return c;
};

/**
 * candidates：出し方（legalPlays の要素）か null（パス）。勝ちの値打ちの平均に priors を足した値がいちばん高い候補の位置を返す。
 * 回数の first の割合を全部の候補に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, candidates, priors, random, options) {
    const me = view.you;
    const seen = new Set([...view.hand, ...view.played]);
    // 地主札のうち、まだ出ていない札は、地主が持っている
    const held = me === view.landlord ? [] : view.bottom.filter(c => !view.played.includes(c));
    held.forEach(c => seen.add(c));
    const unseen = DECK.filter(c => !seen.has(c)).map(rankOf);
    const known = held.map(rankOf);
    const mine = view.hand.map(rankOf);
    const field = view.field ? { type: KIND[view.field.kind], key: view.field.key, len: view.field.len, wing: view.field.kind.endsWith('1') ? 1 : view.field.kind.endsWith('2') ? 2 : 0 } : null;
    const moves = candidates.map(play => {
        if (!play) return null;
        const ranks = play.cards.map(rankOf);
        return { type: KIND[play.kind], key: play.key, len: play.len, wing: play.kind.endsWith('1') ? 1 : play.kind.endsWith('2') ? 2 : 0, ranks };
    });
    // 出したあとの自分の組
    const rests = moves.map(move => {
        const c = countsOf(mine);
        if (move) for (const r of move.ranks) c[r]--;
        return split(c);
    });

    let alive = moves.map((_, m) => m);
    const first = Math.max(1, Math.ceil(options.rollouts * options.first / moves.length));
    const keepers = Math.min(options.keepers, moves.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = moves.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * priors[b] - total[a] - n * priors[a]);
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const pool = shuffle([...unseen], random);
        let at = 0;
        const others = view.players.map((p, seat) => {
            if (seat === me) return null;
            const extra = seat === view.landlord ? known : [];
            return split(countsOf([...extra, ...pool.slice(at, at += p.count - extra.length)]));
        });
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                groups: others.map((g, seat) => (seat === me ? rests[m] : g).slice()), counts: view.players.map(p => p.count),
                landlord: view.landlord, turn: me, owner: view.field?.seat ?? me, field, passes: view.passes, bombs: 0, out: -1
            };
            act(s, moves[m]);
            for (let i = 0; i < 300 && s.out < 0; i++) {
                const groups = s.groups[s.turn];
                const pick = policy(s, rng, options);
                if (pick < 0) act(s, null);
                else {
                    const g = groups[pick];
                    groups.splice(pick, 1);
                    act(s, g);
                }
            }
            const won = s.out === me || (me !== view.landlord && s.out >= 0 && s.out !== view.landlord);
            total[m] += (won ? 1 : -1) * (1 + s.bombs * options.double);
        }
    }
    return ranked(worlds)[0];
}
