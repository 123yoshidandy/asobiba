/**
 * CPU：自分のビュー（自分に見える情報）だけで判断する。ほかの人の手札や山札の並びはのぞかない
 *
 * 推理：見えていないカード（使う札の全部 − 自分の手札 − 全員の捨て札 − 表の除外 − 知っている相手の手札）から、
 * 知らない相手の手札を確率で推定する。大臣を出した直後の人は、将軍か魔術師を持っている見込みを上げる
 * 手の評価：脱落させる見込み・自分が脱落する見込み・残す手札の強さ（山札が減るほど重い）を足し合わせる
 *
 * つよいは、見えていない札を、ビューと食い違わないように何通りも配り直し、候補の手ごとにラウンドの終わりまで試し打ちして選ぶ
 * （兵士が外れた・ほかの人が持っていないと分かった数は、次に札を引くまで配らない）
 *
 * 強すぎないように、人間らしい見落としを入れる（LEVELS）
 *   noise   評価に足すゆらぎ
 *   forget  相手の手札を知っていても、忘れて推理する割合
 *   randomRate  この割合で、でたらめに打つ（やさしいは 85%、ふつうは 25% のうっかり。残りは見落としのある判断）
 */

import { createRandom } from './random.js';
import {
    CARDS, ALL_CARDS, deckCards, numberOf, guessNumbers, GUARD, PRIEST, BARON, HANDMAID, PRINCE, CHANCELLOR, KING, COUNTESS, PRINCESS, SPY,
    BISHOP, DOWAGER, CONSTABLE, COUNT, SYCOPHANT, BARONESS, CARDINAL, JESTER, ASSASSIN
} from './cards.js';
import { createGameView } from './game-view.js';
import Game from './game.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const LEVELS = {
    easy: { noise: 0.18, forget: 0.15, randomRate: 0.85 },
    normal: { noise: 0.18, forget: 0.15, randomRate: 0.25 },
    // つよい：見落としがなく、試し打ちして選ぶ
    strong: { noise: 0, forget: 0, search: true },
    // 比べるための、でたらめに打つ CPU（画面では使わない）
    random: { noise: 100, forget: 1 }
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
export const normalizeLevel = createNormalizeLevel();

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// CPU の判断に使う乱数（ゲームの乱数とは別。同じ見え方なら同じ手になる）
const viewSeed = (view) => (Math.imul(view.eventSeq + 1, 2654435761) ^ Math.imul(view.seat + 1, 40503) ^ Math.imul(view.round, 97)) >>> 0;
function viewRandom(view) {
    return createRandom(viewSeed(view));
}

// 札の組ごとに変わらない値は、1回だけ作る（試し打ちで何度も引く。[通常, 追加の役] の順）
const DECK_COUNTS = [false, true].map(premium => {
    const counts = (premium ? ALL_CARDS : CARDS).map(() => 0);
    deckCards(premium).forEach(c => { counts[c.value] = c.count; });
    return counts;
});
const GUESSES = [false, true].map(premium => [GUARD, BISHOP].map(card => guessNumbers(card, premium)));

// 見えていないカードの枚数（札の id ごと）
export function unseenCounts(view) {
    const counts = [...DECK_COUNTS[view.premium ? 1 : 0]];
    const take = v => { counts[v] = Math.max(0, counts[v] - 1); };
    view.hand.forEach(take);
    view.faceUp.forEach(take);
    view.players.forEach(p => {
        p.discards.forEach(take);
        if (p.known !== null && !p.out) take(p.known);
    });
    return counts;
}

// 相手 p の手札の確率（札の id ごと）
export function handDistribution(view, p, counts = unseenCounts(view), forgetKnown = false) {
    if (p.known !== null && !forgetKnown) return counts.map((_, v) => (v === p.known ? 1 : 0));
    const weights = [...counts];
    if (forgetKnown && p.known !== null) weights[p.known]++;
    // 大臣を出した直後なら、将軍か魔術師を持っていそう（大臣は出さなければならないことがある）
    if (p.discards.at(-1) === COUNTESS) {
        weights[KING] *= 3;
        weights[PRINCE] *= 3;
    }
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    return weights.map(w => w / total);
}

