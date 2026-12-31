/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（自分の手札、全員の場とプリン）だけを見て決める。ほかの人の手札や選んだ札はのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * ふつう：札ごとに「取ったら点がどれだけ増えそうか」を見積もり、一番よい札を取る
 *   天ぷら・刺身はそろう見込み（残りの番の数と、手札の同じ札）、餃子は増える点、にぎりはわさびの有無、
 *   わさびはあとでにぎりを載せられる見込み、巻き寿司はほかの人との差で順位が上がるか、プリンは最後の順位、
 *   箸は残りの番が多いほど高く見る。2枚目も十分に高ければ、箸で2枚取る
 *   ふつうは、半分ほどの番は2番目によく見える札を取る（大きな得は見落とさない）
 * つよい：ふつうの見積もりから迷いをなくし、（3人以上は、札の種類ごとの重み KIND_WEIGHT も掛けて）手札を渡す次の人の得も見る（4人以上は重め）。2人のときは、さらに先読みする：
 *   相手が今持っている手札は、自分が前の番に渡した手札なので、わかる（渡した手札の記憶は seenHands。自分が見た手札と、表にした札だけから決まる）。
 *   自分の札ごとに、相手の取り方（見積もりの高い札ほど選びやすい）を何通りか試し、そのあとは双方が見積もりの一番よい札を取り続けて、
 *   ラウンドの終わりの点差（プリンの見込みを含む）が一番よい札を選ぶ。最初の番など、相手の手札がわからないときは、見積もりだけで選ぶ
 * やさしい：ほとんど手札から無作為に取る（箸も無作為）。ときどき（約15%）だけ、ふつうと同じ手を打つ
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { CARDS } from './cards.js';
import { makiScores, makiIcons, puddingScores, countOf, scoreRound } from './scoring.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };

// 旧い強さの名前（hard・expert・practice など）を今の3つに読み替える。保存・部屋の復元・画面の選択で使う
export const normalizeLevel = createNormalizeLevel();
// やさしいが、ふつうと同じ手を打つ割合（残りは手札から無作為）
const EASY_SENSIBLE = 0.15;
// つよいが、次の人への値打ちをどれだけ見るか。2人のとき（DENY）は、渡した手札から相手が取れる一番よい札の値打ち。3人以上（DENY_NEXT）は、その札自体の値打ち
const DENY = 0.6;
const DENY_NEXT = 0.4;
// 4人以上は、次の人への値打ちを重く見る（次の人の邪魔をする相手がいても、点の伸びる札を渡しすぎない。3人は重くすると今より弱くなる。4人以上も重くしすぎると、天ぷら・刺身をそろえる相手に弱くなる）
const DENY_NEXT_MANY = 0.5;
// 先読みで、相手が札を選ぶ確率の鋭さ（小さいほど、見積もりの一番高い札に絞る）
const OPPONENT_TEMP = 1.5;
const DUMPLING = [0, 1, 3, 6, 10, 15];
// ふつうのうっかり（ヒントでは入れない）。noise：迷い（0〜この値を足して比べる）／second：2番目によく見える札を取る割合。
// keep 点以上の札（刺身の3枚目・わさびに載るイカ）は見落とさない
export const CARELESS = { noise: 0.3, second: 0.55, keep: 8 };

const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 場に1枚足したあとの場（わさびとにぎりの扱いも合わせる）
function addCard(tableau, card) {
    const next = tableau.map(c => ({ ...c }));
    if (CARDS[card].nigiri) {
        const w = next.find(c => c.type === 'wasabi' && !c.nigiri);
        if (w) {
            w.nigiri = card;
            return next;
        }
    }
    next.push(card === 'wasabi' ? { type: 'wasabi', nigiri: null } : { type: card });
    return next;
}

