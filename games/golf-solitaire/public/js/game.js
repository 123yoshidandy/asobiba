/**
 * ゴルフ・ソリティアのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 場（columns）は7列×5枚の35枚で、全部表向き。列の配列は、奥（上）から手前（下）の順で、最後の1枚（一番下）だけが取れる
 * 捨て札（waste）は1枚から始まり、一番上の札と数が1つ違う（上でも下でも）場の札を取って、捨て札に重ねる
 *   A と K をつなぐか（wrap）は設定。既定はつながない（A は 2 の隣だけ、K は Q の隣だけ）
 * 山札（stock）は16枚。めくると、捨て札の上に1枚重なる（どの数でもよい）。めくり直しはない
 * 場の札を全部取れば上がり（0 枚）。点は、残った場の札の枚数（少ないほどよい）
 * 山札がなくなり、取れる札もなければ、そのホールは終わり（行き詰まり）
 *
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'take', col }   列 col の一番下の札を取って、捨て札に重ねる
 *   { type: 'draw' }        山札を1枚めくって、捨て札に重ねる
 * 局面は、シード・A と K の設定・操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const COLUMNS = 7;
export const COLUMN_SIZE = 5;
export const TABLEAU_SIZE = COLUMNS * COLUMN_SIZE;
export const HOLES = 9;
// ラウンドの合計が、この点（1ホール平均 3枚）以下なら「勝ち」として成績に送る
export const ROUND_PAR = 27;

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;
export const normalizeWrap = (value) => value === true;

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。解ける配置を探すときと、ラウンドの各ホールに使う）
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

// 2枚が続き数か（数が1つ違う。wrap なら A と K もつながる）
export const isAdjacent = (a, b, wrap = false) => {
    const diff = Math.abs(rankOf(a) - rankOf(b));
    return diff === 1 || (wrap && diff === RANKS - 1);
};

// 配る：列ごとに5枚（計35枚）、次の1枚が捨て札、残りの16枚が山札
export function createGame({ seed, wrap = false }) {
    const deck = shuffle(Array.from({ length: SUITS * RANKS }, (_, i) => i), createRandom(seed));
    return {
        seed: seed >>> 0,
        wrap: normalizeWrap(wrap),
        columns: Array.from({ length: COLUMNS }, () => deck.splice(0, COLUMN_SIZE)),
        waste: deck.splice(0, 1), // 最後の要素が一番上
        stock: deck, // 最後の要素が一番上（次にめくる札）
        commands: [],
        won: false
    };
}

export const cloneGame = (game) => ({
    ...game,
    columns: game.columns.map(column => column.slice()),
    waste: game.waste.slice(),
    stock: game.stock.slice(),
    commands: game.commands.map(command => ({ ...command }))
});

export const topCard = (game) => game.waste[game.waste.length - 1];

// 残った場の札の枚数（点。少ないほどよい）
export const remainingCount = (game) => game.columns.reduce((sum, column) => sum + column.length, 0);

// 取った場の札の数
export const removedCount = (game) => TABLEAU_SIZE - remainingCount(game);

// 列の一番下の札（なければ -1）
export const bottomOf = (game, col) => game.columns[col]?.at(-1) ?? -1;

// 取れない理由（取れるなら null）
export function takeError(game, col) {
    if (game.won) return '上がっています';
    if (!Number.isInteger(col) || col < 0 || col >= COLUMNS || !game.columns[col].length) return 'その列に札がありません';
    return isAdjacent(bottomOf(game, col), topCard(game), game.wrap) ? null : '捨て札と続く数ではありません';
}

// 山札をめくれるか
export const canDraw = (game) => !game.won && game.stock.length > 0;

// 今取れる列の番号（一番下の札が、捨て札と続く数のもの）
export const takableColumns = (game) => (game.won ? [] : Array.from({ length: COLUMNS }, (_, col) => col).filter(col => !takeError(game, col)));

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'draw', card } | { type: 'take', card, col, left } | { type: 'win' }（left は、取ったあとの残り枚数）
 */
export function applyCommand(game, command) {
    const events = [];
    if (command?.type === 'draw') {
        if (!canDraw(game)) return { ok: false, error: 'めくる札がありません' };
        const card = game.stock.pop();
        game.waste.push(card);
        events.push({ type: 'draw', card });
        game.commands.push({ type: 'draw' });
        return { ok: true, events };
    }
    if (command?.type === 'take') {
        const error = takeError(game, command.col);
        if (error) return { ok: false, error };
        const { col } = command;
        const card = game.columns[col].pop();
        game.waste.push(card);
        events.push({ type: 'take', card, col, left: remainingCount(game) });
        game.commands.push({ type: 'take', col });
        if (remainingCount(game) === 0) {
            game.won = true;
            events.push({ type: 'win' });
        }
        return { ok: true, events };
    }
    return { ok: false, error: '操作が正しくありません' };
}

// シード・A と K の設定・操作の列から局面を再現する（正しくない操作があれば投げる）
export function replay({ seed, wrap = false, commands = [] }) {
    const game = createGame({ seed, wrap });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`再現できない操作: ${JSON.stringify(command)}（${result.error}）`);
    }
    return game;
}

// 元に戻す：最後の操作を除いた局面（戻すものがなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, wrap: game.wrap, commands: game.commands.slice(0, -1) });
}

// 今できる操作の一覧（取れる列を番号順に、最後にめくる）
export function legalCommands(game) {
    if (game.won) return [];
    const commands = takableColumns(game).map(col => ({ type: 'take', col }));
    if (canDraw(game)) commands.push({ type: 'draw' });
    return commands;
}

// そのホールが終わっている（上がったか、動かせる手がない）
export const isStuck = (game) => !game.won && legalCommands(game).length === 0;
export const isFinished = (game) => game.won || isStuck(game);
