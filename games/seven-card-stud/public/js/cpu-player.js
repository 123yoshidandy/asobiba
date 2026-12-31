/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の伏せ札はのぞかない。表の札と、賭け方だけを手がかりにする）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 手の強さ（strengthOf）：その手が、同じ枚数のランダムな手の何割に勝つか（0〜1）。役ごとの出やすさの表に、役の中の数字の大きさを足して出す
 * - 相手に勝つ確率（equity）は、ポットオッズ（コールに出す額 ÷ コールしたあとのポット）と比べて、降りる・続ける・上げるを決める
 *
 * - ラズ（view.razz）では、良い（低い）手ほど強さが高い。役の表の代わりに、同じ枚数のランダムな手を固定の種で引いて比べる
 *
 * - easy（やさしい）は、降りずについていき、強い手では上げず、弱い手で賭けることがある（表の札も、ポットオッズも見ない）。ときどきでたらめな手も打つ
 * - normal（ふつう）は、相手の表向きの札（ペアが見えているか・高い札が並ぶか）と、ポットオッズで判断する。自分の手には、これから来る札の伸びも少し見込む。判断に少し揺れがある
 * - strong（つよい）は、見えている札（自分の札・全員の表の札・降りた人の表の札）を除いた残りから、相手の伏せ札と、これから配られる札を何十回も引いて、
 *   最後に勝てる割合を数える。賭けてきた相手は、強い伏せ札を持っていると読んで、引き直しで強い側を選ぶ。
 *   よく上げる席や、上げて見せた手が弱かった席の賭けは軽く読む（trustIn。全員に見える記録だけを使う）。
 *   ときどきブラフ（弱い手で、強そうな表の札を見せて賭ける）を使う。ヒントは、ブラフも賭け方の記録も使わない
 */

