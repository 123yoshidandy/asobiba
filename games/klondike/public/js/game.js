/**
 * クロンダイクのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 場所の名前：'s' 山札・'w' めくった札・'t0'〜't6' 場の列・'f0'〜'f3' 組札（スートごと）。行き先の 'f' は、その札のスートの組札
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'draw' }                         山札からめくる（山札がなければ、めくった札を山札に戻す）
 *   { type: 'move', from, to, count }        from の上から count 枚を to へ動かす
 * 2組のトランプ（decks: 2。104枚）は、場が9列・組札が8つ（'f0'〜'f7'。i % 4 がスート）。card % 52 が札の種類で、52 以上は2組目
 * ベガス（vegas: true。1組だけ）：山札は、1枚めくりは1周・3枚めくりは3周まで。点は「組札の枚数×5−52」
 * 局面は、シード・めくる枚数・組の数・操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, hashSeed, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const PILES = 7;
export const DRAW_COUNTS = [1, 3];
export const PILES2 = 9; // 2組のときの場の列
export const normalizeDecks = (value) => (Number(value) === 2 ? 2 : 1);
export const KING = RANKS - 1;
export const VEGAS_COST = 52; // ベガス：配るたびの払い
export const VEGAS_PER_CARD = 5; // 組札1枚ごとの受け取り
export const vegasScore = (game) => game.foundations.reduce((a, b) => a + b, 0) * VEGAS_PER_CARD - VEGAS_COST;
export const vegasPasses = (draw) => (normalizeDraw(draw) === 3 ? 3 : 1); // 山札を通せる回数

export const suitOf = (card) => Math.floor(card / RANKS) % SUITS;
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;
export const normalizeDraw = (value) => (Number(value) === 3 ? 3 : 1);

// 場の列で、card を below の上（手前）に重ねられるか：色が違い、ランクが1つ小さい
export const stacksOn = (card, below) => isRed(card) !== isRed(below) && rankOf(card) + 1 === rankOf(below);

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。解ける配置を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

// 配る：列 i に i+1 枚（一番上だけ表）、残りの24枚が山札
export function createGame({ seed, draw = 1, decks = 1, vegas = false }) {
    const two = normalizeDecks(decks) === 2;
    const deck = shuffle(Array.from({ length: SUITS * RANKS * (two ? 2 : 1) }, (_, i) => i), createRandom(seed));
    const tableau = [];
    for (let i = 0; i < (two ? PILES2 : PILES); i++) {
        const cards = deck.splice(0, i + 1);
        tableau.push({ down: cards.slice(0, i), up: cards.slice(i) });
    }
    return {
        seed: seed >>> 0,
        draw: normalizeDraw(draw),
        stock: deck, // 最後の要素が一番上（次にめくる札）
        waste: [], // 最後の要素が一番上
        foundations: new Array(two ? SUITS * 2 : SUITS).fill(0), // 組札ごとの枚数（次に置けるランクでもある）
        tableau,
        commands: [],
        won: false,
        ...(vegas && !two && { vegas: true, pass: 1 }), // pass：今が山札の何周目か
        // 2組は同じ種類の札が2枚あるので、どちらを置いたかを組札ごとに覚える
        ...(two && { decks: 2, foundationCards: Array.from({ length: SUITS * 2 }, () => []) })
    };
}

// 組札 k の一番上の札（なければ null）
export function foundationTop(game, k) {
    if (!game.foundations[k]) return null;
    return game.foundationCards ? game.foundationCards[k].at(-1) : cardOf(k, game.foundations[k] - 1);
}

// card を置ける組札の番号（なければ -1）
export const foundationFor = (game, card) => game.foundations.findIndex((n, k) => k % SUITS === suitOf(card) && n === rankOf(card));

export const cloneGame = (game) => ({
    ...game,
    stock: game.stock.slice(),
    waste: game.waste.slice(),
    foundations: game.foundations.slice(),
    tableau: game.tableau.map(pile => ({ down: pile.down.slice(), up: pile.up.slice() })),
    commands: game.commands.slice(),
    ...(game.foundationCards && { foundationCards: game.foundationCards.map(pile => pile.slice()) })
});

const pileIndex = (place) => Number(place.slice(1));
const isTableau = (place) => /^t[0-8]$/.test(place);
const isFoundation = (place) => /^f[0-7]$/.test(place);

// from の上から count 枚（下から上の順）。取れなければ null
export function cardsAt(game, from, count = 1) {
    if (!Number.isInteger(count) || count < 1) return null;
    if (from === 'w') return count === 1 && game.waste.length ? game.waste.slice(-1) : null;
    if (isFoundation(from)) {
        const top = foundationTop(game, pileIndex(from));
        return count === 1 && top !== null ? [top] : null;
    }
    if (isTableau(from) && game.tableau[pileIndex(from)]) {
        const up = game.tableau[pileIndex(from)].up;
        return count <= up.length ? up.slice(-count) : null;
    }
    return null;
}

// 動かせない理由（動かせるなら null）
export function moveError(game, { from, to, count = 1 }) {
    if (game.won) return '上がっています';
    if (typeof from !== 'string' || typeof to !== 'string') return '場所が正しくありません';
    const cards = cardsAt(game, from, count);
    if (!cards) return '動かせる札がありません';
    const card = cards[0];
    if (to === 'f' || isFoundation(to)) {
        if (isFoundation(from)) return '組札どうしは動かせません';
        if (cards.length !== 1) return '組札には1枚ずつ置きます';
        if (to !== 'f' && pileIndex(to) % SUITS !== suitOf(card)) return 'スートが違います';
        if (to !== 'f' && pileIndex(to) >= game.foundations.length) return '場所が正しくありません';
        if (to === 'f' ? foundationFor(game, card) < 0 : game.foundations[pileIndex(to)] !== rankOf(card)) return '組札は A から順に置きます';
        return null;
    }
    if (isTableau(to) && game.tableau[pileIndex(to)]) {
        if (to === from) return '同じ列です';
        const pile = game.tableau[pileIndex(to)];
        if (!pile.up.length) return rankOf(card) === KING ? null : '空いた列には K だけ置けます';
        return stacksOn(card, pile.up[pile.up.length - 1]) ? null : '色が違う、1つ小さい札だけ重ねられます';
    }
    return '場所が正しくありません';
}

// ベガスは、決まった周の数を使い切ると、山札に戻せない
export const canDraw = (game) => !game.won && (game.stock.length > 0 || (game.waste.length > 0 && !(game.vegas && game.pass >= vegasPasses(game.draw))));

// ベガスでは、めくる・伏せた札が表になる手より前へは戻せない（見た札を知ったうえで打ち直せないように）
export function canUndo(game) {
    if (!game.commands.length) return false;
    if (!game.vegas) return true;
    const last = game.commands[game.commands.length - 1];
    if (last.type === 'draw') return false;
    return !last.flip;
}

function removeFrom(game, from, count) {
    if (from === 'w') return game.waste.splice(-1);
    if (isFoundation(from)) {
        const k = pileIndex(from);
        const card = foundationTop(game, k);
        game.foundations[k]--;
        game.foundationCards?.[k].pop();
        return [card];
    }
    return game.tableau[pileIndex(from)].up.splice(-count);
}

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'draw', cards } | { type: 'recycle' } | { type: 'move', cards, from, to } | { type: 'flip', card, pile } | { type: 'win' }
 */
