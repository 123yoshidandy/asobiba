/**
 * スパイダーソリティアのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * 札は 0〜103 の整数（トランプ2組・104枚）。13枚ずつの8つの束に分け、ランクは card % 13（0 が A、12 が K）
 * マークは、束の番号と「マークの種類の数」（1・2・4）から決まる：1種類はすべてスペード、2種類はスペードとハート、4種類は4つとも
 * 場所：場の列は 0〜9 の番号。山札は stock（最後の要素が一番上）、そろえて取り除いた組は sets
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'deal' }                    山札から、10列に1枚ずつ配る
 *   { type: 'move', from, to, count }   列 from の上から count 枚を、列 to へ動かす
 * 小型版（small: true。スパイダレット）：1組52枚を7列に三角に配り、残り24枚を7枚ずつ（最後は3枚）配る。4組で上がり
 * スコーピオン（scorpion: true）：1組52枚（4つのマーク）を7列に7枚ずつ配り（左の4列は下の3枚が伏せ札）、残り3枚は左の3列へ1枚ずつ配る（いつでも。空いた列があってもよい）
 *   表の札は、上に重なった札ごと、同じマークで1つ大きい札の上へ動かせる。空いた列には K（と上の札）だけ。同じマークの K から A を4組そろえれば上がり
 * 局面は、シード・遊び方・マークの種類の数・操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, hashSeed, shuffle } from './random.js';

export const RANKS = 13;
export const PILES = 10;
export const CARDS = 104;
export const SETS = CARDS / RANKS; // そろえる組の数（8）
export const KING = RANKS - 1;
export const SUIT_COUNTS = [1, 2, 4]; // 難しさ：マークの種類の数
export const DEAL_COUNTS = [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]; // はじめに各列に配る枚数（一番上だけ表）
export const START_SCORE = 500;
export const SET_SCORE = 100;
export const SMALL_DEAL_COUNTS = [1, 2, 3, 4, 5, 6, 7]; // 小型版の配り方（一番上だけ表）
export const SMALL_SETS = 4;
export const SCORPION_PILES = 7;
export const SCORPION_DOWN = [3, 3, 3, 3, 0, 0, 0]; // スコーピオンの各列の伏せ札（どの列も7枚）
export const setsOf = (game) => (game.small || game.scorpion ? SMALL_SETS : SETS); // そろえる組の数

export const normalizeSuits = (value) => (SUIT_COUNTS.includes(Number(value)) ? Number(value) : 1);
export const rankOf = (card) => card % RANKS;
// マークの番号（0 スペード・1 ハート・2 ダイヤ・3 クラブ）
export const suitOf = (card, suits) => Math.floor(card / RANKS) % suits;
export const isRed = (suit) => suit === 1 || suit === 2;
// マーク（1種類の遊び方ではスペード）とランクから、その札の1枚（遊び方の図・テスト用）
export const cardOf = (suit, rank, copy = 0) => (suit + 4 * copy) * RANKS + rank;

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。上がれる配置を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

// 配る：左の4列に6枚、残りの6列に5枚（一番上だけ表）。残りの50枚が山札（10枚ずつ5回）
export function createGame({ seed, suits = 1, small = false, scorpion = false }) {
    if (scorpion) return createScorpion(seed);
    const deck = shuffle(Array.from({ length: small ? SMALL_SETS * RANKS : CARDS }, (_, i) => i), createRandom(seed));
    const tableau = (small ? SMALL_DEAL_COUNTS : DEAL_COUNTS).map(count => {
        const cards = deck.splice(0, count);
        return { down: cards.slice(0, count - 1), up: cards.slice(count - 1) };
    });
    return {
        seed: seed >>> 0,
        suits: normalizeSuits(suits),
        ...(small && { small: true }),
        stock: deck, // 最後の要素が一番上（次に配る札）
        tableau,
        sets: [], // そろえて取り除いた組（K から A の順の13枚）
        commands: [],
        won: false
    };
}

function createScorpion(seed) {
    const deck = shuffle(Array.from({ length: SMALL_SETS * RANKS }, (_, i) => i), createRandom(seed));
    const tableau = SCORPION_DOWN.map(down => {
        const cards = deck.splice(0, 7);
        return { down: cards.slice(0, down), up: cards.slice(down) };
    });
    return { seed: seed >>> 0, suits: 4, scorpion: true, stock: deck, tableau, sets: [], commands: [], won: false };
}

export const cloneGame = (game) => ({
    ...game,
    stock: game.stock.slice(),
    tableau: game.tableau.map(pile => ({ down: pile.down.slice(), up: pile.up.slice() })),
    sets: game.sets.map(set => set.slice()),
    commands: game.commands.slice()
});

const isPile = (game, value) => Number.isInteger(value) && value >= 0 && value < game.tableau.length;

// card を below の上（手前）に重ねられるか：ランクが1つ小さい（マークは問わない）
export const stacksOn = (card, below) => rankOf(card) + 1 === rankOf(below);
// まとめて動かせる続き方か：同じマークで、ランクが1つ小さい
export const follows = (game, card, below) => stacksOn(card, below) && suitOf(card, game.suits) === suitOf(below, game.suits);

// 列の上から、まとめて動かせる枚数（同じマークで順に続いている枚数。空なら 0）
export function runLength(game, pile) {
    const up = game.tableau[pile].up;
    if (!up.length) return 0;
    let count = 1;
    while (count < up.length && follows(game, up[up.length - count], up[up.length - count - 1])) count++;
    return count;
}

// 列の上から、まとめて動かせる最大の枚数（スコーピオンは、表の札すべて）
export const movableLength = (game, pile) => (game.scorpion ? game.tableau[pile].up.length : runLength(game, pile));

// 列 from の上から count 枚（下から上の順）。まとめて動かせなければ null
export function cardsAt(game, from, count = 1) {
    if (!isPile(game, from) || !Number.isInteger(count) || count < 1 || count > movableLength(game, from)) return null;
    return game.tableau[from].up.slice(-count);
}

// 動かせない理由（動かせるなら null）
export function moveError(game, { from, to, count = 1 }) {
    if (game.won) return '上がっています';
    if (!isPile(game, from) || !isPile(game, to)) return '場所が正しくありません';
    if (from === to) return '同じ列です';
    const cards = cardsAt(game, from, count);
    if (!cards) return '同じマークで順に続いた札だけ、まとめて動かせます';
    const target = game.tableau[to].up;
    if (game.scorpion) {
        if (!target.length) return rankOf(cards[0]) === KING ? null : '空いた列には、K だけ置けます';
        return follows(game, cards[0], target[target.length - 1]) ? null : '同じマークで数字が1つ大きい札の上にだけ重ねられます';
    }
    if (!target.length) return null;
    return stacksOn(cards[0], target[target.length - 1]) ? null : '数字が1つ大きい札の上にだけ重ねられます';
}

export const tableauCount = (game) => game.tableau.reduce((sum, pile) => sum + pile.down.length + pile.up.length, 0);

// 配れない理由（配れるなら null）。空いた列があるときは配れない
// 場の札が列の数より少なく、どうしてもすべての列を埋められないときだけは、空いた列があっても配れる（行き詰まらないように）
export function dealError(game) {
    if (game.won) return '上がっています';
    if (!game.stock.length) return '山札がありません';
    const empty = game.tableau.some(pile => !pile.up.length);
    if (!game.scorpion && empty && tableauCount(game) >= game.tableau.length) return '空いた列があるときは配れません';
    return null;
}
export const canDeal = (game) => dealError(game) === null;

// 伏せた札の上が空いたら、表にする
function flipTop(game, index, events) {
    const pile = game.tableau[index];
    if (pile.up.length || !pile.down.length) return;
    const card = pile.down.pop();
    pile.up.push(card);
    events.push({ type: 'flip', card, pile: index });
}

// 列の上に、同じマークの K から A までがそろっていたら取り除く
function collectSet(game, index, events) {
    const pile = game.tableau[index];
    if (pile.up.length < RANKS || rankOf(pile.up[pile.up.length - 1]) !== 0 || runLength(game, index) < RANKS) return;
    const cards = pile.up.splice(-RANKS);
    game.sets.push(cards);
    events.push({ type: 'set', cards, pile: index, suit: suitOf(cards[0], game.suits) });
    flipTop(game, index, events);
}

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'deal', cards } | { type: 'move', cards, from, to } | { type: 'flip', card, pile } | { type: 'set', cards, pile, suit } | { type: 'win' }
 */