// 札 card を取ったら、点がどれだけ増えそうか（ふつう）
// future：この札のあとに取れる枚数。hand：この札を除いた手札
function baseValue(view, tableau, card, future, hand) {
    const me = view.players[view.you];
    const others = view.players.filter(p => p.id !== view.you);
    const same = hand.filter(c => c === card).length;
    switch (card) {
        case 'tempura': {
            const c = countOf(tableau, 'tempura');
            return c % 2 === 1 ? 5 : 5 * clamp(future * 0.12 + same * 0.15, 0, 0.75);
        }
        case 'sashimi': {
            const r = countOf(tableau, 'sashimi') % 3;
            if (r === 2) return 10;
            if (r === 1) return 10 * clamp(future * 0.08 + same * 0.12, 0, 0.6);
            return 10 * clamp((future - 1) * 0.05 + same * 0.08, 0, 0.4);
        }
        case 'dumpling': {
            const c = Math.min(5, countOf(tableau, 'dumpling'));
            const now = DUMPLING[Math.min(5, c + 1)] - DUMPLING[c];
            return now + (c < 4 ? clamp(future * 0.15, 0, 1.5) : 0);
        }
        case 'egg': case 'salmon': case 'squid': {
            const wasabi = tableau.some(c => c.type === 'wasabi' && !c.nigiri);
            return CARDS[card].nigiri * (wasabi ? 3 : 1);
        }
        case 'wasabi': {
            if (tableau.some(c => c.type === 'wasabi' && !c.nigiri)) return 0.5;
            const nigiriLater = hand.filter(c => CARDS[c].nigiri).length;
            return future >= 2 ? 3 + nigiriLater * 0.4 : (future === 1 ? 1.2 : 0);
        }
        case 'maki1': case 'maki2': case 'maki3': {
            // ラウンドの終わりの数を見積もって比べる（ほかの人もこれから巻き寿司を取る）。順位は確実でないので割り引く
            const icons = [makiIcons(tableau) + future * 0.3, ...others.map(o => makiIcons(o.tableau) + future * 0.4)];
            const before = makiScores(icons)[0];
            icons[0] += CARDS[card].maki;
            const after = makiScores(icons)[0];
            return (after - before) * 0.6 + CARDS[card].maki * 0.4;
        }
        case 'pudding': {
            const counts = [me.puddings + countOf(tableau, 'pudding'), ...others.map(o => o.puddings + countOf(o.tableau, 'pudding'))];
            const before = puddingScores(counts)[0];
            counts[0] += 1;
            const after = puddingScores(counts)[0];
            const late = view.round / 3;
            return 1.2 + (after - before) * (0.4 + 0.5 * late);
        }
        case 'chopsticks':
            return future >= 4 ? 2.2 : (future >= 2 ? 1 : 0);
        default:
            return 0;
    }
}

// 札の種類ごとの重み（つよい・3人以上）。見積もりに掛ける。ふつうは 1。つよい対ふつうの勝率を測って決めた
// （天ぷらは、そろわないまま終わりやすいので低く。わさび・プリン・餃子は取り負けやすいので高く。箸は2枚取りの機会が少ないので低く）
const KIND_WEIGHT = { tempura: 0.5, wasabi: 2, pudding: 1.5, dumpling: 1.3, chopsticks: 0.3 };
const kindOf = (card) => (CARDS[card].nigiri ? 'nigiri' : (/^maki/.test(card) ? 'maki' : card));
const STRONG_W = KIND_WEIGHT;
export function cardValue(view, tableau, card, future, hand, strong = false) {
    const v = baseValue(view, tableau, card, future, hand);
    return strong ? v * (STRONG_W[kindOf(card)] ?? 1) : v;
}

// ---- 渡した手札の記憶（2人のとき） ----
// 2人のとき、相手が今持っている手札は、自分が前の番に渡した手札（前の番の手札から、取った札を除いたもの）。
// 自分が見た手札と、全員の取った札（表にしたあとは公開）だけから決まるので、ほかの人の手札をのぞくことにはならない
const seenHands = new WeakMap();

function remember(game, seat, view, hand) {
    if (!seenHands.has(game)) seenHands.set(game, new Map());
    seenHands.get(game).set(`${seat}:${view.round}:${view.turn}`, [...hand]);
}

