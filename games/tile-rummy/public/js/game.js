/**
 * ラミーキューブ（数字のタイルで作るラミー。2〜4人）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山の並びはシードから決まる）
 *
 * タイルは「色の頭文字＋数字＋a か b」の文字列（例：'R7a'・'B12b'）。色は R 赤・B 青・G 緑・O 橙。数字は 1〜13。
 * ジョーカーは 'J1'・'J2'。タイルは、色4×数字13×2組＋ジョーカー2枚の106枚。席は 0 から人数ぶん。
 *
 * ルール
 * - 各自14枚を持って始める。残りは山。最初に動く人は席0（オンラインは対局ごとにくじで決める。options.firstSeat）
 * - 組：ラン（同じ色で数字が続く3枚以上。1と13はつながらない）か、グループ（同じ数字で色が違う3〜4枚）
 *   ジョーカーはどのタイルの代わりにもなる。ランの中のジョーカーは、並びの位置の数字になる
 * - 手番では、手札のタイルを場に出して組を作る（組む）か、山から1枚引く（引く）。引いたら番は終わり
 * - 組む：場の組は、組み替えてよい（分ける・つなぐ・タイルを動かす）。ただし、番の終わりに、場のどの組も有効で、
 *   場にあったタイルは1枚も手札に戻っておらず、手札のタイルを1枚以上、場に出していること
 * - 最初の出し：まだ一度も出していない人は、手札のタイルだけで作った組（数字の合計が30以上）を出す。その番は場の組を動かせない
 * - 手札がなくなったら上がり。勝った人は、ほかの人の残りの手札の点（数字の合計、ジョーカーは30点）をもらい、ほかの人は引かれる
 * - 山がなくなったら、引く代わりにパスする。全員が続けてパスしたら終わり。手札の点がいちばん少ない人の勝ち
 *   （いちばん少ない人が複数なら引き分けで、点は動かない）
 *
 * 細かい所で決めたこと
 * - ランの両端のジョーカーは、並べた順の位置の数字になる（数字が足りない端には置けない）。画面でタイルを足すときは、
 *   余ったジョーカーを大きい側の端に置く（入らなければ小さい側）。ランにもグループにもなる並び（ジョーカー2枚と1枚など）は、ランとして読む
 * - 1ゲーム＝1回の配り（ラウンド制にしない）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 14;
export const INITIAL_POINTS = 30;
export const JOKER_POINTS = 30;
export const COLORS = ['R', 'B', 'G', 'O'];
export const COLOR_NAMES = { R: '赤', B: '青', G: '緑', O: '橙' };
export const MAX_NUMBER = 13;
export const TILES = [
    ...['a', 'b'].flatMap(copy => COLORS.flatMap(color => Array.from({ length: MAX_NUMBER }, (_, i) => `${color}${i + 1}${copy}`))),
    'J1', 'J2'
];
const TILE_SET = new Set(TILES);
const MAX_LOGS = 400;
const MAX_SETS = 60;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { draw: [], play: ['table'] };

export const isTile = (tile) => typeof tile === 'string' && TILE_SET.has(tile);
export const isJoker = (tile) => tile[0] === 'J';
export const colorOf = (tile) => tile[0];
export const numberOf = (tile) => (isJoker(tile) ? 0 : parseInt(tile.slice(1), 10));
// 同じ色・同じ数字のタイル（a と b）を同じものとして扱う印
export const kindOf = (tile) => (isJoker(tile) ? 'J' : tile.slice(0, -1));
export const tileText = (tile) => (isJoker(tile) ? 'ジョーカー' : `${COLOR_NAMES[colorOf(tile)]}${numberOf(tile)}`);

// タイルの点（数字、ジョーカーは30点）
export const tilePoints = (tile) => (isJoker(tile) ? JOKER_POINTS : numberOf(tile));
export const handPoints = (tiles) => tiles.reduce((sum, t) => sum + tilePoints(t), 0);

// 手札の並び：数字順（同じ数字は色の順）か、色順（同じ色は数字の順）。ジョーカーは最後
export function sortTiles(tiles, mode = 'number') {
    const key = (t) => (isJoker(t) ? [99, 99, t] : mode === 'color' ? [COLORS.indexOf(colorOf(t)), numberOf(t), t] : [numberOf(t), COLORS.indexOf(colorOf(t)), t]);
    return [...tiles].sort((a, b) => {
        const [a1, a2, a3] = key(a);
        const [b1, b2, b3] = key(b);
        return a1 - b1 || a2 - b2 || (a3 < b3 ? -1 : a3 > b3 ? 1 : 0);
    });
}

export const normalizeCount = (count) => (Number(count) >= MIN_PLAYERS && Number(count) <= MAX_PLAYERS ? Math.floor(Number(count)) : 2);

// ---- 組の形 ----

// 並べた順のまま、ランか。ランなら { type: 'run', values: 各タイルの数字 }。そうでなければ null
function runShape(tiles) {
    const n = tiles.length;
    if (n < 3 || n > MAX_NUMBER) return null;
    let color = null;
    let start = null;
    for (let i = 0; i < n; i++) {
        const tile = tiles[i];
        if (isJoker(tile)) continue;
        if (color !== null && colorOf(tile) !== color) return null;
        color = colorOf(tile);
        const s = numberOf(tile) - i;
        if (start === null) start = s;
        else if (start !== s) return null;
    }
    if (start === null || start < 1 || start + n - 1 > MAX_NUMBER) return null;
    return { type: 'run', color, values: tiles.map((_, i) => start + i) };
}

// グループか。グループなら { type: 'group', values }。そうでなければ null
function groupShape(tiles) {
    const n = tiles.length;
    if (n < 3 || n > 4) return null;
    const plain = tiles.filter(t => !isJoker(t));
    if (plain.length === 0) return null;
    const number = numberOf(plain[0]);
    if (!plain.every(t => numberOf(t) === number)) return null;
    if (new Set(plain.map(colorOf)).size !== plain.length) return null;
    return { type: 'group', values: tiles.map(() => number) };
}

/**
 * 並べた順のまま、組になるかを調べる。ならなければ null
 * 返す値：{ type: 'run' | 'group', values: 各タイルが表す数字, points: その合計 }
 */
