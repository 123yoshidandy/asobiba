/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・山札の並び・捨て札の山の中は見ない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 方針：カードの値打ちを「今の点＋これから点になる見込み」で見積もり、引くカードを選ぶ。2枚組は出せるだけ出す
 *         ラウンドの終わりは、自分の点と、相手の見えている点・手札の枚数から見積もった点を比べて決める
 * - つよい：打てる手ごとに、ラウンドの終わりまでの試し打ちで選ぶ（上の見積もりは、候補の元と試し打ちの中で使う。手数の上限は SEARCH、オンラインは ONLINE_SEARCH）
 */

import Game, { CARDS, TYPES, duoEffect, allCards, END_THRESHOLD } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom, hashSeed, shuffle } from './random.js';
import { cardPoints, colorBonus, countTypes } from './scoring.js';
import { DECK_SIZE, COLLECT_POINTS, MULTIPLIERS } from './cards.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

// 強さ。easy（やさしい）・normal（ふつう）・strong（つよい）は画面で選べる
// noise：見積もりの揺れ／stopAt：ストップを考え始める点／lead：ラストチャンスに必要な見積もりの差／rash：7点で早めに止める割合
// easy は通る手からほぼ無作為に選ぶ（random）。sensible の確率でだけ、ふつうの手を選ぶ
// search：上の見積もりの手を元に、打てる手ごとに試し打ちして選ぶ（つよい。試し打ちの中の手は、この行の値と同じ見積もり）
export const PROFILES = {
    easy: { random: true, sensible: 0.15 },
    // ふつうは見積もりの揺れを大きくして、つよいとの差をはっきりさせる（2026-12）
    normal: { noise: 1.2, stopAt: 9, lead: 3, rash: 0.1, potential: 1 },
    strong: { noise: 0.05, stopAt: 9, lead: 3, rash: 0, potential: 1, search: true }
};
// ヒント（おすすめの手）は、前のふつうの値のまま変えない
const HINT = { noise: 0.35, stopAt: 9, lead: 3, rash: 0.1, potential: 1 };
export { CPU_LEVELS };
export const CPU_LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 旧い強さの id（保存・部屋の設定に残っているもの）を今の3段階に直す
export const normalizeLevel = createNormalizeLevel();

// CPU が操作する番か。ラウンドの結果は、全員が CPU のときだけ CPU が進める（人がいれば、人が結果を見て進める）
export function isCpuTurn(game) {
    if (game.phase === 'end') return false;
    if (game.phase === 'roundEnd') return game.players.every(p => p.isCPU);
    return game.players[game.current].isCPU;
}

// 判断用の乱数。ゲームの状態（シード・手数・席）だけから決まるので、同じ場面では同じ手になる
function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const profileOf = (game, seat) => PROFILES[normalizeLevel(game.players[seat].cpuLevel)];

export function chooseCpuCommand(game, seat = game.current, profile = profileOf(game, seat), search = SEARCH) {
    const view = createGameView(game, seat);
    if (profile.search && view.phase !== 'roundEnd') return searchCommand(view, seat, profile, search);
    return decide(view, seat, cpuRandom(game, seat), profile);
}

// 人の席のおすすめの手（ヒント）。前のふつうと同じ判断（HINT）を、その席のビューだけで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.phase === 'end' || game.phase === 'roundEnd' || seat !== game.current) return null;
    return chooseCpuCommand(game, seat, HINT);
}

// CPU に1手打たせる。決めた手が断られたら、通る手を順に試す（必ず前に進める）
export function runCpuStep(game, seat = game.current, profile, search) {
    if (game.phase === 'end') return false;
    if (game.phase !== 'roundEnd' && seat !== game.current) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile, search);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return simpleCommands(game, seat).some(c => game.applyCommand(seat, c));
}