// 残す手札の強さ（ラウンドの終わりに大きいほど勝つ。山札が減るほど重い）
function keepValue(number, view, exposed) {
    const endWeight = clamp(1 - view.deckCount / 12, 0, 1);
    let value = (number / 9) * (0.35 + endWeight);
    // 自分の手札を知られていると、兵士で当てられやすい
    if (exposed) value -= 0.45;
    return value;
}

/**
 * 出し方の候補と評価を全部返す（テストと強さの測定に使う）
 * 戻り値：[{ command, value }]
 */
export function scoreCandidates(view, cfg = LEVELS.normal, random = viewRandom(view)) {
    const me = view.seat;
    const counts = unseenCounts(view);
    const alive = view.players.filter(p => !p.out);
    const eliminateValue = alive.length === 2 ? 1.6 : 1.0; // 2 人なら脱落させればラウンドの勝ち
    const num = card => numberOf(card, view.premium);
    // 分布から、数が mine より小さい・大きい確率を足す
    const chanceBelow = (d, mine) => {
        let sum = 0;
        for (let v = 0; v < d.length; v++) if (d[v] > 0 && num(v) < mine) sum += d[v];
        return sum;
    };
    const chanceAbove = (d, mine) => {
        let sum = 0;
        for (let v = 0; v < d.length; v++) if (d[v] > 0 && num(v) > mine) sum += d[v];
        return sum;
    };
    const expectedNumber = d => {
        let sum = 0;
        for (let v = 0; v < d.length; v++) if (d[v] > 0) sum += d[v] * num(v);
        return sum;
    };
    // 言える数のうち、いちばんありそうなもの（数ごとの確率は、分布を1回回って足す）
    const byNumber = [];
    const bestNumber = (card, d) => {
        byNumber.length = 0;
        for (let v = 0; v < d.length; v++) {
            if (!(d[v] > 0) || (card === GUARD && v === ASSASSIN)) continue;
            const n = num(v);
            byNumber[n] = (byNumber[n] ?? 0) + d[v];
        }
        const guesses = GUESSES[view.premium ? 1 : 0][card === GUARD ? 0 : 1];
        let best = null;
        for (const n of guesses) {
            const p = byNumber[n] ?? 0;
            if (!best || p > best.p) best = { n, p };
        }
        return best;
    };
    // 手札を忘れるかの乱数は全員の分を先に引き、分布は選ぶ相手の分だけ作る
    const forgets = view.players.map(() => random() < cfg.forget);
    const dists = [];
    const distOf = seat => (dists[seat] ??= handDistribution(view, view.players[seat], counts, forgets[seat]));
    // 道化などで見られたのは、前から持っている方（手札の先頭）
    const exposedOld = view.exposedTo.length > 0;
    const candidates = [];
    const push = (command, value) => candidates.push({ command, value: value + (random() * 2 - 1) * cfg.noise });

    view.legal.forEach(({ card, targets, pick }) => {
        const rest = [...view.hand];
        rest.splice(rest.indexOf(card), 1);
        const remaining = rest[0];
        const keepsOld = view.hand.indexOf(remaining) === 0;
        const keep = keepValue(num(remaining), view, exposedOld && keepsOld);
        const base = { type: 'play', card, target: null, guess: null };
        if (targets.length === 0) {
            const bonus = {
                [PRINCESS]: -10, [HANDMAID]: 0.25 + (exposedOld ? 0.3 : 0), [CHANCELLOR]: 0.2, [SPY]: spyValue(view),
                [CONSTABLE]: 0.25, [COUNT]: 0.25, [ASSASSIN]: -0.2
            }[card] ?? 0;
            push(base, keep + bonus);
            return;
        }
        if (pick) {
            // 2人まで選ぶカード：組を全部試す
            const forced = view.forced;
            const pairs = [];
            targets.forEach((a, i) => {
                if (pick[0] === 1) pairs.push([a]);
                targets.slice(i + 1).forEach(b => pairs.push([a, b]));
            });
            pairs.filter(pair => forced === null || pair.includes(forced)).forEach(pair => {
                const command = { ...base, target: pair[0], ...(pair.length > 1 ? { target2: pair[1] } : {}) };
                const unknown = pair.filter(s => s !== me && view.players[s].known === null).length;
                let value = keep + 0.15 * unknown;
                if (card === CARDINAL && pair.includes(me)) {
                    const other = pair.find(s => s !== me);
                    value = keepValue(expectedNumber(distOf(other)), view, true) - 0.05;
                }
                push(command, value);
            });
            return;
        }
        targets.forEach(target => {
            const d = distOf(target);
            if (card === GUARD) {
                // 兵士以外で、一番ありそうな数を言う
                const guess = bestNumber(card, d);
                push({ ...base, target, guess: guess.n }, keep + guess.p * eliminateValue - (view.premium ? d[ASSASSIN] * 1.5 : 0));
            } else if (card === BISHOP) {
                const guess = bestNumber(card, d);
                push({ ...base, target, guess: guess.n }, keep + guess.p * 1.5);
            } else if (card === PRIEST) {
                push({ ...base, target }, keep + (view.players[target].known === null ? 0.22 : 0));
            } else if (card === BARON || card === DOWAGER) {
                const mine = num(remaining);
                const lower = chanceBelow(d, mine);
                const higher = chanceAbove(d, mine);
                const [win, lose] = card === BARON ? [lower, higher] : [higher, lower];
                push({ ...base, target }, keep + win * eliminateValue - lose * 1.3);
            } else if (card === PRINCE) {
                if (target === me) {
                    // 自分を選ぶと、残した手札を捨てて引き直す
                    if (remaining === PRINCESS) push({ ...base, target }, -10);
                    else push({ ...base, target }, expectedDrawValue(counts, view) - 0.05);
                } else {
                    push({ ...base, target }, keep + d[PRINCESS] * eliminateValue + 0.05);
                }
            } else if (card === KING) {
                push({ ...base, target }, keepValue(expectedNumber(d), view, true) - 0.1);
            } else if (card === JESTER) {
                // 印の多い人・守られていない人ほど、勝ちそう
                push({ ...base, target }, keep + 0.2 + view.players[target].tokens * 0.03);
            } else if (card === SYCOPHANT) {
                push({ ...base, target }, keep + (target === me ? 0.05 : 0.15));
            }
        });
    });
    // 宰相・大臣・僧侶・スパイは、上の「選べる人がいない」形で入る
    return candidates;
}

