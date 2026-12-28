/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 手は「だれに、どの数字をたずねるか」の1つだけ。見えている手がかりは、全員がたずねた記録（asks）と、出されたブック
 * - 「A が 7 をたずねた」なら、そのとき A は 7 を持っている。「B に 7 をたずねて、持っていなかった」なら、B は 7 を持っていない
 *   （そのあと山札から引いて持つことはあるが、記録からは分からない）。もらった・取られた札も、同じ記録から追える
 *
 * - つよい：記録をすべて追い、相手ごとに、少なくとも持っている枚数と、持っていないと分かったあとに引いた枚数を数えて、
 *   数字を持っている見込みを出す。見込み × 手に入る枚数（同じ数字を多く持つほど得。3枚持っていれば、ブックになる）がいちばん大きい手を選ぶ
 * - ふつう：記録を見て「持っていると分かる相手と数字」を、3回に1回くらいは選ぶ。あとは、たまに多く持つ数字を選ぶ以外は、ほとんどでたらめ
 * - やさしい：当たりそうにない相手と数字を多めにたずねる（残りはほとんどでたらめ。ふつうの決め方は 5%）
 */

import { RANKS, BOOK_SIZE, rankOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

const HOLD_CHANCE = 0.95;    // たずねられていた数字を、まだ持っている見込み
const LACK_FACTOR = 0.15;    // 持っていないと答えた数字を、そのあと持つ見込み（元の見込みに掛ける）

export const PROFILES = {
    easy: { sensible: 0.05, poor: 0.6 }, // 5% はふつう、60% は当たりそうにない手、残りはでたらめ
    normal: { memory: 0.35, greedy: 0.35 },
    strong: { counting: true, book: 3, have: 1, sureBook: 5 },
    random: { random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「ふつう」「へたな手」「でたらめ」のどれかを引く
function resolve(profile, random) {
    if (profile.sensible === undefined) return profile;
    const r = random();
    if (r < profile.sensible) return PROFILES.normal;
    return r < profile.sensible + profile.poor ? { kind: 'poor', poor: true } : PROFILES.random;
}

// 今動かす CPU の席（手番の席が CPU のとき）
export function cpuActors(game) {
    if (game.isOver()) return [];
    return game.players[game.turn]?.isCPU ? [game.turn] : [];
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logTotal, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];

// ---- 数える ----

// たずねた記録から、席ごとに「持っているはずの数字」（holds）と「持っていないはずの数字」（lacks）を追う
// 出されたブックの数字は、どちらからも外す。lacks は、持っていないと答えた時点のことなので、あとで山札から引いて持つことはある
export function inferKnowledge(view) {
    const holds = view.players.map(() => new Set());
    const lacks = view.players.map(() => new Set());
    view.asks.forEach(({ seat, target, rank, fished }) => {
        holds[seat].add(rank);
        lacks[seat].delete(rank);
        holds[target].delete(rank);   // 渡したか、持っていなかった
        if (fished) lacks[target].add(rank);
    });
    view.players.forEach(p => p.books.forEach(rank => [...holds, ...lacks].forEach(set => set.delete(rank))));
    return { holds, lacks };
}

// 手札の数字ごとの枚数
export function rankCounts(hand) {
    const counts = {};
    hand.forEach(card => { counts[rankOf(card)] = (counts[rankOf(card)] ?? 0) + 1; });
    return counts;
}

// 相手 target が、数字 rank を持っている見込み（0〜1）
export function holdChance(view, know, target, rank) {
    if (know.holds[target].has(rank)) return HOLD_CHANCE;
    const mine = rankCounts(view.hand)[rank] ?? 0;
    const others = view.players.filter(p => p.id !== view.you);
    // 自分が持っていない残りの札のうち、ほかの相手が持っていると分かっている分は除く
    const known = others.filter(p => p.id !== target && know.holds[p.id].has(rank)).length;
    const left = Math.max(0, BOOK_SIZE - mine - known);
    // 持っていないと分かっている相手の手元と、すでに出た札は、候補から外す
    const open = others.filter(p => !know.lacks[p.id].has(rank) || p.id === target);
    const unknown = view.pondCount + open.reduce((n, p) => n + p.count, 0);
    const share = unknown === 0 ? 0 : view.players[target].count / unknown;
    const chance = 1 - (1 - share) ** left;
    return know.lacks[target].has(rank) ? chance * LACK_FACTOR : chance;
}

// ---- つよいの数え方 ----

// 記録を順にたどり、席ごとに次の2つを追う
//   known：少なくとも持っている枚数（たずねた数字は1枚以上。もらった分と、引き当てた1枚を足す）
//   fresh：持っていないと分かった数字（渡したあと・持っていないと答えたあと）の、そのあと引いた枚数
export function trackCards(view) {
    const known = view.players.map(() => new Map());
    const fresh = view.players.map(() => new Map());
    view.asks.forEach(({ seat, target, rank, given, fished, lucky }) => {
        known[seat].set(rank, Math.max(1, known[seat].get(rank) ?? 0) + given + (lucky ? 1 : 0));
        fresh[seat].delete(rank);
        known[target].delete(rank);
        fresh[target].set(rank, 0);
        if (fished) fresh[seat].forEach((n, r) => fresh[seat].set(r, n + 1));
    });
    view.players.forEach(p => p.books.forEach(rank => [...known, ...fresh].forEach(map => map.delete(rank))));
    return { known, fresh };
}

// target が rank を持っている見込みと、もらえそうな枚数
export function estimate(view, track, target, rank, mine) {
    const sure = track.known[target].get(rank) ?? 0;
    if (sure > 0) return { chance: 1, cards: Math.min(sure, BOOK_SIZE - mine) };
    const others = view.players.filter(p => p.id !== view.you);
    const left = Math.max(0, BOOK_SIZE - mine - others.reduce((n, p) => n + (track.known[p.id].get(rank) ?? 0), 0));
    // rank が入っていてもおかしくない手札の枚数（分かっている札を除く。持っていないと分かったあとなら、引いた分だけ）
    const slots = (p) => {
        const unknown = Math.max(0, p.count - [...track.known[p.id].values()].reduce((a, b) => a + b, 0));
        const since = track.fresh[p.id].get(rank);
        return since === undefined ? unknown : Math.min(since, unknown);
    };
    const pool = view.pondCount + others.reduce((n, p) => n + slots(p), 0);
    const here = slots(view.players[target]);
    if (pool === 0 || here === 0 || left === 0) return { chance: 0, cards: 0 };
    let none = 1;
    for (let i = 0; i < left; i++) none *= Math.max(0, pool - here - i) / (pool - i);
    return { chance: 1 - none, cards: Math.min(left, left * here / pool) };
}

// ---- 選ぶ ----

export function decideCommand(view, random, profile = PROFILES.normal) {
    const counts = rankCounts(view.hand);
    const ranks = RANKS.filter(rank => counts[rank]);
    const targets = view.players.filter(p => p.id !== view.you && p.count > 0).map(p => p.id);
    profile = resolve(profile, random);
    if (profile.random) return { type: 'ask', target: pick(targets, random), rank: pick(ranks, random) };

    const know = inferKnowledge(view);
    if (profile.poor) {
        // やさしい：持っている枚数の少ない数字を、持っていそうにない相手にたずねる
        const all = ranks.flatMap(rank => targets.map(target => ({ command: { type: 'ask', target, rank }, value: holdChance(view, know, target, rank) * (1 + counts[rank]) })));
        const least = Math.min(...all.map(o => o.value));
        return pick(all.filter(o => o.value <= least + 1e-9), random).command;
    }
    if (!profile.counting) {
        // ふつう：記録から「この相手はこの数字を持っている」と分かる組があれば、profile.memory の確率でそれをたずねる。
        // なければ、profile.greedy の確率でいちばん多く持つ数字を、そうでなければでたらめな数字を、でたらめな相手にたずねる
        const known = ranks.flatMap(rank => targets.filter(t => know.holds[t].has(rank)).map(target => ({ type: 'ask', target, rank })));
        if (known.length > 0 && random() < profile.memory) return pick(known, random);
        const most = Math.max(...ranks.map(rank => counts[rank]));
        const pool = random() < profile.greedy ? ranks.filter(rank => counts[rank] === most) : ranks;
        return { type: 'ask', target: pick(targets, random), rank: pick(pool, random) };
    }

    // つよい：見込み × 手に入る枚数（多く持つ数字ほど得。ブックになるなら加点）がいちばん大きい手（同点はでたらめに）
    // 分かっている枚数で必ずブックになる手は、さらに加点する
    const track = trackCards(view);
    const options = ranks.flatMap(rank => targets.map(target => {
        const have = counts[rank];
        const { chance, cards } = estimate(view, track, target, rank, have);
        let value = chance * (1 + profile.have * have + (have >= BOOK_SIZE - 1 ? profile.book : 0));
        if (chance === 1 && have + cards >= BOOK_SIZE) value += profile.sureBook;
        return { command: { type: 'ask', target, rank }, value };
    }));
    const best = Math.max(...options.map(o => o.value));
    return pick(options.filter(o => o.value >= best - 1e-9), random).command;
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decideCommand(viewOf(game, seat), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手（最初の相手に、最初の札の数字）を試す（必ず前に進める）
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || !game.players[seat] || seat !== game.turn) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    const simple = { type: 'ask', target: game.targets(seat)[0], rank: rankOf(game.players[seat].hand[0]) };
    return Boolean((command && game.applyCommand(seat, command)) || game.applyCommand(seat, simple));
}

// ヒント：自分の番に、CPU（つよいの決め方）が選ぶ手を返す。その席から見て知りえたことだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