export function analyzeSet(tiles) {
    if (!Array.isArray(tiles) || !tiles.every(isTile) || new Set(tiles).size !== tiles.length) return null;
    const shape = runShape(tiles) ?? groupShape(tiles);
    return shape && { ...shape, points: shape.values.reduce((sum, v) => sum + v, 0) };
}

/**
 * タイルの集まりを、組になる並びに直す。すでに組になる並びなら、その順のまま。ならなければ null
 * ランは数字の小さい順（ジョーカーは穴を埋め、余ったジョーカーは大きい側の端、入らなければ小さい側の端）、
 * グループは色の順（ジョーカーは最後）
 */
export function arrangeSet(tiles) {
    if (!Array.isArray(tiles) || tiles.length < 3 || tiles.length > MAX_NUMBER || !tiles.every(isTile) || new Set(tiles).size !== tiles.length) return null;
    if (analyzeSet(tiles)) return [...tiles];
    const jokers = tiles.filter(isJoker);
    const plain = tiles.filter(t => !isJoker(t));
    if (plain.length === 0) return null;
    if (plain.every(t => numberOf(t) === numberOf(plain[0]))) {
        const out = [...plain.sort((a, b) => COLORS.indexOf(colorOf(a)) - COLORS.indexOf(colorOf(b))), ...jokers];
        return analyzeSet(out) ? out : null;
    }
    if (!plain.every(t => colorOf(t) === colorOf(plain[0]))) return null;
    const sorted = [...plain].sort((a, b) => numberOf(a) - numberOf(b));
    const at = new Map(sorted.map(t => [numberOf(t), t]));
    if (at.size !== sorted.length) return null;
    const low = numberOf(sorted[0]);
    const high = numberOf(sorted.at(-1));
    const spare = [...jokers];
    const out = [];
    for (let n = low; n <= high; n++) {
        if (at.has(n)) out.push(at.get(n));
        else if (spare.length > 0) out.push(spare.pop());
        else return null;
    }
    let top = high;
    while (spare.length > 0) {
        if (top < MAX_NUMBER) {
            out.push(spare.pop());
            top++;
        } else out.unshift(spare.pop());
    }
    return analyzeSet(out) ? out : null;
}

