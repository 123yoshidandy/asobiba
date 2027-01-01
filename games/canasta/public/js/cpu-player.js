/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札・山札の並びはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（引く・山を取る・組を出す・捨てる）
 * - easy（やさしい）：ほとんど山札から引き、ときどき3枚そろった組だけを出し、札はでたらめに捨てる（ときどき黒の3）。上がりは狙わない
 * - normal（ふつう）：そろった組は出し、ペアとワイルドでも組を作る（ワイルドをすぐ使う）。山は、3枚以上たまっていたら、取れるときに取る。
 *   黒の3→点の高い単独札の順に捨てる（相手の組の数字かどうかは見ない）
 * - strong（つよい）：ワイルドは、はじめの組・カナスタを完成させるとき・相手が上がりに近いときのためにとっておき、ナチュラルのカナスタを狙う。
 *   山は、中身の価値（枚数・ワイルド・使える札）を見て取る。相手が出した組の数字・相手が持っている札の数字・山の大きさを見て、渡して危ない札を捨てない。
 *   山が大きいときは、黒の3で止める。上がれるときは、手札の点が大きくならないうちに上がる
 * - ハンド&フット：つよいは、ワイルドなしのカナスタになりそうな組にはワイルドを足さない。フットにいて上がれる形になったら、出せるだけ出す
 * - ヒントにも strong の決め方を使う（選んだ強さに左右されない）
 */

import {
    MELD_RANKS, MAX_WILDS, HF_TAKE, cardPoints, isWild, isBlack3, isCanasta, isNaturalCanasta, isJoker, meldCounts, evaluateMeld, pileTakeProblem, isFrozen,
    outProblem, hasBothBooks
} from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { name: 'easy', takeChance: 0.12, meldChance: 0.35, pairs: false, discard: 'random' },
    normal: { name: 'normal', takePile: 3, pairs: 'eager', discard: 'points', wilds: 'eager' },
    strong: { name: 'strong', takePile: 'value', pairs: 'smart', discard: 'danger', wilds: 'smart', block: true },
    random: { name: 'random', random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), profile);
}

// ヒント：おすすめの手（strong の決め方。操作する番でなければ null）
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), { ...PROFILES.strong });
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
    if (game.phase === 'draw') return game.applyCommand(seat, { type: 'draw' });
    const hand = game.players[seat].hand;
    return hand.some(c => game.applyCommand(seat, { type: 'discard', card: c }));
}

// ---- 決め方 ----

function decide(view, random, profile) {
    return view.phase === 'draw' ? chooseDraw(view, random, profile) : chooseMeldOrDiscard(view, random, profile);
}

const meOf = (view) => view.players[view.you];
const opponentOf = (view) => view.players[1 - view.you];
const isHf = (view) => view.variant === 'handfoot';
const outOk = (view, melds, restCount) => !outProblem({ melds, restCount, hf: isHf(view), inFoot: meOf(view).inFoot });

// 手札のナチュラルを、組にできる数字ごとにまとめる
function naturalsByRank(hand) {
    const map = new Map();
    for (const c of hand) {
        if (isWild(c) || !MELD_RANKS.includes(c[0])) continue;
        if (!map.has(c[0])) map.set(c[0], []);
        map.get(c[0]).push(c);
    }
    return map;
}

const wildsOf = (hand) => hand.filter(isWild).sort((a, b) => cardPoints(b) - cardPoints(a));
const groupPoints = (groups) => groups.reduce((sum, g) => sum + g.cards.reduce((s, c) => s + cardPoints(c), 0), 0);

// ワイルドを n 枚足してもよいか（足したあとも、本物のほうが多く、3枚まで）
const wildOk = (naturals, wilds) => wilds < naturals && wilds <= MAX_WILDS;

/**
 * 手札から、出す組を考える（出せるものがなければ空）
 * ctx：{ hand, melds, minMeld, baseline（すでに出すと決めた札の点）, skip（組にしない数字）, near（相手が上がりに近い）}
 */