export function applyCommand(game, command) {
    const events = [];
    if (command?.type === 'deal') {
        const error = dealError(game);
        if (error) return { ok: false, error };
        const cards = [];
        for (let i = 0; i < game.tableau.length && game.stock.length; i++) {
            const card = game.stock.pop();
            game.tableau[i].up.push(card);
            cards.push(card);
        }
        events.push({ type: 'deal', cards });
        for (let i = 0; i < game.tableau.length; i++) collectSet(game, i, events);
        game.commands.push({ type: 'deal' });
    } else if (command?.type === 'move') {
        const count = command.count ?? 1;
        const { from, to } = command;
        const error = moveError(game, { from, to, count });
        if (error) return { ok: false, error };
        const cards = game.tableau[from].up.splice(-count);
        game.tableau[to].up.push(...cards);
        events.push({ type: 'move', cards, from, to });
        flipTop(game, from, events);
        // スコーピオンは、上の札をどけた列の下にも、そろった組が出ることがある
        if (game.scorpion) collectSet(game, from, events);
        collectSet(game, to, events);
        game.commands.push({ type: 'move', from, to, count });
    } else {
        return { ok: false, error: '操作が正しくありません' };
    }
    if (game.sets.length === setsOf(game)) {
        game.won = true;
        events.push({ type: 'win' });
    }
    return { ok: true, events };
}

