/**
 * ドミノ（ダブルシックスのブロックドミノ）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * 牌は「小さい目＋大きい目」の2文字（例：'35'・'66'・'04'）。目は 0（空白）〜6。全部で28枚
 * 席は時計回りに 0→1→2→3
 *
 * ルール（ブロックゲーム：山札から引かない）
 * - 2〜4人。28枚から、1人に7枚ずつ配る（残りは使わない）
 * - 配られた牌のうち、いちばん大きいダブル（66・55・…）を持っている人から始め、その牌を出す
 *   ダブルを持っている人がいなければ、目の合計がいちばん大きい牌（同じなら大きいほうの目が大きい牌）を持っている人から
 * - 場は1本の列。手番では、列の左右どちらかの端の目と同じ目の牌を、その端につなげて1枚出す
 * - 出せる牌がなければパス（自動で進む）。出せる牌があるときはパスできない
 * - 手札がなくなった人がいたら、その人の勝ちで終わり
 * - 全員が続けてパスして、だれも出せなくなったら「詰まり」で終わり。手札の目の合計（残りの点）が少ない人の勝ち
 *
 * 「四方に伸ばす」（options.spinner）
 * - 最初に出たダブルが軸（スピナー）になる。軸の左右の両方に牌がつながったら、軸の上と下にも列を伸ばせる
 * - 端は最大4つ（L・R・U・D）。上下の列は arms に、軸から外へ向かう順で持つ（a：軸の側の目、b：外側の目）
 *
 * 「オールファイブ」（options.fives。四方に伸ばすことが前提）
 * - 出した直後の、端の目の合計が5の倍数なら、出した人にその点。端のダブルは両方の目を数える
 *   軸は、左右の片方が空いている間は両方の目を数え、両側についたら数えない。軸の上下は、牌が出てから数える
 * - 局の終わりに、出し切った人（詰まりなら残りの点がいちばん少ない人。同点ならだれも取らない）が、
 *   ほかの人の残りの点の合計（5の倍数に丸める）を取る
 * - 局を重ね、得点が FIVES_TARGET に達したら、その場で終わり。2局目からは、前の局を取った人が好きな牌から始める
 *
 * 順位（1局勝負）：手札を出し切った人が1位。それ以外は、残りの点が少ない順（同点は同じ順位）
 * 同点で1位が並んだら、その人たちみんなが勝ち（全員が同点なら引き分け）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 7;
export const MAX_PIP = 6;
export const FIVES_TARGET = 150;
const MAX_LOGS = 200;
const MAX_EVENTS = 30;
export const SIDES = ['L', 'R', 'U', 'D'];
export const SIDE_NAMES = { L: '左', R: '右', U: '上', D: '下' };
// 操作の種類ごとに、記録する項目（side：L＝列の左端、R＝右端、U・D＝軸の上下の端）
export const COMMAND_FIELDS = { play: ['tile', 'side'] };

export const TILES = Array.from({ length: MAX_PIP + 1 }, (_, a) => Array.from({ length: MAX_PIP + 1 - a }, (_, i) => `${a}${a + i}`)).flat();
export const isTile = (tile) => typeof tile === 'string' && TILES.includes(tile);
export const pipsOf = (tile) => [Number(tile[0]), Number(tile[1])];
export const tileOf = (a, b) => (a <= b ? `${a}${b}` : `${b}${a}`);
export const isDouble = (tile) => tile[0] === tile[1];
export const pointsOf = (tile) => Number(tile[0]) + Number(tile[1]);
export const handPoints = (hand) => hand.reduce((sum, tile) => sum + pointsOf(tile), 0);

// 手札の並び（小さい順）
export const sortTiles = (tiles) => [...tiles].sort((x, y) => TILES.indexOf(x) - TILES.indexOf(y));

// 列の両端の目 [左, 右]。まだ何もなければ null
export function endsOf(table) {
    return table.length === 0 ? null : [table[0].a, table[table.length - 1].b];
}

// 上下に伸ばせるか（軸があり、その左右の両方に牌がある）
export function armsOpen(table, spinner) {
    if (!spinner) return false;
    const i = table.findIndex(entry => entry.tile === spinner);
    return i > 0 && i < table.length - 1;
}

// 今出せる端 [{ side, pip }]。branch：{ spinner, arms }（四方に伸ばすとき。なければ左右だけ）
export function openEnds(table, branch = null) {
    const ends = endsOf(table);
    if (!ends) return [];
    const list = [{ side: 'L', pip: ends[0] }, { side: 'R', pip: ends[1] }];
    if (branch && armsOpen(table, branch.spinner)) {
        for (const side of ['U', 'D']) list.push({ side, pip: branch.arms[side].at(-1)?.b ?? Number(branch.spinner[0]) });
    }
    return list;
}

// オールファイブで数える、端の目の合計
export function endsTotal(table, branch = null) {
    if (table.length === 0) return 0;
    if (table.length === 1) return table[0].a + table[0].b;
    const count = (entry, pip) => (isDouble(entry.tile) ? pip * 2 : pip);
    const last = table[table.length - 1];
    let total = count(table[0], table[0].a) + count(last, last.b);
    if (branch && armsOpen(table, branch.spinner)) {
        for (const side of ['U', 'D']) {
            const end = branch.arms[side].at(-1);
            if (end) total += count(end, end.b);
        }
    }
    return total;
}

const roundToFive = (n) => Math.round(n / 5) * 5;

// 牌 tile を列の side 側につなげたときの、列の中の向き（a：左側の目、b：右側の目）。つながらなければ null
export function orient(table, tile, side, branch = null) {
    const [x, y] = pipsOf(tile);
    const ends = endsOf(table);
    if (!ends) return { tile, a: x, b: y };
    if (side === 'U' || side === 'D') {
        const end = openEnds(table, branch).find(e => e.side === side);
        if (!end) return null;
        if (x === end.pip) return { tile, a: x, b: y };
        return y === end.pip ? { tile, a: y, b: x } : null;
    }
    if (side === 'R') {
        if (x === ends[1]) return { tile, a: x, b: y };
        if (y === ends[1]) return { tile, a: y, b: x };
        return null;
    }
    if (y === ends[0]) return { tile, a: x, b: y };
    if (x === ends[0]) return { tile, a: y, b: x };
    return null;
}

// 手札から、今できること：[{ tile, side }]。first：まだ何もない列に最初に出す牌（決まっていなければ手札のどれでも）
export function legalMoves(hand, table, first = null, branch = null) {
    if (table.length === 0) {
        return (first ? hand.filter(tile => tile === first) : hand).map(tile => ({ tile, side: 'R' }));
    }
    const moves = [];
    for (const tile of new Set(hand)) {
        for (const side of branch ? SIDES : ['L', 'R']) {
            if (orient(table, tile, side, branch)) moves.push({ tile, side });
        }
    }
    return moves;
}

// 手札の中で、最初に出す牌（いちばん大きいダブル。なければ、目の合計がいちばん大きい牌）
export function openingTile(hand) {
    const doubles = hand.filter(isDouble);
    if (doubles.length > 0) return doubles.reduce((best, tile) => (pointsOf(tile) > pointsOf(best) ? tile : best));
    return hand.reduce((best, tile) => {
        const key = (t) => pointsOf(t) * 10 + Number(t[1]);
        return key(tile) > key(best) ? tile : best;
    });
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, level, spinner, fives }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.spinner || options.fives) this.options.spinner = true; // ないもの（古い保存）は、列は1本
        if (options.fives) this.options.fives = true; // ないもの（古い保存）は、1局勝負
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], missing: [], status: 'play', rank: null, points: null, score: 0 // status：play（遊んでいる）・out（出し切った）・stuck（詰まりで終わった）
        }));
        this.phase = 'play';         // play：遊んでいる / end：終わり
        this.table = [];             // 場の列：[{ tile, a, b }]（a：左側の目、b：右側の目）
        this.arms = { U: [], D: [] }; // 軸の上下の列（軸から外へ向かう順）
        this.spinner = null;         // 軸にした牌（最初に出たダブル）
        this.opener = null;          // 最初に出す牌
        this.turn = null;
        this.passStreak = 0;         // 続けてパスした人の数
        this.round = 1;              // 何局目か（オールファイブ）
        this.starter = null;         // この局を始めた席
        this.single = false;         // true なら、局が終わったら続けない（CPU の読み用）
        this.reason = null;          // 終わり方：out（出し切った）・blocked（詰まり）
        this.winners = [];
        this.result = null;          // 終わったら { standings: [{ seat, rank }], reason }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // seat の人が今できること（手番でなければ何もない）
    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return { moves: [] };
        return { moves: legalMoves(this.players[seat].hand, this.table, this.opener, this.branch()) };
    }

    // 四方に伸ばすときの、軸と上下の列（1本の列なら null）
    branch() {
        return this.options.spinner ? { spinner: this.spinner, arms: this.arms } : null;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.play(playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', tile, side }：手番の人が1枚、列の side（L：左端・R：右端）につなげる
    play(seat, { tile, side }) {
        const player = this.players[seat];
        if (!isTile(tile) || !player.hand.includes(tile)) return this.fail('持っていない牌です');
        if (!(this.options.spinner ? SIDES : ['L', 'R']).includes(side)) return this.fail('置く側を選んでください');
        if (this.table.length === 0) {
            if (this.opener && tile !== this.opener) return this.fail(`最初は ${tileText(this.opener)} を出します`); // 最初の1枚は、どちら側でもよい
        } else if (!this.legalFor(seat).moves.some(m => m.tile === tile && m.side === side)) {
            return this.fail('列の端の目とつながっていません');
        }
        const first = this.table.length === 0;
        const entry = orient(this.table, tile, side, this.branch());
        player.hand.splice(player.hand.indexOf(tile), 1);
        if (!first && (side === 'U' || side === 'D')) this.arms[side].push(entry);
        else if (side === 'L' && !first) this.table.unshift(entry);
        else this.table.push(entry);
        if (this.options.spinner && !this.spinner && isDouble(tile)) this.spinner = tile;
        this.passStreak = 0;
        let scored = 0;
        if (this.options.fives) {
            const total = endsTotal(this.table, this.branch());
            if (total % 5 === 0) scored = total;
            player.score += scored;
        }
        this.emit({ type: 'play', seat, tile, side, a: entry.a, b: entry.b, first, ...(scored && { scored }) });
        this.log(first ? `${player.name}：${tileText(tile)} から始める` : `${player.name}：${tileText(tile)} を${SIDE_NAMES[side]}に`);
        if (scored) this.log(`${player.name}：${scored}点`);
        if (this.options.fives && player.score >= FIVES_TARGET) this.endMatch();
        else if (player.hand.length === 0) this.endGame('out', seat);
        else this.advance(seat);
        return true;
    }

    // ---- 進行 ----

    deal() {
        const tiles = shuffle([...TILES], this.random);
        this.players.forEach(p => { p.hand = sortTiles(tiles.splice(0, HAND_SIZE)); });
        const candidates = this.players.map(p => openingTile(p.hand));
        // いちばん大きいダブル（なければ、いちばん大きい牌）を持っている人から
        const key = (t) => (isDouble(t) ? 1000 : 0) + pointsOf(t) * 10 + Number(t[1]);
        let first = 0;
        candidates.forEach((tile, seat) => { if (key(tile) > key(candidates[first])) first = seat; });
        this.opener = candidates[first];
        this.turn = first;
        this.starter = first;
        this.emit({ type: 'deal', first, opener: this.opener });
        this.log(`${this.players[first].name}から始めます`);
    }

    // オールファイブの次の局。first の席が、好きな牌から始める
    nextHand(first) {
        this.round++;
        this.table = [];
        this.arms = { U: [], D: [] };
        this.spinner = null;
        this.passStreak = 0;
        this.reason = null;
        const tiles = shuffle([...TILES], this.random);
        this.players.forEach(p => {
            p.hand = sortTiles(tiles.splice(0, HAND_SIZE));
            p.missing = [];
            p.status = 'play';
            p.points = null;
        });
        this.opener = null;
        this.turn = first;
        this.starter = first;
        this.emit({ type: 'deal', first, opener: null, round: this.round });
        this.log(`第${this.round}局：${this.players[first].name}から始めます`);
    }

    // seat の次の人へ手番を移す
    advance(seat) {
        this.settle((seat + 1) % this.players.length);
    }

    // seat の番を始める。出せる牌がなければパスして次の人へ。全員が続けてパスしたら、詰まりで終わり
    settle(seat) {
        for (let guard = 0; guard <= this.players.length; guard++) {
            this.turn = seat;
            const player = this.players[seat];
            if (legalMoves(player.hand, this.table, this.opener, this.branch()).length > 0) return;
            const ends = openEnds(this.table, this.branch()).map(e => e.pip);
            ends.forEach(pip => { if (!player.missing.includes(pip)) player.missing.push(pip); });
            player.missing.sort((x, y) => x - y);
            this.passStreak++;
            this.emit({ type: 'pass', seat });
            this.log(`${player.name}：パス（出せる牌がない）`);
            if (this.passStreak >= this.players.length) return this.endGame('blocked', null);
            seat = (seat + 1) % this.players.length;
        }
    }

    endGame(reason, outSeat) {
        this.reason = reason;
        this.players.forEach(p => {
            p.points = handPoints(p.hand);
            p.status = p.id === outSeat ? 'out' : 'stuck';
        });
        if (this.options.fives) return this.endHand(outSeat);
        // 出し切った人は、残りの点が0でも、ほかの人より上
        const key = (p) => (p.id === outSeat ? -1 : p.points);
        this.players.forEach(p => { p.rank = 1 + this.players.filter(q => key(q) < key(p)).length; });
        if (reason === 'blocked') this.log('どの牌も出せなくなりました（詰まり）');
        this.finish();
    }

    // オールファイブの局の終わり：取った人に点を足し、目標に届かなければ次の局
    endHand(outSeat) {
        const low = Math.min(...this.players.map(p => p.points));
        const lowest = this.players.filter(p => p.points === low);
        const winner = outSeat ?? (lowest.length === 1 ? lowest[0].id : null);
        const bonus = winner === null ? 0 : roundToFive(this.players.reduce((sum, p) => sum + (p.id === winner ? 0 : p.points), 0));
        if (winner !== null) this.players[winner].score += bonus;
        this.emit({ type: 'handEnd', winner, bonus, reason: this.reason, round: this.round, remaining: this.players.map(p => [...p.hand]) });
        this.log(winner === null ? '詰まり：残りの点が並んだので、点は入りません' : `${this.players[winner].name}が第${this.round}局を取りました（${bonus}点）`);
        if (this.single || this.players.some(p => p.score >= FIVES_TARGET)) return this.endMatch();
        this.nextHand(winner ?? (this.starter + 1) % this.players.length);
    }

    // オールファイブの終わり：得点の多い順
    endMatch() {
        this.reason = 'target';
        this.players.forEach(p => {
            p.points = handPoints(p.hand);
            if (p.status === 'play') p.status = p.hand.length === 0 ? 'out' : 'stuck';
            p.rank = 1 + this.players.filter(q => q.score > p.score).length;
        });
        this.finish();
    }

    // 順位を決めたあとの終局の処理
    finish() {
        this.phase = 'end';
        this.turn = null;
        this.winners = this.players.filter(p => p.rank === 1).map(p => p.id);
        this.result = { standings: this.ranking(), reason: this.reason };
        this.emit({ type: 'end', ranking: this.ranking(), reason: this.reason });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // 順位（[{ seat, rank }]、上から）。終わるまでは空
    ranking() {
        return this.players.filter(p => p.rank !== null).map(p => ({ seat: p.id, rank: p.rank })).sort((a, b) => a.rank - b.rank || a.seat - b.seat);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    // 残りの牌（remaining）は、終わってから全員に見せる
    publicState() {
        const over = this.phase === 'end';
        return {
            phase: this.phase,
            turn: this.turn,
            table: this.table.map(entry => ({ ...entry })),
            ends: endsOf(this.table),
            ...(this.options.spinner && { spinner: this.spinner, arms: { U: this.arms.U.map(e => ({ ...e })), D: this.arms.D.map(e => ({ ...e })) } }),
            passStreak: this.passStreak,
            ...(this.options.fives && { fives: { target: FIVES_TARGET }, round: this.round }),
            reason: this.reason,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                missing: [...p.missing], status: p.status, rank: p.rank, points: p.points,
                remaining: over ? [...p.hand] : [],
                ...(this.options.fives && { score: p.score })
            }))
        };
    }

    // hands は、その時点の全員の手札（ビューを作るときに、本人の分だけを残す）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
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
            options: { ...this.options },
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

// ログに書く牌の名前（3-5 など）
export const tileText = (tile) => `${tile[0]}-${tile[1]}`;