// 今の場面で試せる手の一覧（通るとは限らない）。CPU の手が通らないときと、テストのランダムな試合に使う
export function simpleCommands(game, seat) {
    switch (game.phase) {
        case 'draw': return [{ type: 'drawDeck' }, { type: 'takeDiscard', pile: 0 }, { type: 'takeDiscard', pile: 1 }];
        case 'keep': return game.drawn.flatMap(card => [0, 1].map(pile => ({ type: 'keep', card, pile })));
        case 'play': return [{ type: 'endTurn' }];
        case 'crab':
            if (game.crab.pile === null) return [0, 1].map(pile => ({ type: 'crabLook', pile }));
            return game.discards[game.crab.pile].map(card => ({ type: 'crabTake', card }));
        case 'roundEnd': return [{ type: 'nextRound' }];
        default: return [];
    }
}

// ---- つよい：試し打ち ----
// 見えていないカード（ほかの人の手札・山札・捨て札の山の下の方）を混ぜて配り直し、候補の手ごとに、
// ラウンドの終わりまで全員が軽い打ち方で進めて、得点の差の平均で選ぶ。使うのは自分の席のビューだけ

// steps：1手の試し打ちで進める操作の数の上限。samples：候補ごとの回数の上限。prior：見積もりの手への加点（点）。win：ゲームの勝ち負けの加点。take：試し打ちで捨て札を取る基準
export const SEARCH = { steps: 5000, samples: 300, prior: 0.5, win: 20, take: 1.2 };
// オンライン対戦のサーバー用。人の番になるまで CPU の手を続けて計算するので、手数を減らす
export const ONLINE_SEARCH = { ...SEARCH, steps: 1500 };

// 試し打ち用の写し
function imagine(view, random) {
    const seen = new Set();
    view.players.forEach(p => {
        p.duos.flat().forEach(id => seen.add(id));
        (p.hand ?? []).forEach(id => seen.add(id));
    });
    const crabPile = view.crab?.cards ? view.crab.pile : null;
    view.discards.forEach((pile, i) => {
        if (i === crabPile) view.crab.cards.forEach(id => seen.add(id));
        else if (pile.top !== null) seen.add(pile.top);
    });
    (view.drawn ?? []).forEach(id => seen.add(id));
    const unseen = shuffle(Array.from({ length: DECK_SIZE }, (_, i) => i).filter(id => !seen.has(id)), random);
    const players = view.players.map(p => ({
        id: p.id, isCPU: true, score: p.score, duos: p.duos.map(d => [...d]),
        hand: p.hand ? [...p.hand] : unseen.splice(0, p.handCount)
    }));
    const discards = view.discards.map((pile, i) => {
        if (i === crabPile) return [...view.crab.cards];
        return pile.count ? [...unseen.splice(0, pile.count - 1), pile.top] : [];
    });
    const lc = view.lastChance;
    const copy = Object.create(Game.prototype);
    Object.assign(copy, {
        options: {}, random, players, target: view.target, round: view.round,
        roundStarter: view.roundStarter, currentRoundStarter: view.roundStarter, current: view.current, phase: view.phase,
        deck: unseen.slice(0, view.deckCount), discards, drawn: view.drawn ? [...view.drawn] : [],
        crab: view.crab ? { pile: view.crab.pile } : null, extraTurns: view.extraTurns,
        lastChance: lc ? { caller: lc.caller, done: [...lc.done], queue: [...lc.queue] } : null,
        roundResult: null, history: [], winners: [], endReason: null, commands: [],
        logs: [], logDropped: 0, events: [], eventSeq: 0, lastError: null, emit: () => {}, log: () => {}
    });
    return copy;
}

const HANDLERS = {
    draw: { drawDeck: 'drawDeck', takeDiscard: 'takeDiscard' },
    keep: { keep: 'keep' },
    play: { duo: 'playDuo', endTurn: 'endTurn', stop: 'stop', lastChance: 'callLastChance' },
    crab: { crabLook: 'crabLook', crabTake: 'crabTake' }
};

// 写しを1手進める（記録は残さない）
function advance(copy, command) {
    const handler = HANDLERS[copy.phase]?.[command?.type];
    return Boolean(handler && copy[handler](copy.current, command));
}

