/**
 * ブタ（Beggar My Neighbour）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方と先手はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10。席は 0〜2（2人か3人）
 *
 * ルール
 * - 52枚（ジョーカーなし）を、順番に配る（2人なら26枚ずつ、3人なら18・17・17枚）。手札は裏向きの山で、上から使う
 * - 順番に、山の一番上の1枚を、場に表向きで出す。選ぶ札はない（運だけのゲーム）
 * - 絵札が出たら、次の人は、その枚数（J=1・Q=2・K=3・A=4）だけ札を出して「返す」
 *   返す途中で絵札を出したら、こんどは次の人が、その絵札の枚数を返す
 *   絵札を出さずに返し終えたら、最後の絵札を出した人が、場の札をすべて取る（山の下に、出た順に積む）。取った人から、また始める
 * - 出す札がない人は、ほかの人から札を取れなかったので負け（脱落）。返す途中で札がなくなったときは、最後の絵札の人が場を取る
 * - 札を持っている人が1人になったら、その人の勝ち（場の札も、その人が取る）
 *
 * 細かい所は、次のように決めた
 * - 脱落は、「その人の番が来たのに、手札がない」ときに決める（最後の1枚を出した人は、返す途中で相手が絵札を出さなければ、場を取って続けられる）
 * - 取った札は、まぜずに出た順で積む（そのため、同じ並びがぐるぐる回って終わらなくなることがある）
 *   → 場が空になった（取ったあとの）局面が3回そろったら、引き分け（loop）。出した札が MAX_PLAYS 枚に達したら、次に場が空になったときに終わり、札の多い人の勝ち（同じなら引き分け）
 * - 引き分け（draw）のときの winners は、引き分けの相手（loop は、脱落していない人全員。limit は、同じ枚数で一番多い人）
 * - 先手は、シードから決める
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 3;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
// 絵札を出されたときに、返す枚数
export const FACE_VALUES = { J: 1, Q: 2, K: 3, A: 4 };
export const MAX_PLAYS = 1000;     // 出す札の枚数の上限（このあと、場が空になったときに終わる）
export const REPEAT_LIMIT = 3;     // 場が空の同じ局面が、この回数そろったら引き分け
export const SHOWN_PILE = 6;       // ビューに入れる、場の上から見える札の数
const MAX_LOGS = 400;
// 操作の種類ごとに、記録する項目（めくるだけ。出す札は決まっている）
export const COMMAND_FIELDS = { play: [] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const faceValue = (card) => FACE_VALUES[card[0]] ?? 0;
export const isFace = (card) => faceValue(card) > 0;
// ログに出す数字（10 は T と書かない）
export const rankText = (card) => (rankOf(card) === 'T' ? '10' : rankOf(card));

export default class Game {
    // players: [{ name, isCPU }]（2〜3人）、options: { seed }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], out: false
        }));
        this.phase = 'play';            // play：めくる / end：終わり
        this.turn = 0;                  // 次に出す席
        this.pile = [];                 // 場の札（下から順）
        this.challenge = null;          // 絵札を返している途中：{ by（最後の絵札を出した席）, owes（あと何枚）, value（絵札の枚数）}。返す人は turn
        this.plays = 0;                 // 出した札の数
        this.seq = 0;                   // 画面に知らせる出来事の通し番号（出した・取った・脱落）
        this.lastPlay = null;           // 最後に出した札 { seq, seat, card, n }
        this.lastTake = null;           // 最後に場を取った { seq, seat, count, cards（取る前の場の上から SHOWN_PILE 枚）, n }
        this.lastOut = null;            // 最後に脱落した { seq, seat }
        this.seen = new Map();          // 場が空になった局面ごとの回数
        this.winners = [];
        this.draw = false;
        this.reason = null;             // 終わった理由：out（1人だけ残った）・limit（枚数の上限）・loop（同じ局面の繰り返し）
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、めくる人（終わっていれば空）
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        this.play(playerId);
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // ---- 進行 ----

    deal() {
        const deck = shuffle([...DECK], this.random);
        deck.forEach((card, i) => this.players[i % this.players.length].hand.push(card));
        this.turn = Math.floor(this.random() * this.players.length);
        this.log(`${this.players.length}人で始めます。${this.players[this.turn].name}から`);
    }

    // 次の席（脱落していない人）
    nextSeat(seat) {
        const n = this.players.length;
        for (let i = 1; i <= n; i++) {
            const next = (seat + i) % n;
            if (!this.players[next].out) return next;
        }
        return seat;
    }

    // seat が、山の一番上を場に出す
    play(seat) {
        const player = this.players[seat];
        const card = player.hand.shift();
        this.pile.push(card);
        this.plays++;
        this.lastPlay = { seq: ++this.seq, seat, card, n: this.plays };
        const value = faceValue(card);
        if (value > 0) {
            // 絵札：次の人が、その枚数を返す（返す途中の絵札なら、返す役が移る）
            this.challenge = { by: seat, owes: value, value };
            this.turn = this.nextSeat(seat);
            this.log(`${player.name}が ${rankText(card)}。${this.players[this.turn].name}は${value}枚返す`);
        } else if (this.challenge) {
            this.challenge.owes--;
            if (this.challenge.owes === 0) this.take(this.challenge.by);
        } else {
            this.turn = this.nextSeat(seat);
        }
        this.settle();
    }

    // seat が場の札を取り、山の下に出た順で積む。取った人から始める
    take(seat) {
        const cards = this.pile;
        this.pile = [];
        this.players[seat].hand.push(...cards);
        this.challenge = null;
        this.turn = seat;
        this.lastTake = { seq: ++this.seq, seat, count: cards.length, cards: cards.slice(-SHOWN_PILE), n: this.plays };
        this.log(`${this.players[seat].name}が${cards.length}枚を取った`);
        this.countPosition();
    }

    // 場が空になった局面を数える（同じ局面が何度も続くと、決着がつかない）
    countPosition() {
        const key = `${this.turn}|${this.players.map(p => (p.out ? 'x' : p.hand.join(''))).join('/')}`;
        this.seen.set(key, (this.seen.get(key) ?? 0) + 1);
    }

    // 手札のない人の脱落・終わりの判定を、進めるたびに行う
    settle() {
        for (;;) {
            const alive = this.players.filter(p => !p.out);
            if (alive.length === 1) return this.finish('out', [alive[0].id]);
            const player = this.players[this.turn];
            if (player.hand.length > 0) break;
            // 出す札がない：返す途中なら、最後の絵札の人が場を取る
            player.out = true;
            this.lastOut = { seq: ++this.seq, seat: player.id };
            this.log(`${player.name}は札がなくなりました`);
            if (this.challenge) this.take(this.challenge.by);
            else this.turn = this.nextSeat(this.turn);
        }
        if (this.pile.length > 0) return;
        if ([...this.seen.values()].some(count => count >= REPEAT_LIMIT)) return this.finish('loop');
        if (this.plays >= MAX_PLAYS) this.finish('limit');
    }

    finish(reason, winners = null) {
        // 最後の1人が残ったときは、場の札もその人のもの
        if (reason === 'out' && this.pile.length > 0) this.take(winners[0]);
        this.phase = 'end';
        this.challenge = null;
        this.reason = reason;
        if (reason === 'loop') {
            this.winners = this.players.filter(p => !p.out).map(p => p.id);
        } else if (reason === 'limit') {
            const best = Math.max(...this.players.map(p => p.hand.length));
            this.winners = this.players.filter(p => p.hand.length === best).map(p => p.id);
        } else {
            this.winners = winners;
        }
        this.draw = this.winners.length > 1;
        const names = this.winners.map(seat => this.players[seat].name).join('・');
        const text = this.draw ? '引き分け' : `${names}の勝ち`;
        if (reason === 'out') this.log(`札を持つ人が1人になりました。${text}`);
        else if (reason === 'loop') this.log(`同じ局面が続いて、決着がつきません。${text}`);
        else this.log(`${MAX_PLAYS}枚に達しました。札の多い人の勝ち。${text}`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（手札の中身と並びは入れない）
    publicState() {
        const c = this.challenge;
        return {
            phase: this.phase,
            plays: this.plays,
            maxPlays: MAX_PLAYS,
            turn: this.turn,
            challenge: c ? { by: c.by, owes: c.owes, value: c.value } : null,
            pileCount: this.pile.length,
            pile: this.pile.slice(-SHOWN_PILE),
            seq: this.seq,
            lastPlay: this.lastPlay ? { ...this.lastPlay } : null,
            lastTake: this.lastTake ? { ...this.lastTake, cards: [...this.lastTake.cards] } : null,
            lastOut: this.lastOut ? { ...this.lastOut } : null,
            reason: this.reason,
            winners: [...this.winners],
            draw: this.draw,
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, out: p.out }))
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

    // 自動でめくる：今の番の席の札を出す（ローカルの相手の席と、オンラインで抜けた人の席が使う）
    autoStep() {
        if (this.isOver()) return false;
        return this.applyCommand(this.turn, { type: 'play' });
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
