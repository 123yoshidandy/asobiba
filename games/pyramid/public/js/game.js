/**
 * ピラミッド・ソリティアのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 数は A=1 … K=13。合計が13になる2枚（K は1枚）を取っていき、ピラミッド28枚をすべて取れば上がり
 * ピラミッドは7段・28枚。段 r（0〜6）の c 番目（0〜r）の札は、番号 r(r+1)/2 + c。下の段の2枚（r+1 段の c と c+1）に隠れている
 * 場所の名前：'p0'〜'p27' ピラミッドの札・'w' めくった札の一番上。山札（'s'）の札は、めくるまで使えない
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'draw' }                山札を1枚めくる（山札がなければ、めくった札を山札に戻す。戻せる回数は決まっている）
 *   { type: 'remove', a, b }        a と b の2枚を取る（b を省くと、K を1枚だけ取る）
 * 局面は、シード・めくり直しの回数・操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, hashSeed, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const ROWS = 7;
export const SLOTS = (ROWS * (ROWS + 1)) / 2; // 28
export const TARGET = 13;
// 山札のめくり直しの回数の選択肢（0 は回数の制限なし）
export const REDEAL_CHOICES = [1, 2, 3, 0];
export const DEFAULT_REDEALS = 2;

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;
// 札の数（A=1 … K=13）
export const valueOf = (card) => rankOf(card) + 1;
export const normalizeRedeals = (value) => (REDEAL_CHOICES.includes(Number(value)) && value !== '' && value !== null ? Number(value) : DEFAULT_REDEALS);
// めくり直せる回数の上限（制限なしは Infinity）
export const redealLimit = (redeals) => (normalizeRedeals(redeals) === 0 ? Infinity : normalizeRedeals(redeals));

// ピラミッドの番号と、段・列の変換
export const slotRow = (index) => Math.floor((Math.sqrt(8 * index + 1) - 1) / 2);
export const slotCol = (index) => index - (slotRow(index) * (slotRow(index) + 1)) / 2;
export const slotIndex = (row, col) => (row * (row + 1)) / 2 + col;
// 札 index を隠している2枚（一番下の段は隠されない）
export const coveredBy = (index) => {
    const row = slotRow(index);
    if (row >= ROWS - 1) return [];
    const col = slotCol(index);
    return [slotIndex(row + 1, col), slotIndex(row + 1, col + 1)];
};

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。解ける配置を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

// 配る：先頭の28枚でピラミッドを作り、残りの24枚が山札
export function createGame({ seed, redeals = DEFAULT_REDEALS }) {
    const deck = shuffle(Array.from({ length: SUITS * RANKS }, (_, i) => i), createRandom(seed));
    return {
        seed: seed >>> 0,
        redeals: normalizeRedeals(redeals),
        pyramid: deck.splice(0, SLOTS), // 取った札は -1
        stock: deck, // 最後の要素が一番上（次にめくる札）
        waste: [], // 最後の要素が一番上
        recycled: 0, // 山札に戻した回数
        commands: [],
        won: false
    };
}

export const cloneGame = (game) => ({
    ...game,
    pyramid: game.pyramid.slice(),
    stock: game.stock.slice(),
    waste: game.waste.slice(),
    commands: game.commands.map(command => ({ ...command }))
});

const isPyramidPlace = (place) => typeof place === 'string' && /^p\d+$/.test(place) && Number(place.slice(1)) < SLOTS;

// その段の札が、今取れるか（まだあり、隠している2枚がどちらもない）
export const isExposed = (game, index) => game.pyramid[index] >= 0 && coveredBy(index).every(i => game.pyramid[i] < 0);

// 場所にある、今使える札（なければ null）
export function cardAt(game, place) {
    if (place === 'w') return game.waste.length ? game.waste[game.waste.length - 1] : null;
    if (!isPyramidPlace(place)) return null;
    const index = Number(place.slice(1));
    return isExposed(game, index) ? game.pyramid[index] : null;
}

// 今使える札の場所（ピラミッドの番号順、最後にめくった札）
export function availablePlaces(game) {
    const places = [];
    for (let i = 0; i < SLOTS; i++) if (isExposed(game, i)) places.push(`p${i}`);
    if (game.waste.length) places.push('w');
    return places;
}

// 取れない理由（取れるなら null）。b を省くと K の1枚取り
export function removeError(game, { a, b = null }) {
    if (game.won) return '上がっています';
    const first = cardAt(game, a);
    if (first === null) return '使えない札です';
    if (b === null || b === undefined) return valueOf(first) === TARGET ? null : '合計が13になる2枚を選びます（K は1枚で取れます）';
    if (a === b) return '同じ札です';
    const second = cardAt(game, b);
    if (second === null) return '使えない札です';
    return valueOf(first) + valueOf(second) === TARGET ? null : '合計が13になりません';
}

// 山札をめくれるか（山札があるか、めくり直せる回数が残っている）
export const canDraw = (game) => !game.won && (game.stock.length > 0 || (game.waste.length > 0 && game.recycled < redealLimit(game.redeals)));

// めくり直せる残りの回数（制限なしは Infinity）
export const redealsLeft = (game) => redealLimit(game.redeals) - game.recycled;

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'draw', card } | { type: 'recycle' } | { type: 'remove', cards, places } | { type: 'win' }
 */