export function applyCommand(game, command) {
    const events = [];
    if (command?.type === 'draw') {
        if (!canDraw(game)) return { ok: false, error: 'めくる札がありません' };
        if (game.stock.length) {
            const cards = [];
            for (let i = 0; i < game.draw && game.stock.length; i++) cards.push(game.stock.pop());
            game.waste.push(...cards);
            events.push({ type: 'draw', cards });
        } else {
            game.stock = game.waste.reverse();
            game.waste = [];
            if (game.vegas) game.pass++;
            events.push({ type: 'recycle' });
        }
        game.commands.push({ type: 'draw' });
        return { ok: true, events };
    }
    if (command?.type === 'move') {
        const count = command.count ?? 1;
        const error = moveError(game, { ...command, count });
        if (error) return { ok: false, error };
        const cards = removeFrom(game, command.from, count);
        const to = command.to === 'f' ? `f${foundationFor(game, cards[0])}` : command.to;
        if (isFoundation(to)) {
            game.foundations[pileIndex(to)]++;
            game.foundationCards?.[pileIndex(to)].push(cards[0]);
        }
        else game.tableau[pileIndex(to)].up.push(...cards);
        events.push({ type: 'move', cards, from: command.from, to });
        // 表の札がなくなった列は、伏せた札の一番上を表にする
        if (isTableau(command.from)) {
            const pile = game.tableau[pileIndex(command.from)];
            if (!pile.up.length && pile.down.length) {
                const card = pile.down.pop();
                pile.up.push(card);
                events.push({ type: 'flip', card, pile: pileIndex(command.from) });
            }
        }
        // flip：ベガスの「元に戻す」で、札が表になった手かを見るための印
        const flip = game.vegas && events.some(event => event.type === 'flip');
        game.commands.push({ type: 'move', from: command.from, to, count, ...(flip && { flip: true }) });
        if (game.foundations.every(n => n === RANKS)) {
            game.won = true;
            events.push({ type: 'win' });
        }
        return { ok: true, events };
    }
    return { ok: false, error: '操作が正しくありません' };
}

