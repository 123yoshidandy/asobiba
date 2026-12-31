/**
 * CPU の手を決める（DOM に依存しない）
 * 使うのは、その席のビュー（自分の手札・両方のコートとドロップ・枚数）だけ。相手の手札や山札の並びは見ない
 * 試合の乱数は使わず、迷いは、ビューから作った別の乱数を使う
 *
 * 強さ
 * - やさしい：足りるかどうかを数えず、でたらめに選ぶ。スキルとイベントもほとんど使わない
 * - ふつう：レシーブが足りる札の中から、次の攻撃がいちばん高くなる組を選ぶ。先は読まない
 * - つよい：見えない札を配り直した試合を何通りも作り、候補の手から次のセットの終わりまで進めて、結果がいちばん良い手を選ぶ
 * - ヒント：つよいと同じ
 */

import { CARDS, DECKS, DECK_KEYS, POINT, deckCards, nameOf, schoolOf } from './cards.js';
import { MAX_EVENTS, DECK_SIZE } from './deck-rules.js';
import { applyMove, hasArea, blockGroups, canEnter, canPlayEvent, cloneMatch, gutsOf, isSearchTarget, legalMoves, moveError, pointOf, skillCards, topOf } from './match.js';
import { createGameView } from './game-view.js';
import { createRandom, hashSeed, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = { easy: { kind: 'easy' }, normal: { kind: 'normal' }, strong: { kind: 'strong' }, hint: { kind: 'strong' } };
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const SEARCH = { candidates: 10, rollouts: 360 };   // つよい：読む候補の数と、試す試合の合計

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const pick = (list, random) => list[Math.floor(random() * list.length)];
// 重なりを除く（先に出た順。短い並びは、Set を作るより速い）
function unique(list) {
    const found = [];
    for (let i = 0; i < list.length; i++) if (!found.includes(list[i])) found.push(list[i]);
    return found;
}
const best = (list, score) => {
    let found = null;
    let high = -Infinity;
    for (const item of list) {
        const value = score(item);
        if (value > high) [found, high] = [item, value];
    }
    return found;
};

// ---- 札の見積もり ----

// ほかの段に回したときの値打ち（出し惜しみに使う）
const WORTH = CARDS.map(c => (c.event ? 2.5 : Math.max((POINT.receive[c.code] ?? 0) * 0.55, POINT.attack[c.code] * 0.8, POINT.toss[c.code] * 1.6) + (c.skill ? 0.6 : 0)));

// 札の番号ごとの、イベントの種類（イベントでなければ null）
const EVENT_KIND = CARDS.map(c => (c.event ? c.kind : null));
function countKind(hand, kind) {
    let n = 0;
    for (let i = 0; i < hand.length; i++) if (EVENT_KIND[hand[i]] === kind) n++;
    return n;
}

const opEnough = (m, skill) => skill.opMin === undefined || (m.op?.value ?? 0) >= skill.opMin;
// 自分が登場したあとに、費用にする札が残るか
const barred = (m, code) => m.now.noMB && CARDS[code].position === 'MB';
const canDrop = (side, skill) => side.hand.filter(c => !skill.discardSchool || schoolOf(c, skill.discardSchool)).length > 1;

// スキルとイベントを使ったときの、レシーブの上限
function receivePower(m, code) {
    const side = m.sides[m.turn];
    const { skill } = CARDS[code];
    let power = POINT.receive[code];
    if (skill?.area === 'receive' && skill.plus && !m.now.muted && opEnough(m, skill) && (skill.discard ? canDrop(side, skill) : side.court.receive.length >= skill.guts)) power += skill.plus;
    // 手札のキャラのスキル（登場する札とは別の札）と、ブースターのイベント
    for (let i = 0, skip = side.hand.indexOf(code); i < side.hand.length; i++) {
        if (i === skip) continue;
        const other = side.hand[i];
        const extra = CARDS[other].skill;
        if (extra?.kind === 'hand' && schoolOf(code, extra.handSchool)) power += extra.handPlus;
    }
    power += countKind(side.hand, 'neko') + countKind(side.hand, 'connect');
    if (schoolOf(code, '烏野')) power += countKind(side.hand, 'manager') + Math.min(1, countKind(side.hand, 'forward')) * 2;
    if (schoolOf(code, '青葉城西')) power += m.now.rally + countKind(side.hand, 'strong') * (side.hand.length <= 4 ? 2 : 1);
    if (schoolOf(code, '稲荷崎')) power += countKind(side.hand, 'finalist');
    if (schoolOf(code, '青葉城西')) power += countKind(side.hand, 'captain');
    power += countKind(side.hand, 'hands');
    for (let i = countKind(side.hand, 'lookUp'); i > 0; i--) power += power + 1 <= 4 ? 2 : 1;
    return power;
}

// 登場したあとのガッツは、今のエリアの枚数と同じ。toss は、アタックを出すときのトスキャラ
function boostOf(m, area, code, toss = null) {
    const { skill } = CARDS[code];
    const side = m.sides[m.turn];
    if (!skill?.plus || !hasArea(skill, area) || side.court[area].length < (skill.guts ?? 0)) return 0;
    if (skill.needToss && (toss === null || nameOf(toss) !== skill.needToss)) return 0;
    if (skill.paidSchool && side.court[area].filter(c => schoolOf(c, skill.paidSchool)).length < skill.guts) return 0;
    if (skill.bottom && side.hand.length < 2) return 0;
    if (m.now.muted && area === 'toss') return 0;
    if (skill.handMax !== undefined && side.hand.length - 1 > skill.handMax) return 0;
    if (skill.needTossSchool && (toss === null || !schoolOf(toss, skill.needTossSchool) || CARDS[toss].position !== skill.needTossPosition)) return 0;
    if (!opEnough(m, skill) || (skill.discardSchool && !canDrop(side, skill))) return 0;
    const behind = skill.behind && side.sets.length < m.sides[1 - m.turn].sets.length ? skill.behind : 0;
    return skill.plus + behind + (skill.foeAttack || skill.foeBlockLimit ? 1.2 : 0);
}
const tossPower = (m, code) => POINT.toss[code] + boostOf(m, 'toss', code);
const attackPower = (m, code, toss = topOf(m.sides[m.turn].court.toss)) => POINT.attack[code] + boostOf(m, 'attack', code, toss);

// 手札（used を除く）から、トスとアタックのいちばん高い組。足りなければ、その分だけ低く見る
function bestPlan(m, hand, receiver, toss = null) {
    const names = unique(hand).filter(code => !CARDS[code].event);
    const attackers = names.filter(code => POINT.attack[code] !== null && !barred(m, code));
    let high = { value: -9, toss, attack: null };
    for (const t of toss === null ? names.filter(code => POINT.toss[code] !== null) : [toss]) {
        if (toss === null && nameOf(t) === nameOf(receiver)) continue;
        const setValue = tossPower(m, t) - (toss === null ? WORTH[t] * 0.12 : 0);
        if (setValue - 6 > high.value) high = { value: setValue - 6, toss: t, attack: null };
        for (const a of attackers) {
            if (nameOf(a) === nameOf(t)) continue;
            if (toss === null && a === t) continue;
            const value = setValue + attackPower(m, a, t) - WORTH[a] * 0.12;
            if (value > high.value) high = { value, toss: t, attack: a };
        }
    }
    return high;
}

const without = (hand, code) => {
    const rest = hand.slice();
    rest.splice(rest.indexOf(code), 1);
    return rest;
};

// ---- ふつうの打ち方（つよいの読みの中でも使う） ----

function receiveScore(m, code) {
    const hand = m.sides[m.turn].hand;
    const need = m.op.value - POINT.receive[code];
    return bestPlan(m, without(hand, code), code).value - Math.max(0, need) * 0.7 - WORTH[code] * 0.25;
}

const receivers = (m) => unique(m.sides[m.turn].hand).filter(code => POINT.receive[code] !== null && POINT.receive[code] !== undefined && receivePower(m, code) >= m.op.value);

// ブロックの組が届くときの点。届かなければ −Infinity
function blockScore(m, cards) {
    const side = m.sides[m.turn];
    const guts = side.court.block.length;
    let sum = cards.reduce((n, code) => n + POINT.block[code], 0) - m.now.centerDown;
    let bonus = 0;
    if (cards.some(code => nameOf(code) === '黒尾 鉄朗')) sum += countKind(side.hand, 'hands');
    const { skill } = CARDS[cards[0]];
    if (skill?.plusIf && guts >= skill.guts && [...Object.values(side.court).map(topOf), ...cards].some(c => c !== null && nameOf(c) === skill.plusIf)) sum += skill.plus;
    // ドシャット：条件つきの強制スキルはガッツが要らず、相手のオフェンスが低いときだけ働く
    if (skill?.kind === 'shut' && (skill.opMax === undefined ? guts >= skill.guts : m.op.value <= skill.opMax)) bonus += 4;
    if (guts >= 1 && skill?.kind === 'read' && m.op.value <= 4) bonus += 1.2;
    const attacker = topOf(side.court.attack);
    if (sum < m.op.value && attacker !== null && CARDS[attacker].skill?.kind === 'join' && gutsOf(side, 'attack') >= 2
        && !cards.includes(attacker) && cards.length < m.now.blockLimit) sum += POINT.block[attacker];
    // 届かなくても、ブロックを飛ばすスキルが使えれば、レシーブに回れる
    if (sum < m.op.value) {
        if (skill?.kind !== 'skip' || !opEnough(m, skill) || guts < skill.guts) return -Infinity;
        const need = m.op.value - (skill.minus ?? 0) - (skill.rally ?? 0);
        if (!side.hand.some(code => !cards.includes(code) && POINT.receive[code] >= need)) return -Infinity;
        return -1 - WORTH[cards[0]] * 0.3;
    }
    return bonus - cards.length * 1.6 - cards.reduce((n, code) => n + WORTH[code], 0) * 0.3;
}

function bestBlock(m) {
    let found = null;
    let high = -Infinity;
    for (const cards of blockGroups(m)) {
        const value = blockScore(m, cards);
        if (value > high) [found, high] = [cards, value];
    }
    return { cards: found, value: high };
}

// 引き直し：同じ札の3枚目から先、余分なイベント、どの段でも弱い札を戻す
function mulliganCards(hand) {
    const back = [];
    const seen = {};
    let events = 0;
    let setters = 0;
    for (const code of hand) {
        seen[code] = (seen[code] ?? 0) + 1;
        if (CARDS[code].event) {
            if (++events > 1) back.push(code);
        } else if (POINT.toss[code] > 0 && ++setters <= 2 && seen[code] <= 2) continue;
        else if (seen[code] > 2 || WORTH[code] < 2) back.push(code);
    }
    return back;
}

function enterMove(m) {
    const side = m.sides[m.turn];
    const list = unique(side.hand).filter(code => canEnter(m, code));
    const enter = (code) => (code === null ? { type: 'lost' } : { type: 'enter', cards: [code] });
    if (m.phase === 'serve') return enter(best(list, code => POINT.serve[code] + boostOf(m, 'serve', code) - WORTH[code] * 0.5));
    if (m.phase === 'block') {
        const { cards } = bestBlock(m);
        return cards ? { type: 'enter', cards } : enter(best(list, code => -WORTH[code]));
    }
    if (m.phase === 'receive') {
        const able = receivers(m);
        // 届かないセットは、いらない札を置いてガッツにしてから落とす（どのみち6枚まで引ける）
        return enter(able.length ? best(able, code => receiveScore(m, code)) : best(list, code => -WORTH[code]));
    }
    if (m.phase === 'toss') {
        const plan = bestPlan(m, side.hand, topOf(side.court.receive));
        return enter(plan.toss ?? best(list, code => tossPower(m, code)));
    }
    return enter(best(list, code => attackPower(m, code) - WORTH[code] * 0.12));
}

const cheapest = (hand) => best(unique(hand), code => -WORTH[code]);

function skillMove(m) {
    const side = m.sides[m.turn];
    const { skill } = CARDS[m.queue[0]];
    const cards = skillCards(m, m.queue[0]);
    const use = (yes) => ({ type: 'skill', use: yes, card: yes && cards ? cheapest(cards) : null });
    if (skill.kind === 'join' || skill.kind === 'skip') return use(pointOf(m) < m.op.value);
    // 相手の手札を引き直させるのは、相手の手札が多いときだけ
    if (skill.kind === 'refresh' && m.sides[1 - m.turn].hand.length < 6) return use(false);
    // 払った札の学校がそろわないと意味がないスキルは、そろうときだけ
    if (skill.paidSchool) return use(side.court[m.phase].slice(0, -1).filter(c => schoolOf(c, skill.paidSchool)).length >= skill.guts);
    // レシーブは、足りないときだけ（1枚引けるものは使う）
    if (skill.area === 'receive' && skill.plus) return use(pointOf(m) < m.op.value);
    return use(true);
}

function freeMove(m) {
    const { hand } = m.sides[m.turn];
    const short = ['receive', 'block'].includes(m.phase) && pointOf(m) < m.op.value;
    // 手札のキャラは、足りないときだけ使う
    const events = unique(hand).filter(code => canPlayEvent(m, code) && (short || CARDS[code].event));
    const charas = hand.filter(code => !CARDS[code].event).length;
    // レシーブとブロックのイベントは、足りないときか、キャラが足りないときに使う。ほかは引ける分だけ得なので使う
    if (!events.length || (['receive', 'block'].includes(m.phase) && !short && charas >= 2)) return { type: 'next' };
    return { type: 'event', card: events[0] };
}

// 効果の中の選択：戻せる札は戻し、いちばん要らない札を下に置き、引ける方を選ぶ
function chooseMove(m) {
    const { kind, options } = m.choice;
    const side = m.sides[m.turn];
    let pick = options[0];
    if (kind === 'bottom' || kind === 'drop') pick = cheapest(options);
    else if (kind === 'option') pick = 'tossDown';
    else if (kind === 'recover') pick = best(options, code => WORTH[code]);
    // 引くと手札が4枚になって、レシーブが届かなくなるときは引かない
    else if (kind === 'draw') pick = !(side.hand.length === 3 && pointOf(m) + 2 >= m.op.value && pointOf(m) + 1 < m.op.value);
    return { type: 'choose', pick };
}

function quickMove(m, random) {
    switch (m.wait) {
    case 'mulligan': return { type: 'mulligan', cards: mulliganCards(m.sides[m.turn].hand) };
    case 'mode': {
        const block = bestBlock(m);
        const able = receivers(m).length > 0;
        return { type: 'mode', mode: block.cards && (!able || block.value > -1.5 + random() * 2 - 1) ? 'block' : 'receive' };
    }
    case 'enter': return enterMove(m);
    case 'skill': return skillMove(m);
    case 'free': return freeMove(m);
    case 'choose': return chooseMove(m);
    default: {
        const { deck } = m.sides[m.turn];
        return { type: 'look', card: best(unique(deck.slice(0, m.look)).filter(isSearchTarget), code => WORTH[code]) };
    }
    }
}

function easyMove(m, random) {
    const moves = legalMoves(m);
    if (m.wait === 'enter') {
        const enters = moves.filter(x => x.type === 'enter');
        return enters.length ? pick(enters, random) : moves.at(-1);
    }
    if (['skill', 'free', 'look'].includes(m.wait)) return random() < 0.15 ? pick(moves, random) : moves.at(-1);
    return pick(moves, random);
}

// ---- つよい ----

// 中身の分からないデッキ（相手の自作）の見えない札は、見えた札の学校の札を混ぜて、枚数だけ作る
function guessUnseen(seen, count, random) {
    const teams = new Set(seen.map(code => CARDS[code].team));
    const pool = shuffle(CARDS.filter(c => !teams.size || teams.has(c.team)).flatMap(c => [c.code, c.code, c.code, c.code]), random);
    const allowed = Math.round(count * MAX_EVENTS / DECK_SIZE);
    let events = 0;
    const picked = pool.filter(code => !CARDS[code].event || ++events <= allowed);
    return Array.from({ length: count }, (_, i) => picked[i % picked.length]);
}

// ビューから試合の状態を作る。見えない札（相手の手札・両方の山札とセットカード）は混ぜて配る
function matchFromView(view, random) {
    const sides = view.players.map((p) => {
        const mine = p.id === view.you;
        const shown = [...Object.values(p.court), p.wing, p.drop, p.events].flat();
        const list = mine && view.myDeck ? view.myDeck.slice() : DECKS[p.deckKey] ? deckCards(p.deckKey) : null;
        const unseen = list ?? guessUnseen(shown, p.handCount + p.deckCount + p.setCount, random);
        const drop = (code) => {
            const at = unseen.indexOf(code);
            if (at >= 0) unseen.splice(at, 1);
        };
        if (list) {
            shown.forEach(drop);
            if (mine) [...view.hand, ...view.look].forEach(drop);
        }
        shuffle(unseen, random);
        const hand = mine ? view.hand.slice() : unseen.splice(0, p.handCount);
        const sets = unseen.splice(0, p.setCount);
        return {
            deck: mine ? [...view.look, ...unseen] : unseen, hand, sets, drop: p.drop.slice(), events: p.events.slice(),
            court: Object.fromEntries(Object.entries(p.court).map(([area, list]) => [area, list.slice()])), wing: p.wing.slice(), next: { ...p.next }
        };
    });
    return {
        sides, first: view.first, turn: view.turn, phase: view.phase, wait: view.wait, set: view.set, turns: view.turns,
        op: view.op && { ...view.op }, mods: { ...view.mods }, now: { ...view.now }, shut: view.shut, queue: view.queue.slice(),
        look: view.look.length, judge: view.judge, over: null,
        choice: view.choice && { ...view.choice, options: view.choice.options.slice() }, sealed: view.sealed.slice(), shown: view.shown, debt: view.debt
    };
}

const gutsTotal = (side) => Object.values(side.court).reduce((n, list) => n + Math.min(4, Math.max(0, list.length - 1)), 0);

// 次のセットの終わりまで進めて、残りのセットカードの差で比べる
function playOut(m, seat, random) {
    const until = m.set + 2;
    for (let i = 0; i < 400 && !m.over && m.set < until; i++) applyMove(m, quickMove(m, random), { random });
    if (m.over) return m.over.winner === seat ? 4 : -4;
    const [me, foe] = [m.sides[seat], m.sides[1 - seat]];
    return me.sets.length - foe.sets.length + (gutsTotal(me) - gutsTotal(foe)) * 0.03;
}

// 読む候補。多すぎる段（ブロックの組・レシーブ・トス・アタック）は、見込みのある順に絞る
function candidates(m, random) {
    const picked = quickMove(m, random);
    const all = legalMoves(m).filter(x => x.type !== 'lost' || (m.wait === 'enter'));
    if (all.length <= SEARCH.candidates) return all;
    const quick = moveError(m, picked) ? all[0] : picked;
    const score = (move) => {
        if (move.type !== 'enter') return -50;
        if (m.phase === 'block') return blockScore(m, move.cards);
        if (m.phase === 'receive') return receivePower(m, move.cards[0]) >= m.op.value ? receiveScore(m, move.cards[0]) : -20 - WORTH[move.cards[0]];
        if (m.phase === 'toss') return bestPlan(m, without(m.sides[m.turn].hand, move.cards[0]), null, move.cards[0]).value;
        return attackPower(m, move.cards[0]);
    };
    const key = JSON.stringify(quick);
    const ranked = all.map(move => ({ move, value: score(move) })).sort((a, b) => b.value - a.value).map(x => x.move);
    return [quick, ...ranked.filter(move => JSON.stringify(move) !== key)].slice(0, SEARCH.candidates);
}

function searchMove(view, random) {
    const base = matchFromView(view, random);
    if (view.wait === 'mulligan') return quickMove(base, random);
    const list = candidates(base, random).map(move => ({ move, sum: 0 }));
    if (list.length === 1) return list[0].move;
    const samples = Math.ceil(SEARCH.rollouts / list.length);
    for (let i = 0; i < samples; i++) {
        const dealt = matchFromView(view, random);
        const seed = Math.floor(random() * 2 ** 32);
        for (const item of list) {
            const m = cloneMatch(dealt);
            const own = createRandom(seed);
            applyMove(m, item.move, { random: own });
            item.sum += playOut(m, view.you, own);
        }
    }
    return best(list, x => x.sum).move;
}

// ビューから手を決める。打てる番でなければ null
export function decide(view, level = 'normal') {
    const kind = PROFILES[level]?.kind ?? normalizeLevel(level);
    if (view.you === null || view.you === undefined || !view.actors.includes(view.you)) return null;
    const random = createRandom(hashSeed(JSON.stringify([view.you, view.set, view.turns, view.phase, view.wait, view.hand, view.logCount])));
    // 持ち込みを待つ間に CPU に替わった席は、既製のデッキを出す
    if (view.wait === 'deck') return { type: 'deck', preset: pick(DECK_KEYS, random) };
    if (kind === 'strong') return searchMove(view, random);
    const m = matchFromView(view, random);
    return kind === 'easy' ? easyMove(m, random) : quickMove(m, random);
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined || game.isOver() || !game.actors().includes(seat)) return false;
    const command = decide(createGameView(game, seat), profile.kind);
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = legalMoves(game.match).find(move => !moveError(game.match, move));
    return fallback ? game.applyCommand(seat, fallback) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return decide(createGameView(game, seat), 'hint');
}