function spyValue(view) {
    const others = view.players.filter(p => !p.out && p.id !== view.seat && p.discards.includes(SPY));
    const mine = view.players[view.seat].discards.includes(SPY);
    return others.length === 0 && !mine ? 0.35 : 0.05;
}

function expectedDrawValue(counts, view) {
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    return counts.reduce((s, n, v) => s + (n > 0 ? (n / total) * (v === PRINCESS ? -1 : keepValue(numberOf(v, view.premium), view, false)) : 0), 0);
}

// 宰相で残すカード（一番強いもの）と、戻す順（ゆらぎで決める）
export function chooseKeep(view, cfg = LEVELS.normal, random = viewRandom(view)) {
    let best = null;
    view.hand.forEach(card => {
        const value = keepValue(numberOf(card, view.premium), view, false) + (random() * 2 - 1) * cfg.noise;
        if (!best || value > best.value) best = { card, value };
    });
    const bottom = [...view.hand];
    bottom.splice(bottom.indexOf(best.card), 1);
    if (random() < 0.5) bottom.reverse();
    return { type: 'keep', card: best.card, bottom };
}

// 大司教に当てられた：知られた札が小さければ引き直す（姫は捨てると脱落するので残す）
export function chooseRedraw(view, cfg = LEVELS.normal, random = viewRandom(view)) {
    const [card] = view.hand;
    const redraw = card !== PRINCESS && (cfg.noise > 1 ? random() < 0.5 : numberOf(card, view.premium) <= 4 || view.deckCount > 6);
    return { type: 'redraw', redraw };
}

// 断られたときに順に試す、いちばん単純な手
export function simpleCommands(view) {
    if (view.phase === 'redraw') return [{ type: 'redraw', redraw: false }];
    if (view.phase === 'chancellor') {
        const [card, ...bottom] = view.hand;
        return [{ type: 'keep', card, bottom }];
    }
    return (view.legal ?? []).map(l => {
        const forced = view.forced !== null && l.targets.includes(view.forced) ? view.forced : null;
        const target = forced ?? l.targets[0] ?? null;
        const target2 = l.pick?.[0] === 2 ? l.targets.find(s => s !== target) : undefined;
        return { type: 'play', card: l.card, target, guess: l.needsGuess ? guessNumbers(l.card, view.premium)[1] : null, ...(target2 === undefined ? {} : { target2 }) };
    });
}