// シード・めくる枚数・操作の列から局面を再現する（正しくない操作があれば投げる）
export function replay({ seed, draw, decks, vegas, commands = [] }) {
    const game = createGame({ seed, draw, decks, vegas });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`再現できない操作: ${JSON.stringify(command)}（${result.error}）`);
    }
    return game;
}

// 元に戻す：最後の操作を除いた局面（戻すものがなければ null）
export function undo(game) {
    if (!canUndo(game)) return null;
    return replay({ seed: game.seed, draw: game.draw, decks: game.decks, vegas: game.vegas, commands: game.commands.slice(0, -1) });
}

// 今できる操作の一覧（めくるを含む）
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    const sources = [];
    if (game.waste.length) sources.push({ from: 'w', counts: [1] });
    game.tableau.forEach((pile, i) => {
        if (pile.up.length) sources.push({ from: `t${i}`, counts: pile.up.map((_, n) => n + 1) });
    });
    game.foundations.forEach((n, suit) => {
        if (n > 0) sources.push({ from: `f${suit}`, counts: [1] });
    });
    for (const { from, counts } of sources) {
        if (!moveError(game, { from, to: 'f', count: 1 })) commands.push({ type: 'move', from, to: 'f', count: 1 });
        for (const count of counts) {
            for (let j = 0; j < game.tableau.length; j++) {
                const command = { type: 'move', from, to: `t${j}`, count };
                if (!moveError(game, command)) commands.push(command);
            }
        }
    }
    if (canDraw(game)) commands.push({ type: 'draw' });
    return commands;
}

/**
 * 札を押したときの行き先（from の上から count 枚）。なければ null
 * 1枚なら組札を先に見る。場の列は、札のある列を先にし、K は空いた列へ（列の一番下の K を空いた列へ移すだけの手は選ばない）
 */
export function tapCommand(game, from, count = 1) {
    const cards = cardsAt(game, from, count);
    if (!cards) return null;
    if (count === 1 && !isFoundation(from) && !moveError(game, { from, to: 'f', count })) return { type: 'move', from, to: 'f', count };
    let empty = null;
    for (let j = 0; j < game.tableau.length; j++) {
        const command = { type: 'move', from, to: `t${j}`, count };
        if (moveError(game, command)) continue;
        if (game.tableau[j].up.length) return command;
        empty ??= command;
    }
    if (!empty) return null;
    if (isTableau(from)) {
        const pile = game.tableau[pileIndex(from)];
        if (!pile.down.length && count === pile.up.length) return null;
    }
    return empty;
}

// 「自動で上がる」を出せるか：伏せた札がもうない
export const canAutoComplete = (game) => !game.won && game.tableau.every(pile => !pile.down.length);

/**
 * 「自動で上がる」の操作の列（game は書き換えない）
 * 組札に置ける札を小さい順に置き、なければ山札をめくる。1周めくっても置けなければ、そこで止める（3枚めくりで、まれに起きる）
 */
export function autoCompleteCommands(game) {
    if (!canAutoComplete(game)) return [];
    const sim = cloneGame(game);
    const commands = [];
    let kept = 0; // 最後に組札へ置いたところまでの長さ
    let idle = 0; // 組札に置けずに、めくった回数
    while (!sim.won) {
        const sources = ['w', ...sim.tableau.map((_, i) => `t${i}`)]
            .map(from => ({ from, card: cardsAt(sim, from, 1)?.[0] }))
            .filter(s => s.card !== undefined && !moveError(sim, { from: s.from, to: 'f', count: 1 }))
            .sort((a, b) => rankOf(a.card) - rankOf(b.card));
        let command;
        if (sources.length) {
            command = { type: 'move', from: sources[0].from, to: 'f', count: 1 };
            idle = 0;
        } else {
            const limit = Math.ceil((sim.stock.length + sim.waste.length) / sim.draw) * 2 + 2;
            if (!canDraw(sim) || ++idle > limit) break;
            command = { type: 'draw' };
        }
        applyCommand(sim, command);
        commands.push(command);
        if (command.type === 'move') kept = commands.length;
    }
    return commands.slice(0, kept);
}
