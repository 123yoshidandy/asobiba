/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 出す札の選び方
 * - つよい：見えない札を配り直して、候補の手ごとに局の終わりまで何度も試し打ちし、点数（下の重みで少しだけ）と合わせて選ぶ（回数で打ち切る）
 * - ヒント：出したあとの手札を点数で比べる（WEIGHTS）。
 *   次の自分の番に出せる見込み（全員が出せなければ場は変わらないので、手札が今の札に合うか・手札を続けて何枚出せるか。
 *   だれかが出せば、スートと数字が散らばっているほどよい）、Jは温存する、次の人が出せなくなりやすいスートにする、
 *   攻撃札（7・休み札）は、相手の手札が少ないほど早く使い、次の人が7を持っていそうなら7は控える
 *   （見えている札と、引いたことから分かる持っていないスート（lacks）から、相手が出せる確率・7を持つ確率を見積もる）。
 *   7が重なったときは、返すか引くかを、返されたときの損と比べて決める。3局戦では、相手の手札が少ないとき、点の大きい札を先に出す。
 *   手札が1枚になるなら、必ず出す。マウは忘れず、言い忘れた人は必ず指摘する
 * - ふつう：特殊札（J・7・休み札）は温存して、ふつうの札から出す。ふつうの札がなければ、7・休み札・Jの順。
 *   Jを出すときは、手札に最も多いスートにする。7が重なったときは、必ず返す。マウは忘れず、言い忘れた人は必ず指摘する
 * - やさしい：始めたばかりの人のように、Jはすぐ出し（指定するスートは考えない）、ほかは一番弱い札から出す。マウを忘れ、指摘も見逃しやすい
 *
 * 山札から引いて、その札が出せるとき：つよいは、出すかパスするかも試し打ちで比べる。ヒントは、出す（Jだけは、まだ余裕があれば温存してパスする）。ほかは出す
 * ヒントは、選んだ強さに左右されない
 */

import { SUITS, ALL_RANKS, rankOf, suitOf, isWild, isDraw, isSkip, isPlayable, pointsOf, deckFor, DRAW_PENALTY } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' }, // J はすぐ出し、弱い札から出す。マウはよく忘れる
    normal: { kind: 'normal' },
    // search：試し打ちの回数の合計・点の差を勝ちに足すときの割り算・手札の点数を足す重み
    strong: { kind: 'strong', search: { rollouts: 10000, scale: 40, weight: 0.001 } },
    hint: { kind: 'strong' }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { kind: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// マウを忘れずに宣言する割合・言い忘れを見逃さずに指摘する割合
export const MAU_RATE = { random: 0.5, normal: 1, strong: 1 };
export const CATCH_RATE = { random: 0.35, normal: 1, strong: 1 };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();


// 今動かす CPU の席
export function cpuActors(game) {
    if (game.isOver() || game.turn === null) return [];
    return game.players[game.turn]?.isCPU ? [game.turn] : [];
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + 1) * 7919, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logTotal, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];
const without = (hand, card) => { const i = hand.indexOf(card); return hand.filter((_, j) => j !== i); };
const countSuit = (hand, suit) => hand.filter(c => !isWild(c) && suitOf(c) === suit).length;
const isSpecial = (card, view) => isWild(card) || isDraw(card) || isSkip(card, view.skipRank);
const rankCount = (view) => (view.deckSize === 52 ? 13 : 8);

// 手札に最も多いスート（同数ならランダム）
function bestSuit(hand, random) {
    const counts = SUITS.map(s => countSuit(hand, s));
    const max = Math.max(...counts);
    return pick(SUITS.filter((_, i) => counts[i] === max), random);
}

// ---- 見積もり（ヒント。つよいも少しだけ足す） ----

// 見えていない札（自分の手札と場に出た札以外）
export function unseenCards(view) {
    const known = new Set([...view.hand, ...view.discards]);
    return deckFor(view.deckSize).filter(card => !known.has(card));
}

// 持っていないと分かるスートの札を除いた、seat の手札の候補
const poolOf = (view, seat, unseen) => {
    const lacks = view.lacks[seat] ?? [];
    return unseen.filter(card => !lacks.includes(suitOf(card)));
};

// 候補（pool）から、seat の手札の枚数だけ引いたとき、good な札が1枚でもある確率（超幾何分布）
function chanceAny(view, seat, pool, good) {
    const count = Math.min(view.players[seat].count, pool.length);
    if (count === 0) return 0;
    const hits = pool.filter(good).length;
    let none = 1;
    for (let i = 0; i < count; i++) none *= Math.max(0, pool.length - hits - i) / (pool.length - i);
    return 1 - none;
}