function planGroups(ctx, profile) {
    const { hand, melds, minMeld, baseline = 0, skip = null, near = false, hf = false, inFoot = false } = ctx;
    const careful = hf && profile.name === 'strong' && profile.careful !== false;
    const ready = careful && inFoot && hasBothBooks(melds); // 上がれる形：出せるだけ出す
    const nat = naturalsByRank(hand);
    let wilds = wildsOf(hand);
    const groups = [];
    const used = new Set();
    const first = melds.length === 0;
    const eager = profile.wilds === 'eager' || near || ready;
    // ハンド&フットのつよいは、ワイルドなしの組を汚す前に、ほかにワイルドなしで育てる組があるかを見る
    const mayDirty = (meld, naturals) => {
        if (!careful || meldCounts(meld).wilds > 0) return true;
        if (isCanasta(meld)) return false;
        return melds.some(m => m !== meld && meldCounts(m).wilds === 0 && m.cards.length >= naturals);
    };
    const needDirty = careful && !melds.some(m => isCanasta(m) && !isNaturalCanasta(m));
    const take = (rank, cards) => {
        let g = groups.find(x => x.rank === rank);
        if (!g) {
            g = { rank, cards: [] };
            groups.push(g);
        }
        g.cards.push(...cards);
        cards.forEach(c => used.add(c));
    };
    const useWild = (rank, n) => {
        const picked = wilds.slice(0, n);
        wilds = wilds.slice(n);
        take(rank, picked);
    };
    // ①今ある組に、ナチュラルを足す。カナスタが近いときは、ワイルドで完成させる
    for (const meld of melds) {
        if (meld.rank === skip) continue;
        const have = nat.get(meld.rank) ?? [];
        const { naturals, wilds: w } = meldCounts(meld);
        if (have.length > 0) take(meld.rank, have);
        const size = meld.cards.length + have.length;
        const missing = 7 - size;
        if (!isCanasta(meld) && missing > 0 && missing <= wilds.length && wildOk(naturals + have.length, w + missing)
            && (profile.wilds === 'eager' || missing === 1 || near || ready || (needDirty && missing <= 3)) && mayDirty(meld, naturals + have.length)) useWild(meld.rank, missing);
        else if (isCanasta(meld) && eager && wilds.length > 0 && wildOk(naturals + have.length, w + 1) && (near || ready) && mayDirty(meld, naturals)) useWild(meld.rank, 1);
    }
    // ②3枚以上そろった数字は、新しい組にする
    const fresh = [...nat.entries()].filter(([rank]) => !melds.some(m => m.rank === rank) && rank !== skip);
    for (const [rank, cards] of fresh) if (cards.length >= 3) take(rank, cards);
    // ③ペアとワイルド。はじめの組の点が足りないときと、ワイルドをすぐ使う強さ・相手が上がりに近いときだけ
    const pairs = fresh.filter(([, cards]) => cards.length === 2).sort((a, b) => cardPoints(b[1][0]) - cardPoints(a[1][0]));
    const addPairs = () => {
        for (const [rank, cards] of pairs) {
            if (wilds.length === 0 || !wildOk(2, 1)) break;
            take(rank, cards);
            useWild(rank, 1);
        }
    };
    const enough = () => !first || groupPoints(groups) + baseline >= minMeld;
    // ハンド&フットのつよいは、ペアにワイルドを足さない（ワイルドは、カナスタの仕上げに使う）
    const pairMode = careful ? false : profile.pairs;
    if (pairMode === 'eager' || near || ready) addPairs();
    else if (pairMode === 'smart' && !enough()) addPairs();
    // ④はじめの組に点が足りなければ、出さない
    if (!enough()) return [];
    return groups.filter(g => g.cards.length > 0);
}

// 出す組を、判定に通る形に整える（手札が0・1枚になってしまうときは、小さい組から外す）。出せなければ null
function checkedGroups(view, groups) {
    const me = meOf(view);
    let list = groups.filter(g => g.cards.length > 0);
    for (let i = 0; i < 12 && list.length > 0; i++) {
        const result = evaluateMeld({ hand: view.hand, melds: me.melds, minMeld: me.minMeld }, list);
        if (result.ok) {
            if (outOk(view, result.melds, view.hand.length - result.used.length)) return list;
            list = [...list].sort((x, y) => x.cards.length - y.cards.length).slice(1);
        } else if (/はじめの組/.test(result.error)) {
            return null;
        } else {
            // 形が合わない組を1つ外して、やり直す
            const bad = list.findIndex(g => !evaluateMeld({ hand: view.hand, melds: me.melds, minMeld: 0 }, [g]).ok);
            list = list.filter((_, k) => k !== (bad >= 0 ? bad : list.length - 1));
        }
    }
    return null;
}

// ---- 山を取る ----

