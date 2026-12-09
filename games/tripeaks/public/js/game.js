/**
 * トライピークス・ソリティアのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 場札（tableau）は3つの山（ピーク）に並んだ28枚。上段3枚（各山の頂点）・2段目6枚・3段目9枚・最下段10枚
 *   番号は上から順：段0 = 0〜2、段1 = 3〜8、段2 = 9〜17、段3 = 18〜27
 *   段0の p 番目 = p、段1 = 3 + 2p + k（k は 0〜1）、段2 = 9 + 3p + k（k は 0〜2）、段3 = 18 + 3p + k（k は 0〜3。隣の山と両端を共有する）
 *   段が下がるごとに、上の札は下の2枚（左下と右下）に隠される。下の2枚が両方なくなれば、取れる
 * 台札（foundation）は1枚から始まり、いちばん上の札と数が1つ違う（上でも下でも。A と K はつながる）場札を取って、台札の上に重ねる
 * 山札（stock）は23枚。めくると、台札の上に1枚重なる（どの数でもよい）
 * 点：場札を取るたびに、連続の数（山札をめくると 0 に戻る）が1つ増え、その数の点が入る。頂点を取ると、ボーナス（1つ目 15・2つ目 30・3つ目 30）。上がると、残った山札1枚につき 10 点
 * 場札を全部取れば上がり。山札がなくなり、取れる札もなければ、行き詰まり
 *
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'take', index }   場札 index を取って、台札に重ねる
 *   { type: 'draw' }          山札を1枚めくって、台札に重ねる
 * 局面は、シードと操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const SLOTS = 28;
export const ROW_SIZES = [3, 6, 9, 10];
export const APEX_BONUS = [15, 30, 30];
export const STOCK_BONUS = 10;

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;

// 場札の番号から、段（0〜3）・山の中の位置を引く表
const ROW_START = [0, 3, 9, 18];
export const slotRow = (index) => (index < 3 ? 0 : index < 9 ? 1 : index < 18 ? 2 : 3);

/**
 * 場札の位置（横は札の幅を1とした左端、縦は段）。段3は 0〜9、段2は山ごとに 3p + 0.5 + k、段1は 3p + 1 + k、段0は 3p + 1.5
 */
export function slotPlace(index) {
    const row = slotRow(index);
    const offset = index - ROW_START[row];
    if (row === 0) return { row, x: 3 * offset + 1.5 };
    if (row === 1) return { row, x: 3 * Math.floor(offset / 2) + 1 + (offset % 2) };
    if (row === 2) return { row, x: 3 * Math.floor(offset / 3) + 0.5 + (offset % 3) };
    return { row, x: offset };
}

// 場札 index を隠している2枚（最下段は隠されない）
export const coveredBy = (index) => {
    const row = slotRow(index);
    const offset = index - ROW_START[row];
    if (row === 0) return [3 + 2 * offset, 3 + 2 * offset + 1];
    if (row === 1) {
        const first = 9 + 3 * Math.floor(offset / 2) + (offset % 2);
        return [first, first + 1];
    }
    if (row === 2) {
        const first = 18 + 3 * Math.floor(offset / 3) + (offset % 3);
        return [first, first + 1];
    }
    return [];
};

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

// 2枚が続き数か（数が1つ違う。A と K もつながる）
export const isAdjacent = (a, b) => {
    const diff = Math.abs(rankOf(a) - rankOf(b));
    return diff === 1 || diff === RANKS - 1;
};

// 配る：先頭の28枚が場札、次の1枚が台札、残りの23枚が山札
export function createGame({ seed }) {
    const deck = shuffle(Array.from({ length: SUITS * RANKS }, (_, i) => i), createRandom(seed));
    return {
        seed: seed >>> 0,
        tableau: deck.splice(0, SLOTS), // 取った札は -1
        foundation: deck.splice(0, 1), // 最後の要素が一番上
        stock: deck, // 最後の要素が一番上（次にめくる札）
        score: 0,
        streak: 0,
        peaks: 0, // 取った頂点の数
        bestStreak: 0,
        commands: [],
        won: false
    };
}

export const cloneGame = (game) => ({
    ...game,
    tableau: game.tableau.slice(),
    foundation: game.foundation.slice(),
    stock: game.stock.slice(),
    commands: game.commands.map(command => ({ ...command }))
});

export const topCard = (game) => game.foundation[game.foundation.length - 1];

// その場札が、今取れるか（まだあり、隠している2枚がどちらもない）
export const isExposed = (game, index) => game.tableau[index] >= 0 && coveredBy(index).every(i => game.tableau[i] < 0);

// 取れない理由（取れるなら null）
export function takeError(game, index) {
    if (game.won) return '上がっています';
    if (!Number.isInteger(index) || index < 0 || index >= SLOTS || game.tableau[index] < 0) return 'その札はありません';
    if (!isExposed(game, index)) return '下に札が重なっています';
    return isAdjacent(game.tableau[index], topCard(game)) ? null : '台札と続く数ではありません';
}

// 山札をめくれるか
export const canDraw = (game) => !game.won && game.stock.length > 0;

// 今取れる場札の番号（台札と続く数で、何にも隠れていないもの）
export function takableSlots(game) {
    const list = [];
    if (game.won) return list;
    for (let i = 0; i < SLOTS; i++) if (isExposed(game, i) && isAdjacent(game.tableau[i], topCard(game))) list.push(i);
    return list;
}

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'draw', card } | { type: 'take', card, index, points, streak } | { type: 'peak', index, bonus } | { type: 'win', bonus }
 */
export function applyCommand(game, command) {
    const events = [];
    if (command?.type === 'draw') {
        if (!canDraw(game)) return { ok: false, error: 'めくる札がありません' };
        const card = game.stock.pop();
        game.foundation.push(card);
        game.streak = 0;
        events.push({ type: 'draw', card });
        game.commands.push({ type: 'draw' });
        return { ok: true, events };
    }
    if (command?.type === 'take') {
        const error = takeError(game, command.index);
        if (error) return { ok: false, error };
        const { index } = command;
        const card = game.tableau[index];
        game.tableau[index] = -1;
        game.foundation.push(card);
        game.streak++;
        game.bestStreak = Math.max(game.bestStreak, game.streak);
        game.score += game.streak;
        events.push({ type: 'take', card, index, points: game.streak, streak: game.streak });
        if (slotRow(index) === 0) {
            const bonus = APEX_BONUS[game.peaks];
            game.peaks++;
            game.score += bonus;
            events.push({ type: 'peak', index, bonus });
        }
        game.commands.push({ type: 'take', index });
        if (game.tableau.every(c => c < 0)) {
            game.won = true;
            const bonus = game.stock.length * STOCK_BONUS;
            game.score += bonus;
            events.push({ type: 'win', bonus });
        }
        return { ok: true, events };
    }
    return { ok: false, error: '操作が正しくありません' };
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

// 今できる操作の一覧（取れる札を番号順に、最後にめくる）
export function legalCommands(game) {
    if (game.won) return [];
    const commands = takableSlots(game).map(index => ({ type: 'take', index }));
    if (canDraw(game)) commands.push({ type: 'draw' });
    return commands;
}

// 動かせる手がない（上がっていないのに、取れる札も、めくれる札もない）
export const isStuck = (game) => !game.won && legalCommands(game).length === 0;

// 取った場札の数
export const removedCount = (game) => game.tableau.filter(card => card < 0).length;