// シード・マークの種類の数・操作の列から局面を再現する（正しくない操作があれば投げる）
export function replay({ seed, suits, small, scorpion, commands = [] }) {
    const game = createGame({ seed, suits, small, scorpion });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`再現できない操作: ${JSON.stringify(command)}（${result.error}）`);
    }
    return game;
}

// 元に戻す：最後の操作を除いた局面（戻すものがなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, suits: game.suits, small: game.small, scorpion: game.scorpion, commands: game.commands.slice(0, -1) });
}

// 今できる操作の一覧（配るを含む）
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    for (let from = 0; from < game.tableau.length; from++) {
        const run = movableLength(game, from);
        for (let count = 1; count <= run; count++) {
            for (let to = 0; to < game.tableau.length; to++) {
                if (!moveError(game, { from, to, count })) commands.push({ type: 'move', from, to, count });
            }
        }
    }
    if (canDeal(game)) commands.push({ type: 'deal' });
    return commands;
}

/**
 * 札を押したときの行き先（列 from の上から count 枚）。なければ null
 * 同じマークの札の上を先に選び（続きが長くなる列ほど先）、次にほかのマークの札の上、最後に空いた列
 * 列の札をそっくり空いた列へ移すだけの手は選ばない
 */
export function tapCommand(game, from, count = 1) {
    const cards = cardsAt(game, from, count);
    if (!cards) return null;
    const pile = game.tableau[from];
    let best = null;
    let bestValue = 0;
    for (let to = 0; to < game.tableau.length; to++) {
        if (moveError(game, { from, to, count })) continue;
        const target = game.tableau[to].up;
        let value;
        if (!target.length) {
            if (!pile.down.length && count === pile.up.length) continue;
            value = 1;
        } else if (follows(game, cards[0], target[target.length - 1])) {
            value = 100 + runLength(game, to);
        } else {
            value = 50;
        }
        if (value > bestValue) {
            bestValue = value;
            best = { type: 'move', from, to, count };
        }
    }
    return best;
}

// 点：500点から始め、1手（元に戻すも含む）ごとに1点減り、1組そろえるごとに100点増える
export const scoreOf = ({ moves = 0, undos = 0, sets = 0 }) => Math.max(0, START_SCORE - moves - undos + SET_SCORE * sets);