export function applyCommand(game, command) {
    const events = [];
    if (command?.type === 'draw') {
        if (!canDraw(game)) return { ok: false, error: 'めくる札がありません' };
        if (game.stock.length) {
            const card = game.stock.pop();
            game.waste.push(card);
            events.push({ type: 'draw', card });
        } else {
            game.stock = game.waste.reverse();
            game.waste = [];
            game.recycled++;
            events.push({ type: 'recycle' });
        }
        game.commands.push({ type: 'draw' });
        return { ok: true, events };
    }
    if (command?.type === 'remove') {
        const a = command.a;
        const b = command.b ?? null;
        const error = removeError(game, { a, b });
        if (error) return { ok: false, error };
        const places = b === null ? [a] : [a, b];
        const cards = places.map(place => cardAt(game, place));
        for (const place of places) {
            if (place === 'w') game.waste.pop();
            else game.pyramid[Number(place.slice(1))] = -1;
        }
        events.push({ type: 'remove', cards, places });
        game.commands.push(b === null ? { type: 'remove', a } : { type: 'remove', a, b });
        if (game.pyramid.every(card => card < 0)) {
            game.won = true;
            events.push({ type: 'win' });
        }
        return { ok: true, events };
    }
    return { ok: false, error: '操作が正しくありません' };
}

// シード・めくり直しの回数・操作の列から局面を再現する（正しくない操作があれば投げる）
export function replay({ seed, redeals, commands = [] }) {
    const game = createGame({ seed, redeals });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`再現できない操作: ${JSON.stringify(command)}（${result.error}）`);
    }
    return game;
}

// 元に戻す：最後の操作を除いた局面（戻すものがなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, redeals: game.redeals, commands: game.commands.slice(0, -1) });
}

// 今できる操作の一覧（K の1枚取り・2枚の組・めくる）
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    const places = availablePlaces(game);
    for (let i = 0; i < places.length; i++) {
        const first = cardAt(game, places[i]);
        if (valueOf(first) === TARGET) commands.push({ type: 'remove', a: places[i] });
        for (let j = i + 1; j < places.length; j++) {
            if (valueOf(first) + valueOf(cardAt(game, places[j])) === TARGET) commands.push({ type: 'remove', a: places[i], b: places[j] });
        }
    }
    if (canDraw(game)) commands.push({ type: 'draw' });
    return commands;
}

// 山札とめくった札を何周めくっても、取れる組がない（K もない）。ピラミッドが変わらないので、この先も取れない
function noRemovalLeft(game) {
    const exposed = [];
    for (let i = 0; i < SLOTS; i++) if (isExposed(game, i)) exposed.push(valueOf(game.pyramid[i]));
    const values = new Set(exposed);
    if (exposed.some(value => value === TARGET || values.has(TARGET - value))) return false;
    return [...game.stock, ...game.waste].every(card => valueOf(card) !== TARGET && !values.has(TARGET - valueOf(card)));
}

// 動かせる手がない（上がっていないのに、取れる札も、めくれる札もない）
// めくり直しが無制限のときは、何周めくっても取れる組が出ないと分かれば行き詰まりにする
export const isStuck = (game) => !game.won && (legalCommands(game).length === 0 || (redealLimit(game.redeals) === Infinity && noRemovalLeft(game)));

// 取った数（ピラミッドの残りの札の数の逆）
export const removedCount = (game) => game.pyramid.filter(card => card < 0).length;