// seat の人が、場の札（rank）と宣言されたスート（suit）に対して、出せる札を持っている確率の見積もり
export function chanceCanPlay(view, seat, rank, suit, unseen = unseenCards(view)) {
    return chanceAny(view, seat, poolOf(view, seat, unseen), card => isWild(card) || rankOf(card) === rank || suitOf(card) === suit);
}

// seat の人が、7を持っている確率の見積もり（7が重なったとき、返せる見込み）
export function chanceHasSeven(view, seat, unseen = unseenCards(view)) {
    return chanceAny(view, seat, poolOf(view, seat, unseen), isDraw);
}

// 手札が、どんな場の札にも出せる見込み（Jがあれば確実。スートと数字が散らばっているほど高い）
function cover(hand, ranks) {
    if (hand.some(isWild)) return 1;
    const suits = new Set(hand.map(suitOf)).size;
    const kinds = new Set(hand.map(rankOf)).size;
    return 1 - (1 - suits / 4) * (1 - kinds / ranks);
}

// 場の札（rank・suit）から、手札を続けて出せる最大の枚数（場が変わらないとき、何枚つながるか）
// 手札が多いと数えきれないので、CHAIN_MAX 枚までのときだけ見る（それ以上は null）
const CHAIN_MAX = 7;
export function chainLength(hand, rank, suit) {
    if (hand.length > CHAIN_MAX) return null;
    const memo = new Map();
    const next = (mask, topRank, topSuit) => {
        const key = mask * 64 + SUITS.indexOf(topSuit) * 16 + RANKS_INDEX[topRank];
        if (memo.has(key)) return memo.get(key);
        let best = 0;
        hand.forEach((card, i) => {
            if (mask & (1 << i)) return;
            if (!isPlayable(card, `${topRank}X`, topSuit)) return;
            const used = mask | (1 << i);
            // Jは、続きが最も長くなるスートを宣言する
            const suits = isWild(card) ? SUITS : [suitOf(card)];
            suits.forEach(declared => { best = Math.max(best, 1 + next(used, rankOf(card), declared)); });
        });
        memo.set(key, best);
        return best;
    };
    return next(0, rank, suit);
}
const RANKS_INDEX = Object.fromEntries(ALL_RANKS.map((r, i) => [r, i]));

// ふつうが、手札の偏りを見て選ぶ割合
export const TUNING = { normalCare: 0.5 };

// 手札の点数の重み（cpu-match で比べて決めた）
export const WEIGHTS = { dump: 0.1, burnWild: 6, keepWild: 6, deny: 1, play: 20, dumpHot: 0.3, chain: 60, attack: 6, rest: 1, restSelf: 14 };

// 次の席の人の手札が少ないほど、出せなくさせる値打ちが大きい
const denyWeight = (count) => (count <= 1 ? 60 : count === 2 ? 26 : count === 3 ? 11 : 4);

// card を出して suit を宣言する手の点数（高いほどよい）
function scorePlay(view, card, suit, unseen) {
    const rest = without(view.hand, card);
    if (rest.length === 0) return 1e6;
    const count = view.players.length;
    const you = view.you;
    const next = (you + 1) % count;
    const seven = isDraw(card);
    const rests = isSkip(card, view.skipRank);
    const target = rests ? (you + 2) % count : next;   // 次に出す人
    // 相手の手札が少ないときは、負けても点が少ないように、点の大きい札を早く出す
    // （1局戦は、勝ち負けだけで点は関係ないので、点の重みはなし）
    const hot = view.players.some((p, seat) => seat !== you && p.count <= 2);
    const dump = view.rounds === 1 ? 0 : WEIGHTS.dump + (hot ? WEIGHTS.dumpHot : 0);
    let score = pointsOf(card) * dump;
    // Jは、手札が減るまで温存する（手札に残ると20点）。出すなら、次の人を止めたいときか、ほかに出す札がないとき
    if (isWild(card)) score -= rest.length >= 2 ? WEIGHTS.burnWild : 0;
    score += WEIGHTS.keepWild * rest.filter(isWild).length;
    const responders = Array.from({ length: count }, (_, seat) => seat)
        .filter(seat => seat !== you && !(rests && seat === next));
    const chance = (seat) => (seven && seat === target ? chanceHasSeven(view, seat, unseen) : chanceCanPlay(view, seat, rankOf(card), suit, unseen));
    if (target !== you) score -= WEIGHTS.deny * denyWeight(view.players[target].count) * chance(target);
    // 攻撃札：7は、次の人が返せなければ、重なった枚数を引かせる。休み札は、次の人を飛ばす（2人なら、もう一度自分の番）
    const threat = (seat) => (view.players[seat].count <= 2 ? 1.6 : view.players[seat].count === 3 ? 1.1 : 0.7);
    if (seven) score += WEIGHTS.attack * (view.pending + DRAW_PENALTY) * threat(target) * (1 - chance(target));
    if (rests) score += target === you ? WEIGHTS.restSelf : WEIGHTS.rest * denyWeight(view.players[next].count);
    // 次の自分の番に出せる見込み：全員が出せなければ場は変わらず、手札が今の札に合うか。だれかが出せば、手札全体のカバー率
    const stay = responders.reduce((p, seat) => p * (1 - chance(seat)), 1);
    const hit = rest.some(c => isWild(c) || suitOf(c) === suit || rankOf(c) === rankOf(card)) ? 1 : 0;
    score += WEIGHTS.play * (stay * hit + (1 - stay) * cover(rest, rankCount(view)));
    // 場が変わらなければ、手札を何枚続けて出せるか（全部出し切れるなら、いちばん大きい）
    const chain = chainLength(rest, rankOf(card), suit);
    if (chain !== null) score += WEIGHTS.chain * stay * (chain / rest.length);
    return score;
}