export const setKey = (tiles) => [...tiles].sort().join(',');
export const setText = (tiles) => {
    const shape = analyzeSet(tiles);
    return shape ? (shape.type === 'run' ? `ラン（${shape.values[0]}〜${shape.values.at(-1)}）` : `グループ（${shape.values[0]}）`) : '組';
};

/**
 * 番の終わりの場（newTable）が、決まりに合うかを調べる（画面の確定の前の確かめと、Game の両方が使う）
 *   table：番の前の場（タイルの並びの配列）、hand：手札、melded：もう最初の出しを終えているか
 * 返す値：{ ok: true, sets: 並びを直した場, placed: 手札から出したタイル, initial: 最初の出しの合計（まだなら）}
 *         か { ok: false, error: 断る理由 }
 */
export function checkPlay({ table, hand, melded, newTable }) {
    const fail = (error) => ({ ok: false, error });
    if (!Array.isArray(newTable) || newTable.length > MAX_SETS || !newTable.every(Array.isArray)) return fail('場の形が正しくありません');
    const sets = [];
    for (const tiles of newTable) {
        if (!tiles.every(isTile)) return fail('知らないタイルがあります');
        const arranged = arrangeSet(tiles);
        if (!arranged) return fail(tiles.length < 3 ? '3枚に満たない組があります' : '組になっていないところがあります');
        sets.push(arranged);
    }
    const flat = sets.flat();
    if (new Set(flat).size !== flat.length) return fail('同じタイルが重なっています');
    const before = new Set(table.flat());
    const owned = new Set(hand);
    const present = new Set(flat);
    for (const tile of before) if (!present.has(tile)) return fail('場のタイルは、手札に戻せません');
    const placed = flat.filter(t => !before.has(t));
    if (placed.some(t => !owned.has(t))) return fail('持っていないタイルです');
    if (placed.length === 0) return fail('手札のタイルを1枚以上、出します');
    if (melded) return { ok: true, sets, placed, initial: null };
    // 最初の出し：場の組はそのまま。新しい組は、手札のタイルだけで作る
    const wanted = new Map();
    table.forEach(tiles => wanted.set(setKey(tiles), (wanted.get(setKey(tiles)) ?? 0) + 1));
    const fresh = [];
    for (const tiles of sets) {
        const key = setKey(tiles);
        if ((wanted.get(key) ?? 0) > 0) wanted.set(key, wanted.get(key) - 1);
        else fresh.push(tiles);
    }
    if ([...wanted.values()].some(n => n > 0)) return fail('最初の出しでは、場の組は動かせません');
    if (fresh.some(tiles => tiles.some(t => before.has(t)))) return fail('最初の出しは、手札のタイルだけで作ります');
    const initial = fresh.reduce((sum, tiles) => sum + analyzeSet(tiles).points, 0);
    if (initial < INITIAL_POINTS) return fail(`最初の出しは、合計${INITIAL_POINTS}点以上です（いま${initial}点）`);
    return { ok: true, sets, placed, initial };
}

/**
 * ゲームの点を計算する（Game の外でも使えるように分けてある）
 * points：各席の、残った手札の点。out：上がった席（山がなくなって終わったときは null）
 * 返す値：{ winners, deltas }。勝った人が1人なら、ほかの人は（自分の点 − 勝った人の点）を引かれ、勝った人がその合計をもらう
 */
export function scoreGame(points, out) {
    const low = out !== null ? points[out] : Math.min(...points);
    const winners = out !== null ? [out] : points.flatMap((p, seat) => (p === low ? [seat] : []));
    if (winners.length > 1) return { winners, deltas: points.map(() => 0) };
    const [winner] = winners;
    const deltas = points.map((p, seat) => (seat === winner ? 0 : -(p - low)));
    deltas[winner] = -deltas.reduce((sum, d) => sum + d, 0);
    return { winners, deltas };
}

