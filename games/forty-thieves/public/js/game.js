/**
 * フォーティーシーブズ（トランプ2組・104枚の1人用ソリティア）のルール（DOM に触れない。乱数はシード付きだけ）
 *
 * 札は 0〜103 の整数。ランクは card % 13（0 が A、12 が K）、マークは floor(card / 13) % 4（0 スペード・1 ハート・2 ダイヤ・3 クラブ）
 * 場所：場の列は 0〜9 の番号、捨て札は 'w'。組札は 0〜7 の8つで、組札 f のマークは f >> 1（各マークに2つ）
 * 配り方：10列に4枚ずつ（40枚、すべて表）。残りの64枚が山札（stock の最後の要素が一番上）
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'draw' }                山札の一番上を1枚、捨て札へ出す（めくり直しはない）
 *   { type: 'move', from, to }      from（列の番号か 'w'）の一番上の1枚を、列 to へ動かす
 *   { type: 'found', from }         from の一番上の1枚を、組札へ積む（積む先は札のマークとランクで決まる）
 * 局面は、シードと操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, hashSeed, shuffle } from './random.js';

export const RANKS = 13;
export const PILES = 10;
export const FOUNDATIONS = 8;
export const CARDS = 104;
export const PILE_START = 4; // はじめに各列に配る枚数

export const rankOf = (card) => card % RANKS;
// マークの番号（0 スペード・1 ハート・2 ダイヤ・3 クラブ）
export const suitOf = (card) => Math.floor(card / RANKS) % 4;
export const isRed = (suit) => suit === 1 || suit === 2;

// 重ね方：standard は同じマーク、streets は色違い（ストリーツ）。知らない値・古い保存は standard
export const RULE_IDS = ['standard', 'streets'];
export const RULE_LABELS = { standard: '同じマーク', streets: '色違い' };
export const normalizeRule = (rule) => (RULE_IDS.includes(rule) ? rule : 'standard');
// マークとランクから、その札の1枚（遊び方の図・テスト用。copy は2組のどちらか）
export const cardOf = (suit, rank, copy = 0) => (suit + 4 * copy) * RANKS + rank;
// 組札 f のマーク
export const foundationSuit = (f) => f >> 1;

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。解ける配置を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

export function createGame({ seed, rule }) {
    const deck = shuffle(Array.from({ length: CARDS }, (_, i) => i), createRandom(seed));
    const tableau = Array.from({ length: PILES }, () => deck.splice(0, PILE_START));
    return {
        seed: seed >>> 0,
        rule: normalizeRule(rule),
        stock: deck, // 最後の要素が一番上（次にめくる札）
        waste: [], // 捨て札（最後の要素が一番上）
        tableau, // 場の列（最後の要素が一番下に見える札＝動かせる札）
        found: Array.from({ length: FOUNDATIONS }, () => []), // 組札（下から A, 2, 3 …）
        commands: [],
        won: false
    };
}

export const cloneGame = (game) => ({
    ...game,
    stock: game.stock.slice(),
    waste: game.waste.slice(),
    tableau: game.tableau.map(pile => pile.slice()),
    found: game.found.map(pile => pile.slice()),
    commands: game.commands.slice()
});

const isPile = (value) => Number.isInteger(value) && value >= 0 && value < PILES;
export const isSource = (value) => value === 'w' || isPile(value);

// from の一番上の札（なければ undefined）
export function topCard(game, from) {
    if (from === 'w') return game.waste[game.waste.length - 1];
    if (isPile(from)) return game.tableau[from][game.tableau[from].length - 1];
    return undefined;
}

// card を below の上に重ねられるか：ランクが1つ小さく、マークが同じ（streets は色が違う）
export const stacksOn = (card, below, rule = 'standard') => (rule === 'streets' ? isRed(suitOf(card)) !== isRed(suitOf(below)) : suitOf(card) === suitOf(below))
    && rankOf(card) + 1 === rankOf(below);

// 動かせない理由（動かせるなら null）
export function moveError(game, { from, to }) {
    if (game.won) return '上がっています';
    if (!isSource(from) || !isPile(to)) return '場所が正しくありません';
    if (from === to) return '同じ列です';
    const card = topCard(game, from);
    if (card === undefined) return '動かす札がありません';
    const target = game.tableau[to];
    if (!target.length) return null;
    return stacksOn(card, target[target.length - 1], game.rule) ? null : `${game.rule === 'streets' ? '色違い' : '同じマーク'}で、数字が1つ大きい札の上にだけ重ねられます`;
}

// card を積める組札（なければ -1）。同じマークの2つのうち、ちょうど次のランクを待っている最初のもの
export function foundationFor(game, card) {
    const suit = suitOf(card);
    for (const f of [suit * 2, suit * 2 + 1]) {
        if (game.found[f].length === rankOf(card)) return f;
    }
    return -1;
}

// 組札へ積めない理由（積めるなら null）
export function foundError(game, { from }) {
    if (game.won) return '上がっています';
    if (!isSource(from)) return '場所が正しくありません';
    const card = topCard(game, from);
    if (card === undefined) return '積む札がありません';
    return foundationFor(game, card) >= 0 ? null : '組札へは、同じマークのAから順にしか積めません';
}

// 山札をめくれない理由（めくれるなら null）
export function drawError(game) {
    if (game.won) return '上がっています';
    return game.stock.length ? null : '山札がありません（めくり直しはできません）';
}
export const canDraw = (game) => drawError(game) === null;

export const foundationCount = (game) => game.found.reduce((sum, pile) => sum + pile.length, 0);

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'draw', card } | { type: 'move', card, from, to } | { type: 'found', card, from, to } | { type: 'win' }
 */