export function chooseCommand(view, cfg = LEVELS.normal) {
    // やさしい：ほとんどはでたらめに打つ（判断用の乱数とは別の流れで決める）
    if (cfg.randomRate && createRandom(viewSeed(view) ^ 0x5bd1e995)() < cfg.randomRate) cfg = LEVELS.random;
    if (view.phase === 'chancellor') return cfg.search ? searchCommand(view, cfg) : chooseKeep(view, cfg);
    if (view.phase === 'redraw') return chooseRedraw(view, cfg);
    if (cfg.search) return searchCommand(view, cfg);
    let best = null;
    scoreCandidates(view, cfg).forEach(c => { if (!best || c.value > best.value) best = c; });
    return best?.command ?? null;
}

// ---------- つよい：見えていない札を配り直して、ラウンドの終わりまで試し打ちする ----------

// 試し打ちの回数（1手ぶんの合計。打ち切りは時間でなく数で）
const PLAYOUTS = 400;
const PLAYOUTS_LARGE = 200; // 5人からは、1回が長いので減らす
const ROLLOUT = { noise: 0.08, forget: 0 };

// 公開された結果から、その人が今は持っていないと分かる数（次に札を引く・入れ替わるまで）
function ruledOut(view) {
    const excluded = view.players.map(() => new Set());
    for (const e of view.events) {
        if (e.type === 'round') excluded.forEach(set => set.clear());
        else if (e.type === 'draw' || e.type === 'redrawn') excluded[e.seat].clear();
        else if (e.type === 'prince') excluded[e.target].clear();
        else if (e.type === 'king') [e.seat, e.target].forEach(seat => excluded[seat].clear());
        else if (e.type === 'cardinal') e.targets.forEach(seat => excluded[seat].clear());
        else if (e.type === 'guard' && !e.hit) excluded[e.target].add(e.guess);
    }
    return excluded;
}

// 見えていない札を、ビューと食い違わないように配り直した対局を作る（本物の対局は使わない）
function imagine(view, excluded, random) {
    const me = view.seat;
    const pool = [];
    unseenCounts(view).forEach((n, card) => { for (let i = 0; i < n; i++) pool.push(card); });
    const take = (weight) => {
        if (pool.length === 0) return null;
        const weights = pool.map(weight);
        let total = weights.reduce((a, b) => a + b, 0);
        if (total <= 0) return pool.splice(Math.floor(random() * pool.length), 1)[0];
        let r = random() * total;
        let i = 0;
        while (i < pool.length - 1 && (r -= weights[i]) >= 0) i++;
        return pool.splice(i, 1)[0];
    };
    const hands = view.players.map(p => {
        if (p.id === me) return [...view.hand];
        if (p.out) return [];
        if (p.known !== null) return [p.known];
        const countess = p.discards.at(-1) === COUNTESS;
        const card = take(c => (excluded[p.id].has(numberOf(c, view.premium)) ? 0 : countess && (c === KING || c === PRINCE) ? 3 : 1));
        return card === null ? [] : [card];
    });
    const deck = [];
    while (pool.length > 0 && deck.length < view.deckCount) deck.push(take(() => 1));
    const game = Object.create(Game.prototype);
    const bishop = view.phase === 'redraw' ? view.events.findLast(e => e.type === 'bishop') : null;
    Object.assign(game, {
        options: {}, random, premium: view.premium, tokensToWin: view.tokensToWin, round: view.round, winner: null,
        commands: [], events: [], eventSeq: view.eventSeq, lastError: null,
        players: view.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, tokens: p.tokens })),
        hands, deck, setAside: pool.length > 0 ? take(() => 1) : null, faceUp: [...view.faceUp],
        discards: view.players.map(p => [...p.discards]),
        out: view.players.map(p => p.out), protected: view.players.map(p => p.protected),
        knowledge: view.players.map(a => view.players.map(b => (a.id === me ? b.known : null))),
        jester: view.jester ? { ...view.jester } : null, forced: view.forced,
        phase: view.phase, current: bishop ? bishop.seat : view.current, redrawSeat: bishop ? view.current : null,
        ended: false
    });
    view.exposedTo.forEach(seat => { game.knowledge[seat][me] = view.hand[0]; });
    // ラウンドが終わったら、次を配らずに止める
    game.startRound = function () { this.ended = true; };
    return game;
}

