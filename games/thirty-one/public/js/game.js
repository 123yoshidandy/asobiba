/**
 * サーティワン（スカット系の「31」。2〜4人）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「数字＋マーク」の2文字（例：'AS'・'TD'・'7H'）。数字は 7 8 9 T(10) J Q K A。マークは S♠・H♥・D♦・C♣。32枚（7〜A）を使う。
 *
 * ルール
 * - 各自に3枚を配り、場にも3枚を表にして置く。残りの札は使わない。各自のライフは3つ
 * - 点：同じマークの札の合計の、いちばん大きいもの（A=11・10 と J Q K=10・7〜9 はその数）。3枚とも同じマークなら最大 31
 *   同じ数字が3枚（スリーカード）は 30.5 点
 * - 自分の番にすることは、次のどれか1つ
 *   ・交換：手札の1枚と、場の1枚を入れ替える
 *   ・全交換：手札の3枚と、場の3枚を入れ替える
 *   ・ノック：自分の手札に満足したと宣言する（まだだれもノックしていないときだけ）。ノックしたら、ほかの人が1回ずつ番をして、ラウンドが終わる
 * - 31点になった人がいたら、その場でラウンドが終わる。31点でない人は、全員ライフを1つ失う
 * - ノックで終わったときは、手札の点がいちばん低い人がライフを1つ失う（同じ点の人は、みんな失う。全員が同じ点なら、だれも失わない）
 * - ライフが0になった人は脱落する。最後まで残った1人の勝ち
 * - 手札は、交換のたびに表に出ていく。交換でやりとりした札は全員が見られる（相手の手札のうち、わかっている札を見せる）
 *
 * 細かい所で決めたこと
 * - 「見送り」（交換せずに番を終える）は作らない。いい手札のときは、ノックで止める
 * - 配ったときに31点の人がいたら、すぐそのラウンドが終わる（31点でない人がライフを失う）
 * - ノックした人が最下位でも、特別な罰はない（ふつうに1つ失う）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 3;
export const LIVES = 3;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = '789TJQKA';
export const DECK = SUITS.flatMap(s => [...RANK_CHARS].map(r => r + s));
export const WIN_SCORE = 31;
export const TRIPLE_SCORE = 30.5;
const MAX_LOGS = 400;

// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { swap: ['hand', 'table'], swapAll: [], knock: [] };

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const suitOf = (card) => card[1];
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => `${SUIT_MARKS[card[1]]}${rankLabel(card)}`;
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 札の点（A=11、10・J・Q・K=10、7〜9 はその数）
export const cardValue = (card) => {
    const rank = card[0];
    if (rank === 'A') return 11;
    if ('TJQK'.includes(rank)) return 10;
    return Number(rank);
};

// 手札の点：同じマークの合計の最大。同じ数字が3枚なら 30.5
export function handScore(hand) {
    if (hand.length === HAND_SIZE && hand.every(c => c[0] === hand[0][0])) return TRIPLE_SCORE;
    const sums = {};
    for (const card of hand) sums[suitOf(card)] = (sums[suitOf(card)] ?? 0) + cardValue(card);
    return Math.max(0, ...Object.values(sums));
}

// 点を、画面に出す形にする（30.5 だけ小数）
export const scoreText = (score) => String(score);

// 手札の並び：マーク順、同じマークは大きい順
export function sortHand(cards) {
    return [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || cardValue(b) - cardValue(a) || a.localeCompare(b));
}

export default class Game {
    // players: [{ name, isCPU }]（2〜4人）、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], lives: LIVES, turns: 0,
            outRound: null // 脱落したラウンド（順位に使う。残っている人は null）
        }));
        this.round = 0;
        this.phase = 'play';         // play：ラウンドの途中 / end：ゲームの終わり
        this.turn = 0;
        this.dealer = this.players.length - 1;
        this.table = [];             // 場の3枚
        this.knocker = null;         // ノックした席
        this.remaining = 0;          // ノックのあと、これから番を打つ人の数
        this.known = [];             // 各自の手札のうち、ほかの人が知っている札（場から取った札）
        this.lastAction = null;      // 直前の操作（全員に見える）
        this.lastRound = null;       // 直前のラウンドの結果（全員の手札を見せる）
        this.winners = [];
        this.commands = [];
        // 席ごとの、ノックできた番の数と、ノックした数（全員に見えること。CPU の読みに使う。記録から再現されるので保存はしない）
        this.habits = players.map(() => ({ chances: 0, knocks: 0 }));
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 生き残っている席（ライフが残っている人）
    alive() {
        return this.players.filter(p => p.lives > 0).map(p => p.id);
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
        const handler = { swap: this.swap, swapAll: this.swapAll, knock: this.knock }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        return true;
    }

    // 受け付けた操作を、記録に足す（Game の内側から、状態を変える前に呼ぶ）
    record(seat, command) {
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = command[key];
        });
        this.commands.push({ playerId: seat, command: recorded });
    }

    // { type: 'swap', hand: 手札の札, table: 場の札 }
    swap(seat, command) {
        const { hand, table } = command;
        const player = this.players[seat];
        if (!player.hand.includes(hand)) return this.fail('持っていない札です');
        if (!this.table.includes(table)) return this.fail('場にない札です');
        this.record(seat, command);
        player.hand = sortHand(player.hand.map(c => (c === hand ? table : c)));
        this.table = this.table.map(c => (c === table ? hand : c));
        this.known[seat] = this.known[seat].filter(c => c !== hand);
        this.known[seat].push(table);
        this.lastAction = { seq: this.commands.length, seat, type: 'swap', out: [hand], in: [table] };
        this.log(`${player.name}：${cardText(hand)}を出して、${cardText(table)}を取りました`);
        this.afterMove(seat);
        return true;
    }

    // { type: 'swapAll' }
    swapAll(seat, command) {
        const player = this.players[seat];
        this.record(seat, command);
        const out = [...player.hand];
        const incoming = [...this.table];
        player.hand = sortHand(incoming);
        this.table = sortHand(out);
        this.known[seat] = [...incoming];
        this.lastAction = { seq: this.commands.length, seat, type: 'swapAll', out, in: incoming };
        this.log(`${player.name}：手札を3枚とも交換しました`);
        this.afterMove(seat);
        return true;
    }

    // { type: 'knock' }
    knock(seat, command) {
        if (this.knocker !== null) return this.fail('もうノックされています');
        const player = this.players[seat];
        this.record(seat, command);
        this.habits[seat].chances++;
        this.habits[seat].knocks++;
        this.knocker = seat;
        this.remaining = this.alive().length - 1;
        player.turns++;
        this.lastAction = { seq: this.commands.length, seat, type: 'knock', out: [], in: [] };
        this.log(`${player.name}：ノック！ ほかの人が1回ずつ番を打って、終わります`);
        this.turn = this.nextAlive(seat);
        return true;
    }

    // 交換のあと：31点ならすぐ終わり、ノックのあとなら残りの番を数え、そうでなければ次の人へ
    afterMove(seat) {
        const player = this.players[seat];
        player.turns++;
        if (this.knocker === null) this.habits[seat].chances++;
        if (handScore(player.hand) >= WIN_SCORE) {
            this.finishRound('thirtyone');
            return;
        }
        if (this.knocker !== null) {
            this.remaining--;
            if (this.remaining <= 0) {
                this.finishRound('knock');
                return;
            }
        }
        this.turn = this.nextAlive(seat);
    }

    nextAlive(seat) {
        const n = this.players.length;
        for (let i = 1; i <= n; i++) {
            const id = (seat + i) % n;
            if (this.players[id].lives > 0) return id;
        }
        return seat;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const alive = this.alive();
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => { p.hand = []; p.turns = 0; });
        for (let i = 0; i < HAND_SIZE; i++) alive.forEach(id => this.players[id].hand.push(deck.pop()));
        alive.forEach(id => { this.players[id].hand = sortHand(this.players[id].hand); });
        this.table = sortHand([deck.pop(), deck.pop(), deck.pop()]);
        this.knocker = null;
        this.remaining = 0;
        this.known = this.players.map(() => []);
        this.lastAction = null;
        this.dealer = this.round === 1 ? alive.at(-1) : this.nextAlive(this.dealer); // 1ラウンド目は、最後の席が配る（席0から始まる）
        this.turn = this.nextAlive(this.dealer);
        this.log(`第${this.round}ラウンド`);
        // 配ったとき、31点の人がいたら、すぐ終わる
        if (alive.some(id => handScore(this.players[id].hand) >= WIN_SCORE)) this.finishRound('thirtyone');
    }

    // ラウンドを終える：ライフを減らし、残りが1人ならゲームの終わり、そうでなければ次を配る
    finishRound(kind) {
        const alive = this.alive();
        const scores = {};
        alive.forEach(id => { scores[id] = handScore(this.players[id].hand); });
        const best = Math.max(...alive.map(id => scores[id]));
        const lowest = Math.min(...alive.map(id => scores[id]));
        let losers;
        if (kind === 'thirtyone') losers = alive.filter(id => scores[id] < WIN_SCORE);
        else losers = lowest === best ? [] : alive.filter(id => scores[id] === lowest);
        const out = [];
        losers.forEach(id => {
            this.players[id].lives--;
            if (this.players[id].lives <= 0) {
                this.players[id].outRound = this.round;
                out.push(id);
            }
        });
        const finisher = kind === 'thirtyone' ? alive.filter(id => scores[id] >= WIN_SCORE) : [];
        this.lastRound = {
            round: this.round, kind, knocker: this.knocker, finishers: finisher,
            hands: this.players.map(p => (alive.includes(p.id) ? sortHand(p.hand) : [])),
            scores: this.players.map(p => scores[p.id] ?? null),
            losers: [...losers], out,
            lives: this.players.map(p => p.lives),
            alive
        };
        if (kind === 'thirtyone') this.log(`第${this.round}ラウンド：${finisher.map(id => this.players[id].name).join('と')}が31点！ ほかの人がライフを失いました`);
        else this.log(losers.length === 0 ? `第${this.round}ラウンド：全員が同じ点で、だれも失いません` : `第${this.round}ラウンド：${losers.map(id => this.players[id].name).join('と')}が最も低く、ライフを失いました`);
        out.forEach(id => this.log(`${this.players[id].name}は脱落しました`));
        if (this.alive().length <= 1) this.endGame();
        else this.deal();
    }

    endGame() {
        this.phase = 'end';
        this.winners = this.alive();
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            turn: this.phase === 'end' ? null : this.turn,
            dealer: this.dealer,
            knocker: this.knocker,
            remaining: this.remaining,
            table: [...this.table],
            lastAction: structuredClone(this.lastAction),
            lastRound: structuredClone(this.lastRound),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.lives > 0 ? p.hand.length : 0, lives: p.lives, turns: p.turns, outRound: p.outRound,
                known: [...(this.known[p.id] ?? [])]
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