export function applyCommand(game, command) {
    const events = [];
    if (command?.type === 'draw') {
        const error = drawError(game);
        if (error) return { ok: false, error };
        const card = game.stock.pop();
        game.waste.push(card);
        events.push({ type: 'draw', card });
        game.commands.push({ type: 'draw' });
    } else if (command?.type === 'move') {
        const { from, to } = command;
        const error = moveError(game, { from, to });
        if (error) return { ok: false, error };
        const card = from === 'w' ? game.waste.pop() : game.tableau[from].pop();
        game.tableau[to].push(card);
        events.push({ type: 'move', card, from, to });
        game.commands.push({ type: 'move', from, to });
    } else if (command?.type === 'found') {
        const { from } = command;
        const error = foundError(game, { from });
        if (error) return { ok: false, error };
        const card = topCard(game, from);
        const to = foundationFor(game, card);
        if (from === 'w') game.waste.pop();
        else game.tableau[from].pop();
        game.found[to].push(card);
        events.push({ type: 'found', card, from, to });
        game.commands.push({ type: 'found', from });
    } else {
        return { ok: false, error: '操作が正しくありません' };
    }
    if (foundationCount(game) === CARDS) {
        game.won = true;
        events.push({ type: 'win' });
    }
    return { ok: true, events };
}

// シードと操作の列から局面を再現する（正しくない操作があれば投げる）
export function replay({ seed, rule, commands = [] }) {
    const game = createGame({ seed, rule });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`再現できない操作: ${JSON.stringify(command)}（${result.error}）`);
    }
    return game;
}

// 元に戻す：最後の操作を除いた局面（戻すものがなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, rule: game.rule, commands: game.commands.slice(0, -1) });
}

// 今できる操作の一覧（めくるを含む）
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    for (const from of ['w', ...Array.from({ length: PILES }, (_, i) => i)]) {
        if (!foundError(game, { from })) commands.push({ type: 'found', from });
        for (let to = 0; to < PILES; to++) {
            if (!moveError(game, { from, to })) commands.push({ type: 'move', from, to });
        }
    }
    if (canDraw(game)) commands.push({ type: 'draw' });
    return commands;
}

/**
 * 札を押したときの行き先（from の一番上の札）。なければ null
 * 組札に積めるなら組札、次に同じマークの札の上、最後に空いた列（1枚だけの列から、空いた列へ移すだけの手は選ばない）
 */
export function tapCommand(game, from) {
    const card = topCard(game, from);
    if (card === undefined) return null;
    if (!foundError(game, { from })) return { type: 'found', from };
    for (let to = 0; to < PILES; to++) {
        if (game.tableau[to].length && !moveError(game, { from, to })) return { type: 'move', from, to };
    }
    if (from !== 'w' && game.tableau[from].length === 1) return null;
    const empty = game.tableau.findIndex(pile => !pile.length);
    return empty >= 0 && empty !== from ? { type: 'move', from, to: empty } : null;
}