// 山を取るときの、上の札の組の作り方（手札から使う札）の候補
function takeOptions(view) {
    const me = meOf(view);
    const pile = view.discard;
    const top = pile.at(-1);
    if (top === undefined || MELD_RANKS.indexOf(top[0]) < 0) return [];
    const hf = isHf(view);
    const frozen = !hf && isFrozen(pile, me.melds);
    const same = view.hand.filter(c => !isWild(c) && c[0] === top[0]);
    const wilds = wildsOf(view.hand).reverse();    // 点の低いワイルドから
    const existing = me.melds.some(m => m.rank === top[0]);
    const list = [];
    if (hf) {
        if (same.length >= 2) list.push(same.slice(0, 2));
        if (same.length > 2) list.push(same);
    } else if (existing && !frozen) {
        list.push([]);
        if (same.length > 0) list.push(same);
    } else if (!existing) {
        if (same.length >= 2) {
            list.push(same.slice(0, 2));
            if (same.length > 2) list.push(same);
        }
        if (!frozen && same.length >= 1 && wilds.length >= 1) list.push([same[0], wilds[0]]);
    }
    return list.map(cards => ({ rank: top[0], cards }));
}

// 山を取る手（組を含む）を作る。取れなければ null
function takeCommand(view, profile, near, extraWilds = 0) {
    const me = meOf(view);
    const pile = view.discard;
    const top = pile.at(-1);
    let best = null;
    const added = wildsOf(view.hand).reverse().slice(0, extraWilds);
    if (added.length < extraWilds) return null;
    for (const base of takeOptions(view)) {
        const option = { rank: base.rank, cards: [...base.cards, ...added.filter(c => !base.cards.includes(c))] };
        const rest = view.hand.filter(c => !option.cards.includes(c));
        const baseline = option.cards.reduce((sum, c) => sum + cardPoints(c), 0) + cardPoints(top);
        const hf = isHf(view);
        const others = planGroups({ hand: rest, melds: me.melds, minMeld: me.minMeld, baseline: hf ? baseline - cardPoints(top) : baseline, skip: top[0], near, hf, inFoot: me.inFoot }, profile)
            .filter(g => g.rank !== top[0]);
        // はじめの組は、この1回の操作で点を満たす
        const groups = [option, ...(me.melds.length === 0 ? others : [])];
        if (pileTakeProblem({ pile, melds: me.melds, hf }, groups)) continue;
        const result = evaluateMeld({ hand: view.hand, melds: me.melds, minMeld: me.minMeld, top, hf }, groups);
        if (!result.ok) continue;
        const restCount = view.hand.length - result.used.length + (hf ? Math.min(HF_TAKE, pile.length) : pile.length) - 1;
        if (!outOk(view, result.melds, restCount)) continue;
        if (!best || result.points > best.points) best = { groups, points: result.points };
    }
    return best;
}

// 山を取れる手のうち、いちばん点の高いもの（画面の「山を取る」で、札を選んでいないときに使う）。取れなければ null
export function findTake(view) {
    let take = takeCommand(view, PROFILES.normal, false);
    // はじめの組で点が足りないときは、上の札の組にワイルドを足して届くかも調べる（少ない枚数から。CPU の打ち方は変えない）
    for (let n = 1; !take && meOf(view).melds.length === 0 && n <= MAX_WILDS; n++) take = takeCommand(view, PROFILES.normal, false, n);
    return take ? take.groups : null;
}

// 山の価値（取って得か）
function pileValue(view) {
    const me = meOf(view);
    const pile = isHf(view) ? view.discard.slice(-HF_TAKE) : view.discard;
    const wilds = pile.filter(isWild).length;
    const natural = pile.filter(c => !isWild(c) && c[0] !== '3').length;
    const extends_ = me.melds.some(m => m.rank === pile.at(-1)[0]);
    return natural * 1 + wilds * 3 + (extends_ ? 2 : 0) + pile.length * 0.5;
}