// 7が重なったとき、返す（true）か、引く（false）か
function shouldStack(view, unseen) {
    const count = view.players.length;
    const next = (view.you + 1) % count;
    const total = view.pending + DRAW_PENALTY;
    const mine = view.hand.filter(isDraw).length;
    // 自分がほかにも7を持っているほど、返されても、また返せる
    const bounce = chanceHasSeven(view, next, unseen) * (mine > 1 ? 0.5 : 1);
    // 返されると、重なった枚数が自分（2人のとき）か、一巡して自分（3人以上は小さい見込み）に戻ってくる
    const risk = bounce * (count === 2 ? 1 : 0.3) * (total + DRAW_PENALTY);
    const gain = (1 - chanceHasSeven(view, next, unseen)) * total;
    return gain - risk > -view.pending;
}

function decideStrong(view, legal, random, search) {
    const unseen = unseenCards(view);
    if (search) return decideByRollout(view, legal, random, unseen, search);
    if (view.pending > 0 && !shouldStack(view, unseen)) return { type: 'draw' };
    let best = null;
    legal.forEach(card => {
        const suits = isWild(card) ? SUITS : [suitOf(card)];
        suits.forEach(suit => {
            const score = scorePlay(view, card, suit, unseen) + random() * 0.01;
            if (!best || score > best.score) best = { card, suit, score };
        });
    });
    // 山札から引いたJを、まだ余裕があるときは温存する
    if (view.drew && isWild(best.card) && view.hand.length >= 3 && view.players.every((p, seat) => seat === view.you || p.count > 2)) {
        return { type: 'pass' };
    }
    return { type: 'play', card: best.card, suit: isWild(best.card) ? best.suit : null };
}

// ---- 試し打ち（つよい） ----
// 見えていない札を配り直して、局の終わりまで進める。札は番号（スート * 13 + 数字）で持つ

const codeOf = (card) => SUITS.indexOf(card[1]) * 13 + ALL_RANKS.indexOf(card[0]);
const RANK_POINTS = ALL_RANKS.map(r => pointsOf(`${r}S`));
const SEVEN = ALL_RANKS.indexOf('7');
const JACK = ALL_RANKS.indexOf('J');