// ラウンドの終わりまで、ふつうに近い打ち方で進める
function rollout(game, random) {
    for (let step = 0; step < 80 && !game.ended && !game.isOver(); step++) {
        const seat = game.actor();
        const view = createGameView(game, seat, { since: game.eventSeq });
        let command;
        if (view.phase === 'chancellor') command = chooseKeep(view, ROLLOUT, random);
        else if (view.phase === 'redraw') command = chooseRedraw(view, ROLLOUT, random);
        else {
            let best = null;
            for (const c of scoreCandidates(view, ROLLOUT, random)) if (!best || c.value > best.value) best = c;
            command = best?.command;
        }
        if (!command || !game.applyCommand(seat, command)) break;
    }
}

// 試し打ちの結果を me から見た値にする
function outcome(game, me, before) {
    const gains = game.players.map(p => p.tokens - before[p.id]);
    let value = gains[me] - Math.max(...gains.filter((_, seat) => seat !== me));
    if (game.isOver()) value += game.winner === me ? 2 : -2;
    return value;
}

function searchCandidates(view, random) {
    if (view.phase === 'chancellor') {
        return [...new Set(view.hand)].map(card => {
            const bottom = [...view.hand];
            bottom.splice(bottom.indexOf(card), 1);
            bottom.sort((a, b) => numberOf(a, view.premium) - numberOf(b, view.premium));
            return { command: { type: 'keep', card, bottom }, value: keepValue(numberOf(card, view.premium), view, false) };
        });
    }
    return scoreCandidates(view, LEVELS.strong, random);
}

function searchCommand(view, cfg) {
    const random = viewRandom(view);
    let candidates = searchCandidates(view, random);
    if (cfg.top) candidates = [...candidates].sort((a, b) => b.value - a.value).slice(0, cfg.top);
    if (candidates.length <= 1) return candidates[0]?.command ?? null;
    const excluded = ruledOut(view);
    const before = view.players.map(p => p.tokens);
    const playouts = cfg.playouts?.[view.players.length] ?? (view.players.length > 4 ? PLAYOUTS_LARGE : PLAYOUTS);
    const games = Math.max(cfg.playouts ? 2 : 8, Math.ceil(playouts / candidates.length));
    const totals = candidates.map(() => 0);
    for (let k = 0; k < games; k++) {
        // どの候補も、同じ配り直しと同じ乱数で比べる
        const seed = Math.floor(random() * 4294967296);
        candidates.forEach(({ command }, i) => {
            const own = createRandom(seed);
            const game = imagine(view, excluded, own);
            if (!game.applyCommand(view.seat, command)) {
                totals[i] -= 10;
                return;
            }
            rollout(game, own);
            totals[i] += outcome(game, view.seat, before);
        });
    }
    let best = null;
    candidates.forEach((c, i) => {
        const value = totals[i] / games + (cfg.weight ?? 0.1) * clamp(c.value, -3, 3);
        if (!best || value > best.value) best = { command: c.command, value };
    });
    return best.command;
}

// オンラインの「つよい」：人の番まで CPU の手を続けて計算するので、試し打ちを減らす
// 回数は人数ごと（多いほど1回が長く、CPU の手も続く）。見込みの高い手だけを試す
export const ONLINE_STRONG = { ...LEVELS.strong, playouts: [0, 0, 300, 200, 130, 52, 44, 40, 32], top: 4, weight: 0.3 };

// CPU の番なら 1 手打つ。打てたら true（CPU には自分のビューだけを渡す）
export function runCpuStep(game, levelOf = () => 'normal', { online = false } = {}) {
    if (game.isOver()) return false;
    const seat = game.actor();
    if (!game.players[seat].isCPU) return false;
    const view = createGameView(game, seat);
    const level = levelOf(seat);
    const id = Object.hasOwn(LEVELS, level) ? level : normalizeLevel(level);
    const command = chooseCommand(view, online && id === 'strong' ? ONLINE_STRONG : LEVELS[id]);
    if (command && game.applyCommand(seat, command)) return true;
    // 想定外の断りでも止めない：一番単純な手を順に試す
    return simpleCommands(view).some(c => game.applyCommand(seat, c));
}

export const isCpuTurn = game => !game.isOver() && game.players[game.actor()].isCPU;

// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(!game.isOver() && game.actor() === seat)) return null;
    return chooseCommand(createGameView(game, seat), LEVELS.strong);
}
