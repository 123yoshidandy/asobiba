/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札・山札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（クリブに出す・札を出す・次へ）
 * - easy（やさしい）：クリブに出す札も、出す札も、ほとんどでたらめ（ときどき、ふつうの選び方をする）
 * - normal（ふつう）：クリブには、手札4枚の点が最も高くなるように2枚を出す（クリブの得失は考えない）。
 *   ペギングは、その場で最も点が入る札を出す（同じなら、でたらめ）。ときどき（5%）考えずに出す
 * - strong（つよい）：クリブに出す2枚を、期待値で選ぶ。手札4枚は、まだ見えていないスターター（46枚）の平均の点で比べ、
 *   クリブは、親なら自分に入る点・親でなければ相手に入る点を、相手の2枚とスターターを見えていない札から引いた見本で見積もって足し引きする。
 *   ペギングは、その場の点から、相手が次に出して取れそうな点（見えていない札の確率から見積もる）を引いて選ぶ
 * - ヒントにも strong の決め方を使う（選んだ強さに左右されない）
 */

import { DECK, COUNT_LIMIT, cardValue, pegPoints, scoreHand } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { name: 'easy', crib: 'random', play: 'random', sensible: 0.15 },
    normal: { name: 'normal', crib: 'hand', play: 'greedy', blunder: 0.05 },
    strong: { name: 'strong', crib: 'expect', play: 'expect' },
    random: { name: 'random', crib: 'random', play: 'random', sensible: 0 }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export function normalizeLevel(id) {
    if (id === 'easy' || id === 'practice' || id === 'novice') return 'easy';
    if (id === 'strong' || id === 'hard' || id === 'expert' || id === 'master') return 'strong';
    return 'normal';
}

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    return decide(view, cpuRandom(game, seat), profile);
}

// ヒント：おすすめの手（strong の決め方。操作する番でなければ null）
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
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
    if (game.phase === 'show') return game.applyCommand(seat, { type: 'next' });
    const hand = game.players[seat].hand;
    if (game.phase === 'crib') return game.applyCommand(seat, { type: 'crib', cards: hand.slice(0, 2) });
    return game.applyCommand(seat, { type: 'play', card: hand.find(c => game.count + cardValue(c) <= COUNT_LIMIT) });
}

// ---- 決め方 ----

function decide(view, random, profile) {
    if (view.phase === 'crib') return { type: 'crib', cards: chooseCrib(view, random, profile) };
    if (view.phase === 'play') return { type: 'play', card: choosePlay(view, random, profile) };
    return { type: 'next' };
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

// 最も大きい値の候補から、でたらめに1つ（値が同じなら、先に見つけたものに偏らないように）
function best(candidates, score, random) {
    let top = -Infinity;
    let found = [];
    for (const c of candidates) {
        const s = score(c);
        if (s > top + 1e-9) {
            top = s;
            found = [c];
        } else if (Math.abs(s - top) <= 1e-9) found.push(c);
    }
    return pick(found, random);
}

// 6枚から2枚を選ぶ組み合わせ（出す2枚と、残す4枚）
function discardOptions(hand) {
    const options = [];
    for (let i = 0; i < hand.length; i++) {
        for (let j = i + 1; j < hand.length; j++) {
            options.push({ give: [hand[i], hand[j]], keep: hand.filter((_, k) => k !== i && k !== j) });
        }
    }
    return options;
}

function chooseCrib(view, random, profile) {
    const options = discardOptions(view.hand);
    const level = profile.crib;
    if (level === 'random' && random() >= (profile.sensible ?? 0)) return pick(options, random).give;
    if (level === 'expect') {
        const dealer = view.dealer === view.you;
        const seen = new Set(view.hand);
        const starters = DECK.filter(c => !seen.has(c));
        // クリブは、相手の2枚とスターターを見えていない札から引いた見本（どの組み合わせにも同じ見本）で数える
        const samples = Array.from({ length: CRIB_SAMPLES }, () => sampleCards(starters, 3, random));
        const value = ({ give, keep }) => {
            const hand = starters.reduce((sum, s) => sum + scoreHand(keep, s).total, 0) / starters.length;
            const crib = samples.reduce((sum, [a, b, starter]) => sum + scoreHand([...give, a, b], starter, { crib: true }).total, 0) / samples.length;
            return hand + (dealer ? 1 : -1) * crib;
        };
        return best(options, value, random).give;
    }
    return best(options, ({ keep }) => scoreHand(keep, null).total, random).give;
}

const CRIB_SAMPLES = 40;

// 重ならないように n 枚を引く
function sampleCards(cards, n, random) {
    const pool = [...cards];
    const drawn = [];
    for (let i = 0; i < n; i++) drawn.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    return drawn;
}

function choosePlay(view, random, profile) {
    const legal = view.hand.filter(c => view.count + cardValue(c) <= COUNT_LIMIT);
    const sequence = view.sequence.map(s => s.card);
    const immediate = (card) => pegPoints([...sequence, card]).total;
    const level = profile.play;
    if (legal.length === 1) return legal[0];
    if (level === 'random' && random() >= (profile.sensible ?? 0)) return pick(legal, random);
    if (level === 'greedy') {
        if (random() < (profile.blunder ?? 0)) return pick(legal, random);
        return best(legal, immediate, random);
    }
    if (level === 'expect') return best(legal, expectedPlay(view, sequence, immediate), random);
    return best(legal, immediate, random);
}

// 見えていない札（相手の手札・山札・クリブ）から、相手が次に出して取れそうな点を見積もる。
// 見えていない札は、どれも同じ確率（相手の残り枚数 / 見えていない札の数）で、相手の手札にあるとみなす
function expectedPlay(view, sequence, immediate) {
    const known = new Set([...view.hand, ...view.myCrib, ...view.players.flatMap(p => p.played)]);
    if (view.starter) known.add(view.starter);
    const unseen = DECK.filter(c => !known.has(c));
    const opp = view.players[1 - view.you];
    const chance = unseen.length > 0 ? Math.min(1, opp.count / unseen.length) : 0;
    return (card) => {
        const points = immediate(card);
        const after = [...sequence, card];
        const count = after.reduce((sum, c) => sum + cardValue(c), 0);
        let reply = 0;
        if (count < COUNT_LIMIT) {
            for (const c of unseen) {
                if (count + cardValue(c) > COUNT_LIMIT) continue;
                reply += chance * pegPoints([...after, c]).total;
            }
        }
        // 31になって場が流れるときは、相手の返しはない。出し切るときの1点（ラスト）は、残りの札が少ないほうへ寄せる
        const rest = view.hand.length - 1;
        return points - (count === COUNT_LIMIT ? 0 : reply) + (rest === 0 ? 0.6 : 0) + cardValue(card) * 0.02;
    };
}