function shuffleWith(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

// 持っていないと分かるスートを避けて、ほかの人に手札を配り、残りを山札にする
function deal(view, unseen, random) {
    const rest = shuffleWith(unseen.map(codeOf), random);
    const hands = view.players.map((p, seat) => {
        if (seat === view.you) return view.hand.map(codeOf);
        const lacks = (view.lacks[seat] ?? []).map(s => SUITS.indexOf(s));
        const hand = [];
        for (let i = rest.length - 1; i >= 0 && hand.length < p.count; i--) {
            if (lacks.includes(Math.floor(rest[i] / 13))) continue;
            hand.push(rest[i]);
            rest[i] = rest[rest.length - 1];
            rest.pop();
        }
        while (hand.length < p.count && rest.length) hand.push(rest.pop());
        return hand;
    });
    return { hands, pile: rest };
}

const canPut = (s, card) => (s.pending > 0 ? card % 13 === SEVEN
    : card % 13 === JACK || Math.floor(card / 13) === s.suit || (s.rank !== JACK && card % 13 === s.rank));

const suitMost = (hand, skip, random) => {
    const counts = [random(), random(), random(), random()];
    for (const c of hand) if (c % 13 !== JACK && c !== skip) counts[Math.floor(c / 13)]++;
    let best = 0;
    for (let i = 1; i < 4; i++) if (counts[i] > counts[best]) best = i;
    return best;
};

// 試し打ちの打ち手：ふつうの札（多いスートから）、次に 7・休み札・J。7 は返す
function quickCard(s, hand, random) {
    let best = -1;
    let value = -Infinity;
    for (const c of hand) {
        if (!canPut(s, c)) continue;
        const rank = c % 13;
        let v = random() * 1.5 + RANK_POINTS[rank] * 0.05;
        if (rank === JACK) v -= 20;
        else if (rank === s.skip) v -= 8;
        else if (rank === SEVEN) v -= 6;
        for (const o of hand) if (o !== c && Math.floor(o / 13) === Math.floor(c / 13)) v += 1;
        if (v > value) {
            value = v;
            best = c;
        }
    }
    return best;
}

const nextSeat = (s, step) => (s.turn + step) % s.hands.length;

function takeCard(s, random) {
    if (!s.pile.length) {
        if (!s.used.length) return -1;
        s.pile = shuffleWith(s.used, random);
        s.used = [];
    }
    return s.pile.pop();
}

// 出す。上がったら true
function putCard(s, card, suit) {
    const hand = s.hands[s.turn];
    hand.splice(hand.indexOf(card), 1);
    s.used.push(s.top);
    s.top = card;
    s.rank = card % 13;
    s.suit = s.rank === JACK ? suit : Math.floor(card / 13);
    if (!hand.length) return true;
    if (s.rank === SEVEN) s.pending += DRAW_PENALTY;
    s.turn = nextSeat(s, s.rank === s.skip ? 2 : 1);
    return false;
}

function penalize(s, random) {
    for (let i = 0; i < s.pending; i++) {
        const c = takeCard(s, random);
        if (c < 0) break;
        s.hands[s.turn].push(c);
    }
    s.pending = 0;
    s.turn = nextSeat(s, 1);
}

// 局の終わりまで進める
function playOut(s, random) {
    let idle = 0;
    for (let step = 0; step < 300; step++) {
        const hand = s.hands[s.turn];
        const card = quickCard(s, hand, random);
        if (card >= 0) {
            idle = 0;
            if (putCard(s, card, card % 13 === JACK ? suitMost(hand, card, random) : 0)) return;
            continue;
        }
        if (s.pending > 0) {
            penalize(s, random);
            continue;
        }
        const drawn = takeCard(s, random);
        if (drawn < 0) {
            if (++idle >= s.hands.length) return;
            s.turn = nextSeat(s, 1);
            continue;
        }
        idle = 0;
        hand.push(drawn);
        if (!canPut(s, drawn)) s.turn = nextSeat(s, 1);
        else if (putCard(s, drawn, drawn % 13 === JACK ? suitMost(hand, drawn, random) : 0)) return;
    }
}

// 局が終わったときのよさ。最後の局は試合の勝ち、途中の局は局の勝ちと点の差
function standing(view, s, cfg) {
    const you = view.you;
    const points = s.hands.map(hand => hand.reduce((sum, c) => sum + RANK_POINTS[c % 13], 0));
    const totals = points.map((v, seat) => view.totals[seat] + v);
    const count = points.length;
    const margin = (totals.reduce((a, b) => a + b, 0) - totals[you]) / (count - 1) - totals[you];
    if (view.round + 1 >= view.rounds) {
        const best = Math.min(...totals);
        return (totals[you] === best ? 1 / totals.filter(t => t === best).length : 0) + margin / (cfg.scale * 4);
    }
    return (s.hands[you].length === 0 ? 1 : 0) + margin / cfg.scale;
}

function decideByRollout(view, legal, random, unseen, cfg) {
    const moves = [];
    legal.forEach(card => {
        (isWild(card) ? SUITS : [suitOf(card)]).forEach(suit => moves.push({ type: 'play', card, suit }));
    });
    if (view.pending > 0) moves.push({ type: 'draw' });
    else if (view.drew) moves.push({ type: 'pass' });
    if (moves.length === 1) return { ...moves[0], suit: isWild(moves[0].card) ? moves[0].suit : null };
    const items = moves.map(move => ({
        move,
        sum: move.type === 'play' && cfg.weight ? scorePlay(view, move.card, move.suit, unseen) * cfg.weight : 0,
        total: 0
    }));
    const samples = Math.ceil(cfg.rollouts / items.length);
    const skip = ALL_RANKS.indexOf(view.skipRank);
    const top = codeOf(view.discards.at(-1));
    const used = view.discards.slice(0, -1).map(codeOf);
    for (let i = 0; i < samples; i++) {
        const dealt = deal(view, unseen, random);
        const seed = Math.floor(random() * 0x100000000);
        for (const item of items) {
            const play = createRandom(seed);
            const s = {
                hands: dealt.hands.map(h => h.slice()), pile: dealt.pile.slice(), used: used.slice(),
                top, rank: top % 13, suit: SUITS.indexOf(view.suit), pending: view.pending, turn: view.you, skip
            };
            const { move } = item;
            let over = false;
            if (move.type === 'play') over = putCard(s, codeOf(move.card), SUITS.indexOf(move.suit));
            else if (move.type === 'draw') penalize(s, play);
            else s.turn = nextSeat(s, 1);
            if (!over) playOut(s, play);
            item.total += standing(view, s, cfg);
        }
    }
    let best = null;
    for (const item of items) {
        const score = item.total / samples + item.sum;
        if (!best || score > best.score) best = { move: item.move, score };
    }
    const { move } = best;
    return move.type === 'play' ? { type: 'play', card: move.card, suit: isWild(move.card) ? move.suit : null } : move;
}

function decideNormal(view, legal, random) {
    const plain = legal.filter(card => !isSpecial(card, view));
    if (plain.length === 0) {
        // 特殊札しかないときは、7・休み札・Jの順
        const card = legal.find(isDraw) ?? legal.find(c => !isWild(c)) ?? legal[0];
        return { type: 'play', card, suit: isWild(card) ? bestSuit(without(view.hand, card), random) : null };
    }
    // 半分は、出したあとに同じスートが手札に多く残る札を選ぶ。あとの半分は、出せる札から適当に選ぶ
    if (random() < TUNING.normalCare) {
        let best = null;
        plain.forEach(card => {
            const score = countSuit(without(view.hand, card), suitOf(card)) + random() * 1.5;
            if (!best || score > best.score) best = { card, score };
        });
        return { type: 'play', card: best.card, suit: null };
    }
    return { type: 'play', card: pick(plain, random), suit: null };
}

function decideRandom(view, legal, random) {
    const card = pick(legal, random);
    return { type: 'play', card, suit: isWild(card) ? pick(SUITS, random) : null };
}

// やさしい：始めたばかりの人のように、J はすぐ出し（指定するスートは考えない）、ほかは一番弱い札から出す
function decideEasy(view, legal, random) {
    const jack = legal.find(isWild);
    if (jack) return decideRandom(view, [jack], random);
    const order = (card) => '789TJQKA23456'.indexOf(card[0]);
    return decideNormal(view, [[...legal].sort((a, b) => order(a) - order(b))[0]], random);
}

// ビューだけから、手番の席の次の1手を決める
export function decide(view, random, profile = PROFILES.normal) {
    // やさしいは、指摘・宣言の見落としは、でたらめの打ち手と同じ割合
    const chosen = profile.kind === 'easy' ? PROFILES.random : profile;
    // 前の人がマウを言い忘れていたら、指摘する（見逃すこともある）
    if (view.catchable && random() < CATCH_RATE[chosen.kind]) return { type: 'catch' };
    const legal = view.hand.filter(card => isPlayable(card, view.discards.at(-1), view.suit, view.pending));
    if (legal.length === 0) return { type: view.drew ? 'pass' : 'draw' };
    const command = profile.kind === 'easy' ? decideEasy(view, legal, random)
        : chosen.kind === 'strong' ? decideStrong(view, legal, random, profile.search)
        : chosen.kind === 'normal' ? decideNormal(view, legal, random)
        : decideRandom(view, legal, random);
    // 手札が1枚になる札を出すときは、マウを宣言する（忘れることがある）
    if (command.type === 'play') command.mau = view.hand.length === 2 && random() < MAU_RATE[chosen.kind];
    return command;
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(viewOf(game, seat), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。手番でなければ何もしない
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || seat !== game.turn) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 決められなかったときは、必ず通る手を打つ
    const card = game.playable(seat)[0];
    if (card) return game.applyCommand(seat, { type: 'play', card, suit: isWild(card) ? SUITS[0] : null, mau: true });
    return game.applyCommand(seat, { type: 'draw' }) || game.applyCommand(seat, { type: 'pass' });
}

// ヒント：自分の番に、手札の点数の決め方で選ぶ手を返す。その席から見えることだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