// 相手が今持っている手札。わからなければ null（最初の番、途中から CPU が引き継いだときなど）
export function passedHand(game, seat, view) {
    const prev = seenHands.get(game)?.get(`${seat}:${view.round}:${view.turn - 1}`);
    const reveal = view.events.find(e => e.type === 'reveal' && e.round === view.round && e.turn === view.turn - 1);
    if (!prev || !reveal) return null;
    const shown = reveal.cards[seat];
    const rest = [...prev];
    for (const card of shown) {
        const i = rest.indexOf(card);
        if (i < 0) return null;
        rest.splice(i, 1);
    }
    if (shown.length === 2) rest.push('chopsticks'); // 使った箸は手札に戻って、次の人へ渡る
    return rest.length === view.players[seat].hand.length ? rest : null;
}

// ---- 手を選ぶ ----

export function chooseCommand(game, seat, level = game.players[seat].cpuLevel ?? 'normal', careless = true) {
    level = normalizeLevel(level);
    const view = createGameView(game, seat);
    const me = view.players[seat];
    if (view.phase !== 'pick' || me.picked) return null;
    const rand = cpuRandom(game, seat);
    const hand = me.hand;
    remember(game, seat, view, hand);
    const kinds = [...new Set(hand)];
    if (level === 'easy') {
        // ほとんど手札から無作為に取る（箸も無作為）。ときどきだけ、ふつうと同じ手を打つ
        if (rand() < EASY_SENSIBLE) return chooseCommand(game, seat, 'normal');
        const first = kinds[Math.floor(rand() * kinds.length)];
        const command = { type: 'pick', card: first };
        if (view.canUseChopsticks && hand.length > 1 && rand() < 0.3) {
            const rest = [...hand];
            rest.splice(rest.indexOf(first), 1);
            command.second = rest[Math.floor(rand() * rest.length)];
        }
        return command;
    }
    const slips = careless && level !== 'strong';
    const noise = level === 'strong' ? 0 : (careless ? CARELESS.noise : 0.3);
    const future = hand.length - 1;
    const without = (list, card) => {
        const rest = [...list];
        rest.splice(rest.indexOf(card), 1);
        return rest;
    };
    // つよい：手札を渡す次の人にとっての値打ちも見て、相手に渡したくない札を先に取る（取らずに渡すと相手が得をする札）
    const next = view.players[(seat + 1) % view.players.length];
    const oppBest = (list) => Math.max(0, ...[...new Set(list)].map(k => cardValue(view, next.tableau, k, list.length - 1, without(list, k))));
    const deny = (c) => {
        if (level !== 'strong') return 0;
        // 2人：渡した手札から相手が取れる一番よい札の値打ちを引く（取らずに渡すと、その分だけ相手が得をする）
        if (view.players.length === 2) return -DENY * oppBest(without(hand, c));
        // 3人以上：取らずに渡すと相手が得をする札を先に取る
        return /^maki|^pudding$/.test(c) ? 0 : (view.players.length >= 4 ? DENY_NEXT_MANY : DENY_NEXT) * Math.max(0, cardValue(view, next.tableau, c, future, without(hand, c)));
    };
    const scored = kinds.map(c => ({ c, v: cardValue(view, me.tableau, c, future, without(hand, c), level === 'strong' && view.players.length > 2) + deny(c) + rand() * noise }))
        .sort((a, b) => b.v - a.v);
    let first = scored[0].c;
    if (slips && scored.length > 1 && scored[0].v < CARELESS.keep && rand() < CARELESS.second) first = scored[1].c;
    if (level === 'strong' && view.players.length === 2) {
        const passed = passedHand(game, seat, view);
        if (passed) first = lookaheadPick(view, hand, passed);
    }
    const command = { type: 'pick', card: first };
    if (view.canUseChopsticks) {
        // 1枚目を置いたあとの場で、2枚目を選び直す。箸を手放す分（あとで使える見込み）より得なら使う
        const tableau = addCard(me.tableau, first);
        const rest = without(hand, first);
        const second = [...new Set(rest)].map(c => ({ c, v: cardValue(view, tableau, c, future - 1, without(rest, c)) }))
            .sort((a, b) => b.v - a.v)[0];
        const keepValue = future >= 3 ? 2 : 0.5;
        if (second && second.v >= 2.5 && second.v > keepValue) command.second = second.c;
    }
    return command;
}