export default class Game {
    // players: [{ name, isCPU }]（2〜4人）、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('人数は2〜4人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], score: 0, melded: false
        }));
        this.phase = 'play';         // play：手番の操作を待つ / end：終わり
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.stock = [];             // 山（上は末尾）
        this.table = [];             // 場の組（タイルの並びの配列）
        this.passes = 0;             // 山がなくなってから、続けてパスした人の数
        this.winners = [];
        this.deltas = [];
        this.reveal = [];            // 終わったときの、各席の残った手札
        this.lastMove = null;        // 直前の操作 { seat, type, placed, seq }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const handler = command.type === 'draw' ? this.draw : this.play;
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = structuredClone(command[key]);
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'draw' }：山から1枚引く（山がなければパス）。番が終わる
    draw(seat) {
        const player = this.players[seat];
        if (this.stock.length > 0) {
            const tile = this.stock.pop();
            player.hand = sortTiles([...player.hand, tile]);
            this.passes = 0;
            this.lastMove = { seat, type: 'draw', placed: [], seq: this.commands.length + 1 };
            this.log(`${player.name}：山から引きました`);
            this.nextTurn(seat);
            return true;
        }
        this.passes++;
        this.lastMove = { seat, type: 'pass', placed: [], seq: this.commands.length + 1 };
        this.log(`${player.name}：パスしました`);
        if (this.passes >= this.players.length) this.finish(null);
        else this.nextTurn(seat);
        return true;
    }

    // { type: 'play', table: [[タイル…]…] }：番の終わりの場を、まるごと指定する
    play(seat, { table }) {
        const player = this.players[seat];
        const result = checkPlay({ table: this.table, hand: player.hand, melded: player.melded, newTable: table });
        if (!result.ok) return this.fail(result.error);
        const placed = new Set(result.placed);
        player.hand = player.hand.filter(t => !placed.has(t));
        player.melded = true;
        this.table = result.sets;
        this.passes = 0;
        this.lastMove = { seat, type: 'play', placed: sortTiles(result.placed), seq: this.commands.length + 1 };
        const tiles = this.lastMove.placed.map(tileText).join('・');
        this.log(`${player.name}：${result.placed.length}枚を出しました${result.initial === null ? '' : `（最初の出し ${result.initial}点）`}：${tiles}`);
        if (player.hand.length === 0) this.finish(seat);
        else this.nextTurn(seat);
        return true;
    }

    // ---- 進行 ----

    deal() {
        const deck = shuffle([...TILES], this.random);
        this.players.forEach(p => { p.hand = []; });
        for (let i = 0; i < HAND_SIZE; i++) this.players.forEach(p => p.hand.push(deck.pop()));
        this.players.forEach(p => { p.hand = sortTiles(p.hand); });
        this.stock = deck;
        this.table = [];
        this.turn = this.firstSeat;
        this.log(`${this.players.length}人で始めました`);
    }

    nextTurn(seat) {
        this.turn = (seat + 1) % this.players.length;
    }

    // 終わる：out は上がった席（山がなくなって終わったときは null）
    finish(out) {
        const left = this.players.map(p => handPoints(p.hand));
        const { winners, deltas } = scoreGame(left, out);
        this.phase = 'end';
        this.winners = winners;
        this.deltas = deltas;
        this.players.forEach((p, i) => { p.score += deltas[i]; });
        this.reveal = this.players.map(p => sortTiles(p.hand));
        const names = winners.map(id => this.players[id].name).join('と');
        this.log(out !== null ? `${names}が上がりました` : winners.length > 1 ? (winners.length === this.players.length ? '全員がパスして、引き分けです' : `全員がパスして、手札の点がいちばん少ない${names}が同点で1位です`) : `全員がパスして、手札の点がいちばん少ない${names}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態
    publicState() {
        return {
            phase: this.phase,
            turn: this.phase === 'end' ? null : this.turn,
            moves: this.commands.length,
            stockCount: this.stock.length,
            passes: this.passes,
            table: structuredClone(this.table),
            lastMove: this.lastMove && structuredClone(this.lastMove),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score, melded: p.melded
            }))
        };
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    // 保存する形（参加者・設定・操作の記録）。オンライン対戦のサーバーもこの形で保存する
    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}