function chooseDraw(view, random, profile) {
    const stock = { type: 'draw' };
    const opp = opponentOf(view);
    const near = profile.name === 'strong' && opp.count <= 5;
    if (profile.random) {
        const t = takeCommand(view, PROFILES.normal, false);
        return t && random() < 0.5 ? { type: 'takePile', groups: t.groups } : stock;
    }
    if (view.discard.length === 0) return stock;
    if (profile.takeChance !== undefined && random() >= profile.takeChance) return stock;
    const take = takeCommand(view, profile, near);
    if (!take) return stock;
    if (profile.takePile === 'value') {
        const value = pileValue(view);
        const need = view.discard.length <= 2 ? 3.5 : 3;
        const small = view.discard.length < 3 && !meOf(view).melds.some(m => m.rank === view.discard.at(-1)[0]);
        if (value < need || (small && meOf(view).melds.length > 0 && value < 5)) return stock;
    } else if (typeof profile.takePile === 'number') {
        const extend = meOf(view).melds.some(m => m.rank === view.discard.at(-1)[0]);
        if (view.discard.length < profile.takePile && !extend) return stock;
    }
    return { type: 'takePile', groups: take.groups };
}

// ---- 出す・捨てる ----

function chooseMeldOrDiscard(view, random, profile) {
    const me = meOf(view);
    const opp = opponentOf(view);
    const near = profile.name === 'strong' && opp.count <= 5;
    if (profile.random) {
        const plan = random() < 0.5 ? checkedGroups(view, planGroups({ hand: view.hand, melds: me.melds, minMeld: me.minMeld, hf: isHf(view), inFoot: me.inFoot }, PROFILES.normal)) : null;
        return plan ? { type: 'meld', groups: plan } : { type: 'discard', card: view.hand[Math.floor(random() * view.hand.length)] };
    }
    if (profile.meldChance === undefined || random() < profile.meldChance) {
        const plan = checkedGroups(view, planGroups({ hand: view.hand, melds: me.melds, minMeld: me.minMeld, near, hf: isHf(view), inFoot: me.inFoot }, profile));
        if (plan && plan.length > 0) return { type: 'meld', groups: plan };
    }
    return { type: 'discard', card: pickDiscard(view, random, profile, near) };
}

function pickDiscard(view, random, profile, near) {
    const me = meOf(view);
    const opp = opponentOf(view);
    const hand = view.hand;
    const canasta = me.melds.some(isCanasta);
    if (hand.length === 1) return hand[0];
    if (profile.discard === 'random') {
        const blacks = hand.filter(isBlack3);
        if (blacks.length > 0 && random() < 0.4) return blacks[0];
        return hand[Math.floor(random() * hand.length)];
    }
    // ハンド&フットは、山を取るのにナチュラル2枚が要るので、捨て札の危なさより、手札の整理を優先する
    const style = isHf(view) && profile.discard === 'danger' ? profile.hfDiscard ?? 'points' : profile.discard;
    const rankCount = new Map();
    hand.forEach(c => rankCount.set(c[0], (rankCount.get(c[0]) ?? 0) + 1));
    const oppMeldRanks = new Set(opp.melds.map(m => m.rank));
    const oppKnown = new Set(opp.known.map(c => c[0]));
    const oppThrown = new Set(opp.thrown.map(c => c[0]));
    const pileSize = view.pileCount;
    const myMeldRanks = new Set(me.melds.map(m => m.rank));
    const scored = hand.map(card => {
        let keep = 0;
        if (isWild(card)) keep += isJoker(card) ? 1100 : 1000;
        else if (isBlack3(card)) keep -= 100;
        else {
            const n = rankCount.get(card[0]) ?? 1;
            if (myMeldRanks.has(card[0])) keep += 60;
            if (n >= 2) keep += (profile.pairWeight ?? 25) * (n - 1);
            keep -= cardPoints(card) * (style === 'points' ? 1 : 0.6);
        }
        if (style === 'danger' && !isWild(card) && !isBlack3(card)) {
            // 渡して危ない札：相手が出した組の数字（山が大きいほど危ない）・相手が持っている札の数字
            if (oppMeldRanks.has(card[0])) keep += 8 + 6 * Math.min(pileSize, 10);
            if (oppKnown.has(card[0])) keep += 14 + 2 * Math.min(pileSize, 10);
            if (oppThrown.has(card[0])) keep -= 8;
            // 上がりに近いとき・自分の手札が重いときは、点の高い札を先に出す
            if (near) keep -= cardPoints(card);
            if (!canasta && hand.length <= 3) keep -= 5;
        }
        if (profile.block && isBlack3(card) && pileSize >= 5 && opp.melds.length > 0) keep -= 200;
        return { card, keep };
    });
    scored.sort((a, b) => a.keep - b.keep || cardPoints(b.card) - cardPoints(a.card) || (a.card < b.card ? -1 : 1));
    return scored[0].card;
}