// 試し打ちの手番の人が選ぶ手
function lightCommand(copy, random, search) {
    const seat = copy.current;
    const me = copy.players[seat];
    if (copy.phase === 'draw') {
        // 山札の見込みは計算せず、一番上が十分に良ければ取る
        const mine = Object.assign([...me.hand, ...me.duos.flat()], { handOnly: me.hand });
        let best = null;
        let gain = search.take;
        copy.discards.forEach((pile, i) => {
            if (!pile.length) return;
            const g = gainOf(mine, pile[pile.length - 1], PROFILES.strong);
            if (g >= gain || !copy.deck.length) {
                gain = g;
                best = i;
            }
        });
        return best === null ? { type: 'drawDeck' } : { type: 'takeDiscard', pile: best };
    }
    const play = copy.phase === 'play';
    const view = {
        phase: copy.phase, deckCount: copy.deck.length, drawn: copy.drawn, target: copy.target, threshold: END_THRESHOLD,
        players: copy.players.map(p => ({
            id: p.id, score: p.score, handCount: p.hand.length, duos: p.duos,
            hand: p === me ? p.hand : null,
            points: play ? cardPoints(p === me ? allCards(p) : p.duos.flat()) : 0
        })),
        discards: copy.discards.map(pile => ({ count: pile.length, top: pile.at(-1) ?? null })),
        crab: copy.crab ? { pile: copy.crab.pile, cards: copy.crab.pile === null ? null : copy.discards[copy.crab.pile] } : null,
        canEnd: play && copy.canEndRound(seat),
        stealTargets: play ? copy.stealTargets(seat) : []
    };
    return decide(view, seat, random, PROFILES.strong);
}

// seat から見た結果：このラウンドで得た点の差と、ゲームの勝ち負け
function judge(copy, seat, before, search) {
    const gains = copy.players.map((p, i) => p.score - before[i]);
    let value = gains[seat] - Math.max(...gains.filter((_, i) => i !== seat));
    if (copy.phase === 'end') value += copy.winners[0] === seat ? search.win : -search.win;
    return value;
}

function playOut(copy, seat, command, random, search) {
    const before = copy.players.map(p => p.score);
    if (!advance(copy, command)) return { steps: 1, value: -100 };
    let steps = 1;
    while (copy.phase !== 'roundEnd' && copy.phase !== 'end' && steps < 400) {
        if (!advance(copy, lightCommand(copy, random, search)) && !simpleCommands(copy, copy.current).some(c => advance(copy, c))) break;
        steps++;
    }
    return { steps, value: judge(copy, seat, before, search) };
}

// 調べる手（最初は、見積もりで選ぶ手）。同じ種類と色のカードは、1つにまとめる
function candidates(view, seat, base) {
    const list = [base];
    const kind = (id) => `${CARDS[id].type}:${CARDS[id].color}`;
    const keys = new Set();
    const keyOf = (c) => JSON.stringify([c.type, c.pile ?? null, c.card === undefined ? null : kind(c.card), c.cards?.map(kind).sort() ?? null, c.target ?? null]);
    keys.add(keyOf(base));
    const add = (command) => {
        const key = keyOf(command);
        if (keys.has(key)) return;
        keys.add(key);
        list.push(command);
    };
    if (view.phase === 'draw') {
        view.discards.forEach((pile, i) => { if (pile.top !== null) add({ type: 'takeDiscard', pile: i }); });
        if (view.deckCount > 0) add({ type: 'drawDeck' });
    } else if (view.phase === 'keep') {
        const empty = [0, 1].filter(i => view.discards[i].count === 0);
        const piles = empty.length === 1 ? empty : [0, 1];
        view.drawn.forEach(card => piles.forEach(pile => add({ type: 'keep', card, pile })));
    } else if (view.phase === 'crab') {
        if (view.crab.pile === null) [0, 1].forEach(pile => { if (view.discards[pile].count > 0) add({ type: 'crabLook', pile }); });
        else view.crab.cards.forEach(card => add({ type: 'crabTake', card }));
    } else if (view.phase === 'play') {
        const hand = view.players[seat].hand;
        for (let i = 0; i < hand.length; i++) {
            for (let j = i + 1; j < hand.length; j++) {
                const effect = duoEffect(hand[i], hand[j]);
                if (!effect) continue;
                const command = { type: 'duo', cards: [hand[i], hand[j]] };
                if (effect === 'steal' && view.stealTargets.length) view.stealTargets.forEach(target => add({ ...command, target }));
                else add(command);
            }
        }
        if (view.canEnd) {
            add({ type: 'stop' });
            add({ type: 'lastChance' });
        }
        add({ type: 'endTurn' });
    }
    return list;
}

