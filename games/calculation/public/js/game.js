/**
 * カルキュレーションのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 組札は4つ。f0 は A から1ずつ、f1 は 2 から2ずつ、f2 は 3 から3ずつ、f3 は 4 から4ずつ増やし、13 を超えたら 13 を引く（K で終わる）
 *   f0: A 2 3 4 … K ／ f1: 2 4 6 8 10 Q A 3 5 7 9 J K ／ f2: 3 6 9 Q 2 5 8 J A 4 7 10 K ／ f3: 4 8 Q 3 7 J 2 6 10 A 5 9 K
 *   A・2・3・4 の4枚は、最初から組札の土台に置いてある（残りの48枚が山札）
 * 場所の名前：'s' 山札の一番上（めくった札）・'w0'〜'w3' 控え（何枚でも重ねられる）・'f0'〜'f3' 組札。行き先の 'f' は、置ける組札のうち番号が一番小さいもの
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'move', from, to }   from の一番上の札を to へ動かす（山札→控え・山札→組札・控え→組札だけ。控えどうしは動かせない）
 * 局面は、シードと操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const FOUNDATIONS = 4;
export const WASTES = 4;
export const KING = RANKS - 1;

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;

// 組札 i の土台の札（A♠・2♥・3♦・4♣）
export const baseCard = (i) => cardOf(i, i);

// 組札 i に、count 枚置いたあと、次に置くランク（0 が A）。13枚そろっていたら null
export const needRank = (i, count) => (count >= RANKS ? null : ((i + 1) * (count + 1) - 1) % RANKS);

// 組札の列のうち、n 枚目（0 始まり）のランク
export const sequenceRank = (i, n) => ((i + 1) * (n + 1) - 1) % RANKS;

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。解ける配置を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export function seedFromText(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    return h >>> 0;
}

// 配る：土台の4枚を組札に置き、残りの48枚を山札にする
export function createGame({ seed }) {
    const bases = Array.from({ length: FOUNDATIONS }, (_, i) => baseCard(i));
    const deck = Array.from({ length: SUITS * RANKS }, (_, i) => i).filter(card => !bases.includes(card));
    shuffle(deck, createRandom(seed));
    return {
        seed: seed >>> 0,
        stock: deck, // 最後の要素が一番上（今の札）
        waste: Array.from({ length: WASTES }, () => []), // 控え。最後の要素が一番上
        foundations: bases.map(card => [card]), // 組札。最後の要素が一番上
        commands: [],
        won: false
    };
}

export const cloneGame = (game) => ({
    ...game,
    stock: game.stock.slice(),
    waste: game.waste.map(pile => pile.slice()),
    foundations: game.foundations.map(pile => pile.slice()),
    commands: game.commands.slice()
});

const index = (place) => Number(place.slice(1));
const isWaste = (place) => /^w[0-3]$/.test(place);
const isFoundation = (place) => /^f[0-3]$/.test(place);

// 今の札（山札の一番上）。なければ undefined
export const currentCard = (game) => game.stock[game.stock.length - 1];

// from の一番上の札。なければ undefined
export function topCard(game, from) {
    if (from === 's') return currentCard(game);
    if (isWaste(from)) return game.waste[index(from)].at(-1);
    if (isFoundation(from)) return game.foundations[index(from)].at(-1);
    return undefined;
}

// 札 card を置ける組札の番号（番号の小さい順）
export function foundationsFor(game, card) {
    const found = [];
    for (let i = 0; i < FOUNDATIONS; i++) {
        if (needRank(i, game.foundations[i].length) === rankOf(card)) found.push(i);
    }
    return found;
}

// 動かせない理由（動かせるなら null）
export function moveError(game, { from, to }) {
    if (game.won) return '上がっています';
    if (typeof from !== 'string' || typeof to !== 'string') return '場所が正しくありません';
    if (from !== 's' && !isWaste(from)) return '動かせる札がありません';
    const card = topCard(game, from);
    if (card === undefined) return '動かせる札がありません';
    if (to === 'f') return foundationsFor(game, card).length ? null : '組札に置けません';
    if (isFoundation(to)) return foundationsFor(game, card).includes(index(to)) ? null : 'その組札には置けません';
    if (isWaste(to)) return from === 's' ? null : '控えの札は、組札にだけ動かせます';
    return '場所が正しくありません';
}

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'move', card, from, to } | { type: 'win' }
 */
export function applyCommand(game, command) {
    if (command?.type !== 'move') return { ok: false, error: '操作が正しくありません' };
    const error = moveError(game, command);
    if (error) return { ok: false, error };
    const card = topCard(game, command.from);
    const to = command.to === 'f' ? `f${foundationsFor(game, card)[0]}` : command.to;
    if (command.from === 's') game.stock.pop();
    else game.waste[index(command.from)].pop();
    (isFoundation(to) ? game.foundations : game.waste)[index(to)].push(card);
    game.commands.push({ type: 'move', from: command.from, to });
    const events = [{ type: 'move', card, from: command.from, to }];
    if (game.foundations.every(pile => pile.length === RANKS)) {
        game.won = true;
        events.push({ type: 'win' });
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

// 今できる操作の一覧
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    for (const from of ['s', ...Array.from({ length: WASTES }, (_, i) => `w${i}`)]) {
        const card = topCard(game, from);
        if (card === undefined) continue;
        for (const i of foundationsFor(game, card)) commands.push({ type: 'move', from, to: `f${i}` });
        if (from === 's') for (let j = 0; j < WASTES; j++) commands.push({ type: 'move', from, to: `w${j}` });
    }
    return commands;
}

// 札を押したときの、組札への操作（なければ null）
export function tapCommand(game, from) {
    const command = { type: 'move', from, to: 'f' };
    return moveError(game, command) ? null : command;
}

/**
 * 「自動で上がる」の操作の列（game は書き換えない）
 * 山札がなくなり、控えの一番上を組札へ順に置いていくだけで上がれるときだけ、その列を返す（そうでなければ空）
 */
export function autoCompleteCommands(game) {
    if (game.won || game.stock.length) return [];
    const sim = cloneGame(game);
    const commands = [];
    for (let moved = true; moved && !sim.won;) {
        moved = false;
        for (let j = 0; j < WASTES; j++) {
            const command = tapCommand(sim, `w${j}`);
            if (!command) continue;
            applyCommand(sim, command);
            commands.push(sim.commands.at(-1));
            moved = true;
        }
    }
    return sim.won ? commands : [];
}

export const canAutoComplete = (game) => autoCompleteCommands(game).length > 0;