import { DECK, CARDS_EACH, evaluateBest, evaluateLow, evaluatorFor, lowValue, rankValue, suitOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { simple: true, wild: 0.25 },
    normal: { visible: true, noise: 0.1 },
    strong: { samples: 56, model: true, bluff: 0.18 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    if (profile.model) view.habits = game.habits;
    return decide(view, cpuRandom(game.options.seed, game.commands.length, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, simplest(game.legalFor(seat)));
}

// ---- 手の強さ ----

// 役ごとの「それより弱い手の割合」と、その役の出る割合。枚数ごとに分ける
// 3・4枚は、ペア・ツーペア・スリーカード・フォーカードだけ（組み合わせを数えて出した）
// 5枚は 2,598,960 通り、7枚は 133,784,560 通り（いちばん強い5枚で役を決める）での出現数から。6枚は、5枚と7枚の平均
const TABLES = {
    3: { below: [0, 0.8282, 0.9976, 0.9976, 0.9976, 0.9976, 0.9976, 0.9976, 0.9976, 0.9976], width: [0.8282, 0.1694, 0, 0.0024, 0, 0, 0, 0, 0, 0] },
    4: { below: [0, 0.6761, 0.9804, 0.9908, 0.9908, 0.9908, 0.9908, 0.99995, 0.99995, 0.99995], width: [0.6761, 0.3043, 0.0104, 0.0092, 0, 0, 0, 0.00005, 0, 0] },
    5: { below: [0, 0.501177, 0.923746, 0.971274, 0.992402, 0.996327, 0.998292, 0.999733, 0.999973, 0.999987], width: [0.501177, 0.422569, 0.047528, 0.021128, 0.003925, 0.001965, 0.001441, 0.00024, 0.000014, 0.000013] },
    7: { below: [0, 0.174118, 0.612343, 0.847298, 0.895597, 0.941791, 0.972046, 0.998007, 0.999688, 0.999967], width: [0.174118, 0.438225, 0.234955, 0.048299, 0.046194, 0.030255, 0.025961, 0.001681, 0.000279, 0.0000323] }
};
TABLES[6] = {
    below: TABLES[5].below.map((v, i) => (v + TABLES[7].below[i]) / 2),
    width: TABLES[5].width.map((v, i) => (v + TABLES[7].width[i]) / 2)
};

const tableFor = (count) => TABLES[Math.min(7, Math.max(3, count))];

// 役の中の大きさ（0〜1）。決め手の最初の数字で見る
const within = (ev) => Math.min(1, Math.max(0, ((ev.tiebreak[0] ?? 2) - 2) / 12));

// 評価（evaluateBest）と、持っている枚数から、強さ（0〜1）を出す
export function strengthOf(ev, count) {
    const table = tableFor(count);
    return table.below[ev.category] + table.width[ev.category] * within(ev);
}

// ラズの手の強さ：同じ枚数のランダムな手の、何割より良いか。比べる手は、枚数ごとに1回だけ作る（固定の種）
const LOW_SAMPLES = 2000;
const lowTables = new Map();
function lowStrength(cards) {
    let table = lowTables.get(cards.length);
    if (!table) {
        const random = createRandom(0x52415A5A + cards.length);
        const deck = [...DECK];
        table = Array.from({ length: LOW_SAMPLES }, () => {
            for (let i = 0; i < cards.length; i++) {
                const j = i + Math.floor(random() * (deck.length - i));
                [deck[i], deck[j]] = [deck[j], deck[i]];
            }
            return evaluateLow(deck.slice(0, cards.length)).score;
        }).sort((a, b) => a - b);
        lowTables.set(cards.length, table);
    }
    const score = evaluateLow(cards).score;
    // score より小さい数と、以下の数の中ほど
    const count = (test) => {
        let lo = 0;
        let hi = table.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (test(table[mid])) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };
    return (count(v => v < score) + count(v => v <= score)) / 2 / table.length;
}

// いまの札（1〜7枚）の、役としての強さ
export const madeStrength = (cards, razz = false) => (razz ? lowStrength(cards) : strengthOf(evaluateBest(cards), cards.length));

// 「上位○%」（画面に出す）
export const topPercent = (s) => Math.max(1, Math.round((1 - s) * 100));

// ---- 勝つ確率 ----

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
// 自分の強さ s が、平均 mu・幅 w（mu±w に散らばる）の相手を上回る確率
const beat = (s, mu, w) => {
    const lo = Math.max(0, mu - w);
    const hi = Math.min(1, mu + w);
    return clamp((s - lo) / Math.max(1e-6, hi - lo), 0.01, 0.99);
};

// 自分の札と、降りていない相手
const ownCards = (view) => [...view.down, ...view.players[view.you].up];
const opponentsOf = (view) => view.players.filter(p => p.id !== view.you && p.inHand);

// これから来る札で、強さがどれだけ伸びるか（ふつうの見込み）。後のストリートほど、いまの強さに近づく
const REALIZE = { 3: 0.5, 4: 0.65, 5: 0.8, 6: 0.92, 7: 1 };

// フラッシュ・ストレートの待ち（4枚そろい）への加点。後のストリートほど小さい
function drawBonus(cards, street) {
    if (street >= 7) return 0;
    const left = (CARDS_EACH - cards.length) / 4;
    let bonus = 0;
    const suits = new Map();
    cards.forEach(c => suits.set(suitOf(c), (suits.get(suitOf(c)) ?? 0) + 1));
    const flushHeld = Math.max(0, ...suits.values());
    if (flushHeld >= 5) return 0;
    if (flushHeld === 4) bonus += 0.08 * Math.min(1, left + 0.4);
    else if (flushHeld === 3 && cards.length <= 4) bonus += 0.025;
    const values = [...new Set(cards.map(rankValue))].sort((a, b) => a - b);
    for (let i = 0; i + 3 < values.length; i++) {
        if (values[i + 3] - values[i] <= 4) bonus += 0.05 * Math.min(1, left + 0.4);
    }
    return Math.min(0.12, bonus);
}

// ふつう：相手の表の札だけを見た、勝つ確率の見込み
// 相手の強さは、表の札の組み合わせ（ペアが見えているか・高い札が並ぶか）から見込む。伏せ札・賭け方は読まない
export function visibleEquity(view) {
    const cards = ownCards(view);
    const razz = !!view.razz;
    const s = 0.5 + (madeStrength(cards, razz) - 0.5) * REALIZE[view.street] + (razz ? 0 : drawBonus(cards, view.street));
    // 表が1枚のときの見込み：ふつうは高い札ほど強い。ラズは低い札ほど強い
    const single = (card) => (razz ? (13 - lowValue(card)) / 12 : (rankValue(card) - 2) / 12);
    return opponentsOf(view).reduce((eq, p) => {
        const showing = p.up.length >= 2 ? madeStrength(p.up, razz) : 0.4 + 0.2 * single(p.up[0]);
        const mu = clamp(0.5 + 0.4 * (showing - 0.5), 0.3, 0.8);
        return eq * beat(s, mu, 0.5);
    }, 1);
}

// 相手の賭けを、強い手のしるしとしてどれだけ信じるか（0〜1）。全員に見える記録（view.habits）から出す。記録がなければ 1
// よく上げる席、上げて見せた手が弱かった席ほど小さくする。回数が少ないうちは、ふつうの打ち方の割合（prior）に寄せるので 1 のまま
export const TRUST = { minTurns: 12, raise: 0.35, raiseWeight: 12, raiseFrom: 0.42, raiseSpan: 0.22, weak: 0.3, weakWeight: 6, weakFrom: 0.45, weakSpan: 0.3 };
export function trustIn(habit, t = TRUST) {
    if (!habit || habit.turns < t.minTurns) return 1;
    const raise = (habit.raises + t.raise * t.raiseWeight) / (habit.turns + t.raiseWeight);
    const weak = (habit.weak + t.weak * t.weakWeight) / (habit.shows + t.weakWeight);
    return clamp(1 - (raise - t.raiseFrom) / t.raiseSpan, 0, 1) * clamp(1 - (weak - t.weakFrom) / t.weakSpan, 0, 1);
}

// つよい：見えない札（相手の伏せ札・これから配られる札）を引いて、最後に勝てる割合を数える
// 賭けてきた相手（bets が多い）は、伏せ札を何通りか引いたうちの、強い手の側を選ぶ（強いから賭けてきた、と読む）
// ただし、よく上げる席の賭けは、その分だけ軽く見る（trustIn）
export function monteCarloEquity(view, random, samples, model = true) {
    const mine = ownCards(view);
    const foes = opponentsOf(view);
    if (foes.length === 0) return 1;
    const evaluateHand = evaluatorFor(view.razz);
    const seen = new Set(mine);
    view.players.forEach(p => p.up.forEach(c => seen.add(c)));
    const base = DECK.filter(card => !seen.has(card));
    const pool = new Array(base.length);
    const trust = foes.map(p => trustIn(view.habits?.[p.id]));
    let wins = 0;
    for (let t = 0; t < samples; t++) {
        for (let i = 0; i < base.length; i++) pool[i] = base[i];
        let left = base.length;
        const draw = () => {
            const i = Math.floor(random() * left);
            const card = pool[i];
            pool[i] = pool[--left];
            pool[left] = card;
            return card;
        };
        const giveBack = (card) => { pool[left++] = card; };
        const finals = foes.map((p, f) => {
            // 引き直しの回数が半端になるときは、その割合で1回多く引く
            const read = model ? Math.min(3, p.bets) * trust[f] : 0;
            const tries = 1 + Math.floor(read) + (read % 1 && random() < read % 1 ? 1 : 0);
            let hole = null;
            let holeScore = -1;
            for (let k = 0; k < tries; k++) {
                const candidate = Array.from({ length: p.downCount }, draw);
                const score = evaluateHand([...p.up, ...candidate]).score;
                if (score > holeScore) {
                    if (hole) hole.forEach(giveBack);
                    hole = candidate;
                    holeScore = score;
                } else {
                    candidate.forEach(giveBack);
                }
            }
            return [...p.up, ...hole];
        });
        const mineFinal = [...mine];
        while (mineFinal.length < CARDS_EACH) mineFinal.push(draw());
        const mineScore = evaluateHand(mineFinal).score;
        let best = -1;
        let ties = 0;
        finals.forEach(cards => {
            while (cards.length < CARDS_EACH) cards.push(draw());
            const score = evaluateHand(cards).score;
            if (score > best) {
                best = score;
                ties = 1;
            } else if (score === best) {
                ties++;
            }
        });
        if (mineScore > best) wins += 1;
        else if (mineScore === best) wins += 1 / (ties + 1);
    }
    return wins / samples;
}

// ---- 賭け ----

// 意図（'fold'・'passive'・'aggressive'）を、いま打てる手にする
function finalize(legal, intent) {
    if (intent === 'fold' && legal.fold) return { type: 'fold' };
    if (intent === 'aggressive') {
        if (legal.bet !== null) return { type: 'bet' };
        if (legal.raise !== null) return { type: 'raise' };
    }
    return simplest(legal);
}

// いちばん単純な手（チェックできればチェック、なければコール、できなければ降りる）
function simplest(legal) {
    if (legal.check) return { type: 'check' };
    if (legal.call !== null) return { type: 'call' };
    return { type: 'fold' };
}

// 打てる手のうち、でたらめに1つ
function randomMove(legal, random) {
    const moves = [];
    if (legal.fold) moves.push({ type: 'fold' });
    if (legal.check) moves.push({ type: 'check' });
    if (legal.call !== null) moves.push({ type: 'call' });
    if (legal.bet !== null) moves.push({ type: 'bet' });
    if (legal.raise !== null) moves.push({ type: 'raise' });
    return moves[Math.floor(random() * moves.length)];
}

// やさしい：降りるのが苦手で、弱い手でもコールしてついていく。強い手のときは上げずに受け身で、弱い手で賭けることがある
function simpleBet(view, s, random) {
    const { legal } = view;
    if (legal.call !== null) {
        if (s >= 0.95) return 'passive';
        return s < 0.3 && random() < 0.3 ? 'aggressive' : 'passive';
    }
    return s < 0.45 && random() < 0.5 ? 'aggressive' : 'passive';
}

// 勝つ確率とポットオッズで決める。意図を返す
function oddsBet(view, equity, profile) {
    const { legal } = view;
    const n = opponentsOf(view).length;
    const fair = 1 / (n + 1);
    if (legal.call !== null) {
        const odds = legal.call / (view.pot + legal.call);
        if (equity < odds * (profile.foldFactor ?? 1)) return 'fold';
        return equity > fair + (profile.raiseMargin ?? 0.15) ? 'aggressive' : 'passive';
    }
    return equity > fair + (profile.betMargin ?? 0.08) ? 'aggressive' : 'passive';
}

// ブラフ（つよいだけ）：誰も賭けていない後半に、自分の表の札が相手より強そうに見えるなら、手が弱くても賭ける。相手が少ないときだけ
function showy(view, intent, profile, random) {
    const { legal } = view;
    if (intent !== 'passive' || view.street < 5 || !legal.check || legal.bet === null) return intent;
    const foes = opponentsOf(view);
    if (foes.length === 0 || foes.length > 2 || random() >= profile.bluff) return intent;
    const mineUp = madeStrength(view.players[view.you].up, view.razz);
    const foeUp = Math.max(...foes.map(p => madeStrength(p.up, view.razz)));
    return mineUp >= 0.6 && mineUp > foeUp + 0.1 ? 'aggressive' : intent;
}

// ビューから手を決める（その席から見える情報だけ）。戻り値：{ command, equity }（equity は、やさしい・でたらめでは null）
// profile.hint：ヒントのとき（ブラフを使わない）
export function plan(view, random, profile = PROFILES.normal) {
    const { legal } = view;
    if (profile.random) return { command: randomMove(legal, random), equity: null };
    if (profile.wild && random() < profile.wild) return { command: randomMove(legal, random), equity: null };
    if (profile.simple) return { command: finalize(legal, simpleBet(view, madeStrength(ownCards(view), view.razz), random)), equity: null };
    let equity = profile.model
        ? monteCarloEquity(view, random, profile.samples, true)
        : visibleEquity(view);
    if (profile.noise) equity = clamp(equity + (random() * 2 - 1) * profile.noise, 0, 1);
    let intent = oddsBet(view, equity, profile);
    if (profile.model && !profile.hint) intent = showy(view, intent, profile, random);
    return { command: finalize(legal, intent), equity };
}

export const decide = (view, random, profile = PROFILES.normal) => plan(view, random, profile).command;

// ヒント：人が操作する番に、CPU（つよい）が選ぶ手と、いまの手の役・勝てる見込みを返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない。CPU の強さの設定には左右されない
export function adviceFromView(view) {
    if (!view || view.phase === 'end' || view.you === null || view.turn !== view.you) return null;
    const random = cpuRandom(view.pot * 131 + view.down.length, view.moves ?? 0, view.you);
    const { command, equity } = plan(view, random, { ...PROFILES.strong, samples: 160, hint: true });
    const ev = evaluatorFor(view.razz)(ownCards(view));
    return { command, label: ev.label, name: ev.name, equity, top: view.street === CARDS_EACH ? topPercent(madeStrength(ownCards(view), view.razz)) : null };
}

export const suggestFromView = (view) => adviceFromView(view)?.command ?? null;

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logTotal, events: false }));
}