function searchCommand(view, seat, profile, search) {
    // 乱数の種は、見えている情報だけから作る
    const seed = hashSeed(JSON.stringify([seat, view.round, view.phase, view.current, view.deckCount, view.drawn, view.crab, view.discards,
        view.players.map(p => [p.score, p.handCount, p.hand, p.duos])]));
    const base = decide(view, seat, createRandom(seed), profile);
    const list = candidates(view, seat, base);
    if (list.length < 2) return base;
    const seeds = createRandom(seed ^ 0x5bd1e995);
    // 回を分けて調べ、区切りごとに下の半分を落として、残りに手数を回す
    let alive = list.map((command, i) => ({ command, total: 0, count: 0, bias: i === 0 ? search.prior : 0 }));
    const value = (item) => item.total / item.count + item.bias;
    const rounds = Math.max(1, Math.ceil(Math.log2(list.length)));
    for (let r = 0; r < rounds; r++) {
        let steps = 0;
        let k = 0;
        while (k < search.samples && (k < 2 || steps < search.steps / rounds)) {
            const next = Math.floor(seeds() * 2 ** 32);
            alive.forEach(item => {
                // どの候補も、同じ配り・同じ乱数で比べる
                const random = createRandom(next);
                const result = playOut(imagine(view, random), seat, item.command, random, search);
                steps += result.steps;
                item.total += result.value;
                item.count++;
            });
            k++;
        }
        alive.sort((a, b) => value(b) - value(a));
        if (r < rounds - 1) alive = alive.slice(0, Math.max(2, Math.ceil(alive.length / 2)));
    }
    return alive[0].command;
}

// ---- 見積もり ----

// これから点になる見込み（そろっていない2枚組・収集の途中・数える札のない倍率）
function potential(ids) {
    const n = countTypes(ids);
    let p = 0;
    ['crab', 'boat', 'fish'].forEach(t => { if (n[t] % 2 === 1) p += 0.45; });
    if (n.swimmer !== n.shark) p += 0.4;
    if (n.shell === 1) p += 0.7;
    if (n.octopus === 1) p += 0.8;
    if (n.sailor === 1) p += 1.2;
    Object.entries(MULTIPLIERS).forEach(([type, m]) => { if (n[type] > 0 && n[m.of] < (COLLECT_POINTS[m.of]?.length ?? 9) - 1) p += 0.35 * m.each; });
    p += 0.1 * n.mermaid;
    return p;
}

// 2枚組の効果の値打ち（そろえば出して、効果が働く）
const EFFECT_VALUE = { crab: 0.9, boat: 1.2, fish: 0.8, steal: 0.8 };

function value(ids, profile) {
    return cardPoints(ids) + profile.potential * potential(ids) + 0.12 * colorBonus(ids);
}

// 手札（と出した2枚組）に card を足したときの増え方
function gainOf(mine, card, profile) {
    let g = value([...mine, card], profile) - value(mine, profile);
    // 手札の中で新しく2枚組ができるなら、効果の分も足す
    const hand = mine.handOnly ?? [];
    const pair = hand.find(id => duoEffect(id, card));
    if (pair !== undefined) g += EFFECT_VALUE[duoEffect(pair, card)];
    return g;
}