// ---- 先読み（2人） ----
const without0 = (list, card) => { const rest = [...list]; rest.splice(rest.indexOf(card), 1); return rest; };

function simView(round, tabs, puds, k) {
    return { you: k, round, players: tabs.map((tab, id) => ({ id, tableau: tab, puddings: puds[id] })) };
}

function greedyPick(round, tabs, puds, k, hand) {
    const v = simView(round, tabs, puds, k);
    let best = null;
    for (const c of new Set(hand)) {
        const val = cardValue(v, tabs[k], c, hand.length - 1, without0(hand, c));
        if (!best || val > best.val) best = { c, val };
    }
    return best.c;
}

function endDiff(round, tabs, puds) {
    const s = scoreRound(tabs);
    const counts = tabs.map((tab, i) => puds[i] + countOf(tab, "pudding"));
    const ps = puddingScores(counts);
    const w = 0.4 + 0.5 * (round / 3);
    return s[0].total - s[1].total + (ps[0] - ps[1]) * w;
}

// 自分が a、相手が b を取ったあと、お互いに見積もりの一番よい札を取り続けて、ラウンドの終わりの点差を返す
function rollout(round, tabs0, puds, X, Y, a, b) {
    let tabs = tabs0.map(t => t.map(c => ({ ...c })));
    let hx = X, hy = Y;
    let ca = a, cb = b;
    for (;;) {
        tabs[0] = addCard(tabs[0], ca);
        tabs[1] = addCard(tabs[1], cb);
        const nx = without0(hy, cb);
        const ny = without0(hx, ca);
        hx = nx; hy = ny;
        if (hx.length === 0) break;
        if (hx.length === 1) { tabs[0] = addCard(tabs[0], hx[0]); tabs[1] = addCard(tabs[1], hy[0]); break; }
        ca = greedyPick(round, tabs, puds, 0, hx);
        cb = greedyPick(round, tabs, puds, 1, hy);
    }
    return endDiff(round, tabs, puds);
}

export function lookaheadPick(view, X, Y) {
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    const tabs = [me.tableau, opp.tableau];
    const puds = [me.puddings, opp.puddings];
    const vo = simView(view.round, [opp.tableau, me.tableau], [opp.puddings, me.puddings], 0);
    const oppVals = [...new Set(Y)].map(c => ({ c, v: cardValue(vo, opp.tableau, c, Y.length - 1, without0(Y, c)) }));
    const temp = OPPONENT_TEMP;
    const top = Math.max(...oppVals.map(o => o.v));
    const wsum = oppVals.reduce((s, o) => s + Math.exp((o.v - top) / temp), 0);
    oppVals.forEach(o => { o.w = Math.exp((o.v - top) / temp) / wsum; });
    let best = null;
    for (const a of new Set(X)) {
        let ev = 0;
        for (const o of oppVals) if (o.w > 0.01) ev += o.w * rollout(view.round, tabs, puds, X, Y, a, o.c);
        if (!best || ev > best.ev) best = { a, ev };
    }
    return best.a;
}

// ---- ヒント ----

// 人の席のおすすめの手。CPU（ふつう）と同じ判断を、その席のビューだけで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCommand(game, seat, 'normal', false);
}

// ---- 進める ----

export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 選ぶのを待っている CPU に1枚選ばせる。思わぬ形なら、手札の最初の札で進める
export function runCpuStep(game, seat = nextCpuSeat(game), level) {
    if (seat === null) return null;
    const command = chooseCommand(game, seat, level);
    if (command && game.applyCommand(seat, command)) return command;
    const fallback = { type: 'pick', card: game.players[seat].hand[0] };
    return game.applyCommand(seat, fallback) ? fallback : null;
}
