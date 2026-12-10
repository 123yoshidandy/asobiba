/**
 * アコーディオンのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * 52枚を1列に並べ、1枚ずつの山にする。山は、スート（柄）か数字が同じなら、すぐ左の山、または3つ左の山に重ねられる
 * 重ねると、動かした山の全部が、重ねた先の山の上に載り、列が1つ短くなる。全部が1山になれば上がり
 * 次の重ねられるかどうかは、各山の一番上の札だけで決まる
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 局面：piles は山の列（左から）。各山は下から上の順の札（最後が一番上）
 * 操作（command）はすべて applyCommand に通す：{ type: 'move', from, to }（from の山を、to の山の上へ。to は from - 1 か from - 3）
 * 局面は、シードと操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const CARDS = SUITS * RANKS;
export const REACH = [1, 3]; // 重ねられる距離（すぐ左と、3つ左）
// ディール番号（シード）の範囲。画面で番号を打ち込めるよう、6桁までにする
export const DEAL_MAX = 999999;

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;

// 2枚が重ねられる組か：スートか、ランクが同じ
export const matches = (a, b) => suitOf(a) === suitOf(b) || rankOf(a) === rankOf(b);

// ディール番号を 1〜DEAL_MAX の整数にそろえる（正しくなければ null）
export function normalizeDeal(value) {
    const text = typeof value === 'string' ? value.trim() : value;
    if (text === '' || text === null || text === undefined) return null;
    const n = Number(text);
    return Number.isInteger(n) && n >= 1 && n <= DEAL_MAX ? n : null;
}

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。テストと測定で使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 配る：シャッフルして、1枚ずつの山を並べる
export function createGame({ seed }) {
    const deck = shuffle(Array.from({ length: CARDS }, (_, i) => i), createRandom(seed));
    return {
        seed: seed >>> 0,
        piles: deck.map(card => [card]),
        commands: [],
        won: false
    };
}

export const cloneGame = (game) => ({
    ...game,
    piles: game.piles.map(pile => pile.slice()),
    commands: game.commands.slice()
});

export const topOf = (pile) => pile[pile.length - 1];

// from の山を、to の山の上へ動かせない理由（動かせるなら null）
export function moveError(game, { from, to }) {
    if (game.won) return '上がっています';
    const n = game.piles.length;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= n || to < 0 || to >= n) return '場所が正しくありません';
    if (!REACH.includes(from - to)) return 'すぐ左か、3つ左の山にだけ重ねられます';
    return matches(topOf(game.piles[from]), topOf(game.piles[to])) ? null : 'スートか数字が同じ札にだけ重ねられます';
}

// from の山から、今動かせる行き先（左から近い順ではなく、遠い順。from - 3 が先）
export function destinations(game, from) {
    if (game.won || !game.piles[from]) return [];
    return [...REACH].reverse().map(d => from - d).filter(to => !moveError(game, { from, to }));
}

// 今できる操作の一覧
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    for (let from = 1; from < game.piles.length; from++) {
        for (const to of destinations(game, from)) commands.push({ type: 'move', from, to });
    }
    return commands;
}

// 動かせる山（行き先がある山）の番号
export const movablePiles = (game) => [...new Set(legalCommands(game).map(c => c.from))];

// 行き詰まり：上がっておらず、動かせる手がない
export const isStuck = (game) => !game.won && legalCommands(game).length === 0;

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'move', from, to, cards } | { type: 'win' } | { type: 'stuck' }
 */
export function applyCommand(game, command) {
    if (command?.type !== 'move') return { ok: false, error: '操作が正しくありません' };
    const error = moveError(game, command);
    if (error) return { ok: false, error };
    const { from, to } = command;
    const cards = game.piles.splice(from, 1)[0];
    game.piles[to].push(...cards);
    game.commands.push({ type: 'move', from, to });
    const events = [{ type: 'move', from, to, cards }];
    if (game.piles.length === 1) {
        game.won = true;
        events.push({ type: 'win' });
    } else if (isStuck(game)) {
        events.push({ type: 'stuck' });
    }
    return { ok: true, events };
}

// シードと操作の列から局面を再現する（正しくない操作があれば投げる）
export function replay({ seed, commands = [] }) {
    const game = createGame({ seed });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`再現できない操作: ${JSON.stringify(command)}（${result.error}）`);
    }
    return game;
}

// 元に戻す：最後の操作を除いた局面（戻すものがなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, commands: game.commands.slice(0, -1) });
}

/**
 * 札を押したときの行き先。行き先が1つだけならその操作、複数（または0）なら null
 * 行き先が複数のときは、画面が行き先を選ばせる（destinations）
 */
export function tapCommand(game, from) {
    const list = destinations(game, from);
    return list.length === 1 ? { type: 'move', from, to: list[0] } : null;
}