// 見えていないカード（山札とほかの人の手札にあるかもしれないもの）
function unseenCards(view, seat) {
    const seen = new Set();
    view.players.forEach(p => {
        p.duos.flat().forEach(id => seen.add(id));
        (p.hand ?? []).forEach(id => seen.add(id));
    });
    view.discards.forEach(pile => { if (pile.top !== null) seen.add(pile.top); });
    (view.crab?.cards ?? []).forEach(id => seen.add(id));
    const all = Array.from({ length: DECK_SIZE }, (_, i) => i);
    return all.filter(id => !seen.has(id));
}

// ほかの人がそのラウンドで持っていそうな点
function estimateOpponent(p) {
    if (p.hand) return p.points;
    return p.points + p.handCount * 0.75;
}

// ---- 決める ----

// やさしい：通る手から、無作為に選ぶ
function randomDecide(view, seat, random) {
    const me = view.players[seat];
    const pick = (list) => list[Math.floor(random() * list.length)];
    switch (view.phase) {
        case 'roundEnd': return { type: 'nextRound' };
        case 'draw': {
            const options = [];
            view.discards.forEach((pile, i) => { if (pile.top !== null) options.push({ type: 'takeDiscard', pile: i }); });
            if (view.deckCount > 0) options.push({ type: 'drawDeck' }, { type: 'drawDeck' });
            return options.length ? pick(options) : { type: 'drawDeck' };
        }
        case 'keep': {
            const card = pick(view.drawn);
            const pile = pick([0, 1]);
            const empty = [0, 1].filter(i => view.discards[i].count === 0);
            return { type: 'keep', card, pile: empty.length === 1 ? empty[0] : pile };   // 空の山があれば、そこにしか置けない
        }
        case 'crab':
            if (view.crab.pile === null) {
                const piles = [0, 1].filter(i => view.discards[i].count > 0);
                return { type: 'crabLook', pile: pick(piles.length ? piles : [0]) };
            }
            return { type: 'crabTake', card: pick(view.crab.cards) };
        case 'play': {
            const hand = me.hand ?? [];
            const duos = [];
            for (let i = 0; i < hand.length; i++) for (let j = i + 1; j < hand.length; j++) if (duoEffect(hand[i], hand[j])) duos.push([hand[i], hand[j]]);
            if (duos.length && random() < 0.5) {
                const cards = pick(duos);
                const command = { type: 'duo', cards };
                if (duoEffect(cards[0], cards[1]) === 'steal' && view.stealTargets.length > 0) command.target = pick(view.stealTargets);
                return command;
            }
            if (view.canEnd) {
                const r = random();
                if (r < 0.08) return { type: 'stop' };
                if (r < 0.12) return { type: 'lastChance' };
            }
            return { type: 'endTurn' };
        }
        default: return null;
    }
}

