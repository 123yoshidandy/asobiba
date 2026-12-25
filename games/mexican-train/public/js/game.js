/**
 * メキシカン・トレイン（ダブル12のドミノ）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * 牌は「小さい目-大きい目」（例：'3-12'・'0-0'）。目は 0（空白）〜12。全部で91枚
 * 席は 0→1→2→3 の順に手番が回る
 *
 * ルール
 * - 2〜4人。1局は、真ん中の「エンジン」（その局のダブル）から、列を伸ばして手札を減らす
 *   第1局のエンジンは 12-12、第2局は 11-11、…と1つずつ下がる。エンジンは91枚から先に取り除いてから配る
 * - 1人に15枚を配る。残りは山札
 * - 列は、人数分の「自分の列」と、全員が使える「メキシカン・トレイン」の合わせて（人数+1）本。どれもエンジンの目から始まる
 *   列の最初の1枚は、エンジンと同じ目を持つ牌。次からは、列の端の目と同じ目を持つ牌をつなげる
 * - 手番では、牌を1枚出す。出せる列は
 *   自分の列／メキシカン・トレイン／ほかの人の列のうち「目印」が付いているもの
 * - 出せる牌がなければ、山札から1枚引く。引いた牌が出せれば出す（出せるときはパスできない）
 *   出せなければパスで、自分の列に目印を付ける（山札がなくなっていたら、引かずにパス）
 *   目印は、自分の列に牌を出すと外れる。目印がある間は、ほかの人もその列に出せる
 * - ダブル（同じ目の牌）を出したら、同じ人がもう1枚続けて出す。出せなければ、引く・パスは上と同じ
 *   ダブルに牌がつながるまで（ダブルが「開いている」間）、全員がそのダブルにだけ出せる
 * - 手札がなくなった人がいたら、その局は終わり。または、山札がなく、だれも出せなくなったら（詰まり）終わり
 * - 局の得点は、手札に残った牌の目の合計（0-0 は50点）。出し切った人は0点。点が少ないほどよい
 * - 局を重ねた合計が、少ない順に順位。局の数は 1・4・13 から選ぶ（13局なら 12-12 から 0-0 まで）
 *
 * チキンフット（options.variant が 'chickenfoot' のときだけ）
 * - 自分の列・メキシカン・トレイン・目印はない。エンジンから4本の枝が伸び、どの枝もだれでも使える
 *   4本すべてに1枚目が置かれるまで、2枚目は置けない
 * - ぞろ目を出すと「鶏の足」になり、その3枚（足）がそろうまで、全員がそこにだけ出す。そろうと3本の枝に分かれる
 * - 引く・パス・局の終わり・点は、メキシカン・トレインと同じ（出した人の続けての番はない）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const MAX_PIP = 12;
export const HAND_SIZE = 15;
export const ROUND_CHOICES = [1, 4, 13];
export const MEXICAN = 'M';           // メキシカン・トレインの列の id（自分の列の id は席の番号）
export const CHICKEN = 'chickenfoot';
export const VARIANTS = ['mexican', CHICKEN];
export const normalizeVariant = (variant) => (variant === CHICKEN ? CHICKEN : 'mexican');
export const ARMS = 4;                // チキンフットで、エンジンから伸びる枝の数
export const TOES = 3;                // チキンフットで、ぞろ目を受ける牌の数
export const DOUBLE_BLANK_POINTS = 50;
const MAX_LOGS = 400;
const MAX_EVENTS = 30;
// 操作の種類ごとに、記録する項目（train：列の id。席の番号か 'M'）
export const COMMAND_FIELDS = { play: ['tile', 'train'] };

export const TILES = Array.from({ length: MAX_PIP + 1 }, (_, a) => Array.from({ length: MAX_PIP + 1 - a }, (_, i) => `${a}-${a + i}`)).flat();
const TILE_INDEX = new Map(TILES.map((tile, i) => [tile, i]));
export const isTile = (tile) => typeof tile === 'string' && TILE_INDEX.has(tile);
const PIPS = new Map(TILES.map(tile => [tile, Object.freeze(tile.split('-').map(Number))]));
export const pipsOf = (tile) => PIPS.get(tile) ?? tile.split('-').map(Number);
export const tileOf = (a, b) => (a <= b ? `${a}-${b}` : `${b}-${a}`);
export const isDouble = (tile) => { const [a, b] = pipsOf(tile); return a === b; };
export const pointsOf = (tile) => (tile === '0-0' ? DOUBLE_BLANK_POINTS : pipsOf(tile)[0] + pipsOf(tile)[1]);
export const handPoints = (hand) => hand.reduce((sum, tile) => sum + pointsOf(tile), 0);
export const engineTile = (engine) => `${engine}-${engine}`;
export const engineOfRound = (round) => MAX_PIP - round;

// 手札の並び（小さい順）
export const sortTiles = (tiles) => [...tiles].sort((x, y) => TILE_INDEX.get(x) - TILE_INDEX.get(y));

// 牌 tile を、端の目 end につなげたときの向き（a：つなぎ目の目、b：外側の目）。つながらなければ null
export function attach(end, tile) {
    const [x, y] = pipsOf(tile);
    if (x === end) return { tile, a: x, b: y };
    if (y === end) return { tile, a: y, b: x };
    return null;
}

// 列に並んだ牌の id から、つなぎ目の向きを復元する（画面は、牌の id の並びだけを受け取る）
export function chainOf(tiles, engine) {
    let end = engine;
    return tiles.map(tile => {
        const entry = attach(end, tile);
        end = entry.b;
        return entry;
    });
}

// seat の人が牌を出せる列。ダブルが開いていれば、その列だけ。allOpen：全部の列に目印があるものとして数える（詰まりの判定用）
export function accessibleTrains(trains, seat, openDouble = null, allOpen = false) {
    if (openDouble !== null) return trains.filter(train => train.id === openDouble);
    if (trains[0]?.arm) {
        const empty = trains.find(train => train.tiles.length === 0); // 1枚目のない枝を先に埋める（どれも同じなので、1本だけ）
        return empty ? [empty] : trains;
    }
    return trains.filter(train => allOpen || train.id === seat || train.id === MEXICAN || train.marker);
}

// 手札から、今できること：[{ tile, train }]
export function legalMoves(hand, trains, { seat, openDouble = null, allOpen = false }) {
    const open = accessibleTrains(trains, seat, openDouble, allOpen);
    const moves = [];
    for (const tile of new Set(hand)) {
        for (const train of open) {
            if (attach(train.end, tile)) moves.push({ tile, train: train.id });
        }
    }
    return moves;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds, level }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const rounds = ROUND_CHOICES.includes(Number(options.rounds)) ? Number(options.rounds) : 1;
        this.options = { seed, rounds };
        if (normalizeVariant(options.variant) === CHICKEN) this.options.variant = CHICKEN;
        this.chicken = this.options.variant === CHICKEN;
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], missing: [], status: 'play', rank: null, total: 0, roundPoints: null // status：play（遊んでいる）・out（出し切った）・stuck（残った）
        }));
        this.phase = 'play';        // play：遊んでいる / end：全部の局が終わった
        this.round = 0;             // 今の局（0 から）
        this.rounds = rounds;
        this.firstSeat = Math.floor(this.random() * players.length); // 第1局を始める席。局ごとに1つずつ進む
        this.engine = engineOfRound(0);
        this.trains = [];           // 列：自分の列（席の番号の順）と、最後にメキシカン・トレイン
        this.boneyard = [];         // 山札
        this.openDouble = null;     // 開いているダブルがある列の id
        this.turn = null;
        this.reason = null;         // 直前の局の終わり方：out（出し切った）・blocked（詰まり）
        this.showHands = false;     // 局が終わったら、残りの牌を全員に見せる
        this.history = [];          // 終わった局：{ round, engine, reason, out, points, winners }
        this.winners = [];
        this.result = null;         // 終わったら { standings: [{ seat, rank }], reason }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.startRound();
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
        return { moves: legalMoves(this.players[seat].hand, this.trains, { seat, openDouble: this.openDouble }) };
    }

    trainOf(id) {
        if (this.chicken) return this.trains.find(train => train.id === id) ?? null;
        if (id === MEXICAN) return this.trains.at(-1);
        return Number.isInteger(id) && id >= 0 && id < this.players.length ? this.trains[id] : null;
    }

    trainName(id) {
        if (this.chicken) return `枝${id.slice(1)}`;
        return id === MEXICAN ? 'メキシカン・トレイン' : `${this.players[id].name}の列`;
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

    // { type: 'play', tile, train }：手番の人が1枚、列 train につなげる
    play(seat, { tile, train: trainId }) {
        const player = this.players[seat];
        if (!isTile(tile) || !player.hand.includes(tile)) return this.fail('持っていない牌です');
        const train = this.trainOf(trainId);
        if (!train) return this.fail('出す列を選んでください');
        if (!this.legalFor(seat).moves.some(m => m.tile === tile && m.train === train.id)) {
            if (this.openDouble !== null && train.id !== this.openDouble) return this.fail('開いているダブルに、先に出します');
            if (!accessibleTrains(this.trains, seat).includes(train)) return this.fail('その列には出せません（目印のある列だけです）');
            return this.fail('列の端の目とつながっていません');
        }
        const entry = attach(train.end, tile);
        player.hand.splice(player.hand.indexOf(tile), 1);
        if (this.chicken) return this.playChicken(seat, tile, train, entry);
        train.tiles.push(entry);
        train.end = entry.b;
        const cleared = train.id === seat && train.marker;
        if (train.id === seat) train.marker = false; // 自分の列に出したら、目印は外れる
        const double = isDouble(tile);
        this.openDouble = double ? train.id : null;  // ダブルを出すと開く。ダブルでない牌は、開いているダブルを閉じる
        this.emit({ type: 'play', seat, tile, train: train.id, a: entry.a, b: entry.b, double, cleared });
        this.log(`${player.name}：${tileText(tile)} を${this.trainName(train.id)}に${double ? '（ダブル）' : ''}`);
        if (player.hand.length === 0) this.endRound('out', seat);
        else if (double) this.settle(seat);          // ダブルを出した人は、続けてもう1枚
        else this.settle((seat + 1) % this.players.length);
        return true;
    }

    // チキンフットの1手。足に出した牌は新しい枝になり、3枚そろうと元の枝はなくなる
    playChicken(seat, tile, train, entry) {
        const player = this.players[seat];
        const double = isDouble(tile);
        const toe = this.openDouble === train.id;
        const at = toe ? this.addBranch(train, entry) : train;
        if (!toe) {
            train.tiles.push(entry);
            train.end = entry.b;
        }
        if (double) {
            this.openDouble = train.id;
            this.toes = 0;
        }
        this.emit({ type: 'play', seat, tile, train: at.id, a: entry.a, b: entry.b, double, cleared: false });
        this.log(`${player.name}：${tileText(tile)} を${toe ? '鶏の足' : this.trainName(train.id)}に${double ? '（ぞろ目。足を3枚）' : ''}`);
        if (toe && this.toes === TOES) {
            this.trains.splice(this.trains.indexOf(train), 1);
            this.buried.push(...train.tiles.map(e => e.tile));
            this.openDouble = null;
            this.log(`足が${TOES}本そろい、枝が分かれた`);
        }
        if (player.hand.length === 0) this.endRound('out', seat);
        else this.settle((seat + 1) % this.players.length);
        return true;
    }

    // ぞろ目の枝 from の先に、足を1本足す（元の枝の後ろに、足した順に並べる）
    addBranch(from, entry) {
        const branch = { id: `a${++this.branchSeq}`, owner: null, arm: true, from: from.end, tiles: [entry], end: entry.b, marker: false };
        this.toes += 1;
        this.trains.splice(this.trains.indexOf(from) + this.toes, 0, branch);
        return branch;
    }

    // ---- 進行 ----

    startRound() {
        const n = this.players.length;
        this.engine = engineOfRound(this.round);
        const tiles = shuffle(TILES.filter(tile => tile !== engineTile(this.engine)), this.random);
        this.players.forEach(p => {
            p.hand = sortTiles(tiles.splice(0, HAND_SIZE));
            p.missing = [];
            p.status = 'play';
            p.roundPoints = null;
        });
        this.boneyard = tiles;
        this.trains = [...this.players.map(p => ({ id: p.id, owner: p.id, tiles: [], end: this.engine, marker: false })),
            { id: MEXICAN, owner: null, tiles: [], end: this.engine, marker: false }];
        if (this.chicken) {
            this.trains = Array.from({ length: ARMS }, (_, i) => ({ id: `a${i + 1}`, owner: null, arm: true, from: this.engine, tiles: [], end: this.engine, marker: false }));
            this.branchSeq = ARMS;
            this.toes = 0;
            this.buried = []; // なくなった枝の牌（もう使えないことは、全員が知っている）
        }
        this.openDouble = null;
        this.showHands = false;
        const first = (this.firstSeat + this.round) % n;
        this.turn = first;
        this.emit({ type: 'deal', round: this.round, engine: this.engine, first });
        this.log(this.rounds > 1 ? `第${this.round + 1}局（エンジン ${this.engine}-${this.engine}）：${this.players[first].name}から` : `${this.players[first].name}から始めます`);
        this.settle(first);
    }

    // seat の番を始める。出せる牌がなければ、1枚引く。それでも出せなければパスして、次の人へ
    settle(seat) {
        const n = this.players.length;
        for (let guard = 0; guard < 2000; guard++) {
            this.turn = seat;
            const player = this.players[seat];
            if (this.legalFor(seat).moves.length > 0) return;
            let drew = false;
            if (this.boneyard.length > 0) {
                player.hand = sortTiles([...player.hand, this.boneyard.pop()]);
                drew = true;
                this.emit({ type: 'draw', seat });
                this.log(`${player.name}：出せる牌がなく、山札から1枚引いた`);
                if (this.legalFor(seat).moves.length > 0) return;
            }
            // パス：出せなかった端の目を覚えておく（引いたときは、手札が変わったので入れ替える）
            const ends = [...new Set(accessibleTrains(this.trains, seat, this.openDouble).map(train => train.end))].sort((x, y) => x - y);
            player.missing = drew ? ends : [...new Set([...player.missing, ...ends])].sort((x, y) => x - y);
            if (!this.chicken) this.trains[seat].marker = true;
            this.emit({ type: 'pass', seat, drew });
            this.log(this.chicken ? `${player.name}：パス` : `${player.name}：パス（自分の列に目印）`);
            if (this.isBlocked()) return this.endRound('blocked', null);
            seat = (seat + 1) % n;
        }
        throw new Error('手番が進みません');
    }

    // 山札がなく、全部の列に目印があっても、だれも出せない
    isBlocked() {
        return this.boneyard.length === 0 && this.players.every(p =>
            legalMoves(p.hand, this.trains, { seat: p.id, openDouble: this.openDouble, allOpen: true }).length === 0);
    }

    // 局の終わり。出し切った人（outSeat）は0点、ほかは手札の目の合計
    endRound(reason, outSeat) {
        this.showHands = true;
        const points = this.players.map(p => (p.id === outSeat ? 0 : handPoints(p.hand)));
        this.players.forEach(p => {
            p.roundPoints = points[p.id];
            p.total += points[p.id];
            p.status = p.id === outSeat ? 'out' : 'stuck';
        });
        const low = Math.min(...points);
        const winners = this.players.filter(p => points[p.id] === low).map(p => p.id);
        this.reason = reason;
        this.history.push({ round: this.round, engine: this.engine, reason, out: outSeat, points, winners });
        const final = this.round + 1 >= this.rounds;
        this.log(reason === 'out'
            ? `${this.players[outSeat].name}が出し切りました`
            : 'だれも出せなくなりました（詰まり）');
        this.emit({ type: 'roundEnd', round: this.round, engine: this.engine, reason, out: outSeat, points, winners, final });
        if (final) this.finish();
        else {
            this.round += 1;
            this.startRound();
        }
    }

    finish() {
        this.phase = 'end';
        this.turn = null;
        this.openDouble = null;
        this.players.forEach(p => { p.rank = 1 + this.players.filter(q => q.total < p.total).length; });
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
    // 列の牌は id の並びだけ（向きは chainOf で復元する）。残りの牌（remaining）は、局が終わってから全員に見せる
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            round: this.round,
            rounds: this.rounds,
            engine: this.engine,
            boneyard: this.boneyard.length,
            openDouble: this.openDouble,
            reason: this.reason,
            trains: this.trains.map(train => ({ id: train.id, owner: train.owner, tiles: train.tiles.map(entry => entry.tile), end: train.end, marker: train.marker, ...(train.arm ? { arm: true, from: train.from } : {}) })),
            ...(this.chicken ? { variant: CHICKEN, toes: this.openDouble === null ? 0 : TOES - this.toes, buried: [...this.buried] } : {}), // toes：足りない足の数
            history: this.history.map(h => ({ ...h, points: [...h.points], winners: [...h.winners] })),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                missing: [...p.missing], status: p.status, rank: p.rank, total: p.total, roundPoints: p.roundPoints,
                remaining: this.showHands ? [...p.hand] : []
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

// ログに書く牌の名前（3-12 など）
export const tileText = (tile) => tile;