export function decide(view, seat, random, profile) {
    if (profile.random) {
        if (random() >= profile.sensible) return randomDecide(view, seat, random);
        profile = PROFILES.normal;
    }
    const me = view.players[seat];
    const hand = me.hand ?? [];
    const mine = Object.assign([...hand, ...me.duos.flat()], { handOnly: hand });
    const jitter = () => (random() - 0.5) * 2 * profile.noise;

    if (view.phase === 'roundEnd') return { type: 'nextRound' };

    if (view.phase === 'draw') {
        const options = [];
        view.discards.forEach((pile, i) => {
            if (pile.top !== null) options.push({ command: { type: 'takeDiscard', pile: i }, score: gainOf(mine, pile.top, profile) + jitter() });
        });
        if (view.deckCount > 0) {
            const unseen = unseenCards(view, seat);
            const gains = unseen.map(id => gainOf(mine, id, profile)).sort((a, b) => b - a);
            const mean = gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : 0;
            // 2枚から選べるので、平均より少し上を見込む
            const top = gains.length ? gains[Math.floor(gains.length / 4)] : 0;
            options.push({ command: { type: 'drawDeck' }, score: (mean + top) / 2 + 0.25 + jitter() });
        }
        options.sort((a, b) => b.score - a.score);
        return options[0]?.command ?? { type: 'drawDeck' };
    }

    if (view.phase === 'keep') {
        const [a, b] = view.drawn;
        const ga = gainOf(mine, a, profile) + jitter();
        const gb = gainOf(mine, b, profile) + jitter();
        const card = ga >= gb ? a : b;
        const other = card === a ? b : a;
        return { type: 'keep', card, pile: discardPile(view, other) };
    }

    if (view.phase === 'crab') {
        if (view.crab.pile === null) {
            // 枚数の多い山のほうが、良いカードがありそう
            const piles = [0, 1].filter(i => view.discards[i].count > 0);
            piles.sort((x, y) => view.discards[y].count - view.discards[x].count);
            return { type: 'crabLook', pile: piles[0] };
        }
        const best = [...view.crab.cards].sort((x, y) => gainOf(mine, y, profile) - gainOf(mine, x, profile))[0];
        return { type: 'crabTake', card: best };
    }

    if (view.phase === 'play') {
        const duo = chooseDuo(view, seat, hand);
        if (duo) return duo;
        if (view.canEnd) {
            const call = chooseCall(view, seat, me, random, profile);
            if (call) return { type: call };
        }
        return { type: 'endTurn' };
    }
    return null;
}

// 残りのカードを置く山。空の山があればそこ。なければ、ほかの人が欲しがりそうな一番上をふさぐ
function discardPile(view, card) {
    const empty = [0, 1].filter(i => view.discards[i].count === 0);
    if (empty.length === 1) return empty[0];
    const worth = (id) => (id === null ? -1 : { mermaid: 3, duo: 1, collect: 1.2, multi: 0.8 }[TYPES[CARDS[id].type].group]);
    return worth(view.discards[0].top) >= worth(view.discards[1].top) ? 0 : 1;
}

// 出す2枚組（効果のあるものから）。出せるものがなければ null
function chooseDuo(view, seat, hand) {
    const options = [];
    for (let i = 0; i < hand.length; i++) {
        for (let j = i + 1; j < hand.length; j++) {
            const effect = duoEffect(hand[i], hand[j]);
            if (effect) options.push({ cards: [hand[i], hand[j]], effect });
        }
    }
    if (options.length === 0) return null;
    const rank = (o) => {
        if (o.effect === 'fish') return view.deckCount > 0 ? 4 : 0;
        if (o.effect === 'crab') return view.discards.some(p => p.count > 0) ? 3 : 0;
        if (o.effect === 'steal') return view.stealTargets.length > 0 ? 2 : 0;
        return 1; // ボートは最後（ほかの効果を先に使ってから、もう1回）
    };
    options.sort((a, b) => rank(b) - rank(a));
    const pick = options[0];
    const command = { type: 'duo', cards: pick.cards };
    if (pick.effect === 'steal' && view.stealTargets.length > 0) {
        // 手札の多い人から取る
        const targets = [...view.stealTargets].sort((a, b) => view.players[b].handCount - view.players[a].handCount);
        command.target = targets[0];
    }
    return command;
}

// ストップ・ラストチャンス・続ける（null）
function chooseCall(view, seat, me, random, profile) {
    const pts = me.points;
    const others = view.players.filter(p => p.id !== seat);
    const best = Math.max(...others.map(estimateOpponent));
    // このラウンドで目標に届くなら、すぐ止める
    if (me.score + pts >= view.target && pts >= best) return 'stop';
    // 山札が少ないと、点なしで終わるおそれがある
    if (view.deckCount <= view.players.length * 2) return 'stop';
    if (pts >= view.threshold && pts - best >= profile.lead && view.deckCount > view.players.length * 3) return 'lastChance';
    if (pts >= profile.stopAt) return 'stop';
    if (random() < profile.rash) return 'stop';
    return null;
}
