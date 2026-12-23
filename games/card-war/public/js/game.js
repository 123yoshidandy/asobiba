/**
 * 戦争（トランプのウォー）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方と、取った札を積む順はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10。強さは 2 が最弱、A が最強（スートは関係ない）
 * 席は 0 と 1 の2人
 *
 * ルール
 * - 52枚（ジョーカーなし）を26枚ずつ配る。手札は裏向きの山で、上から使う
 * - 毎回、2人が同時に1枚ずつ出す。強いほうが、場の札を全部取る。取った札は、山の下に積む
 * - 同じ強さなら「戦争」：2人とも、伏せた札を3枚と、表にする札を1枚出して決める（同じなら、また戦争）
 *   札が足りない人は、最後の1枚を表にする札にして、残りを伏せる。出す札がない人は負け
 * - 基本モード：出す札は、山の一番上と決まっている（運だけのゲーム）
 * - 戦略モード：山の上から3枚を見て、その中から出す1枚を選べる（残りの2枚は、上に残る）
 * - 手札がなくなった人の負け。出した回数が200回に達したら、札の多いほうの勝ち（同じ枚数なら引き分け）
 *
 * 細かい所は、次のように決めた
 * - 2人の選択は、両方がそろってから同時に開く（先に出した人は、出し直せない。相手には、出したことだけが見える）
 * - 取った札の順は、シードから決めてまぜる（同じ並びで取り合うと、終わらなくなることがあるため）
 * - 200回に達しても、戦争の途中なら、決着がつくまで続ける（場の札は、取った人の手札になる）
 * - 回数は、札を開いた回数（戦争の2回目以降も数える）
 * - 勝ち（winners）は、勝った席。引き分けは2人とも
 *
 * 相手が出した札の傾向（habits）は、2人から見える情報だけで数える（だれがどの札を持っているかは、開いた札から追える）
 * - habits[席]：その人が出した札が、そのときの手札全体の中でどれくらい強かったか（0 が一番弱い、1 が一番強い）の合計と回数
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 2;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const MODES = { basic: '基本', strategy: '戦略' };
export const MAX_ROUNDS = 200;   // 札を開く回数の上限
export const PEEK = 3;           // 戦略モードで見られる枚数
export const WAR_DOWN = 3;       // 戦争で伏せる枚数
const MAX_LOGS = 400;
const MAX_EVENTS = 60;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['index'] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
// 強さ（2 が 0、A が 12）
export const strengthOf = (card) => RANKS.indexOf(card[0]);
export const normalizeMode = (mode) => (mode === 'strategy' ? 'strategy' : 'basic');

// ログに出す数字（10 は T と書かない）
export const rankText = (card) => (rankOf(card) === 'T' ? '10' : rankOf(card));

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, mode }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, mode: normalizeMode(options.mode) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.mode = this.options.mode;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: []
        }));
        this.phase = 'play';            // play：出す札を選ぶ / end：終わり
        this.chosen = [null, null];     // 出すと決めた札の場所（手札の上から数えた番号）。2人そろったら開く
        this.rounds = 0;                // 札を開いた回数
        this.pot = { up: [], down: [[], []] };   // 戦争で場に出ている札（表の札の組と、伏せた札）
        this.last = null;               // 最後に開いた札 { cards, outcome, gained, round }。outcome は勝った席、戦争は -1
        this.habits = this.players.map(() => ({ sum: 0, count: 0 }));
        this.winners = [];
        this.reason = null;             // 終わった理由：out（手札がなくなった）・limit（回数の上限）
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

    // 1回に選べる札の数（戦略モードは上から3枚まで、基本モードは一番上の1枚だけ）
    choices(seat) {
        const count = this.players[seat].hand.length;
        return this.mode === 'strategy' ? Math.min(PEEK, count) : Math.min(1, count);
    }

    // 今、札を出す必要がある人（まだ決めていない人）
    actors() {
        return this.phase === 'play' ? [0, 1].filter(seat => this.chosen[seat] === null) : [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.play(playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        if (this.chosen[0] !== null && this.chosen[1] !== null) this.resolve();
        return true;
    }

    // { type: 'play', index }：手札の上から index 番目（0 が一番上）を出す
    play(seat, { index }) {
        if (this.chosen[seat] !== null) return this.fail('もう出しています');
        if (!Number.isInteger(index) || index < 0 || index >= this.choices(seat)) return this.fail('その札は出せません');
        this.chosen[seat] = index;
        return true;
    }

    // ---- 進行 ----

    deal() {
        const deck = shuffle([...DECK], this.random);
        deck.forEach((card, i) => this.players[i % PLAYERS].hand.push(card));
        this.log(`${MODES[this.mode]}モードで始めます`);
        this.emit({ type: 'deal' });
    }

    // 2人が出した札を開いて、勝ち負けを決める
    resolve() {
        const [a, b] = this.chosen;
        const hands = this.players.map(p => p.hand);
        // 出した札が、そのときの手札の中でどれくらい強かったかを数える（相手の傾向を読むのに使う）
        [a, b].forEach((index, seat) => this.countHabit(seat, hands[seat][index]));
        const cards = [hands[0].splice(a, 1)[0], hands[1].splice(b, 1)[0]];
        this.chosen = [null, null];
        this.rounds++;
        const names = this.players.map(p => p.name);
        const diff = strengthOf(cards[0]) - strengthOf(cards[1]);
        const shown = `${names[0]} ${rankText(cards[0])}・${names[1]} ${rankText(cards[1])}`;
        let event;
        if (diff === 0) {
            // 戦争：伏せた札を出して、もう一度
            this.pot.up.push(cards);
            const down = this.players.map((p, seat) => {
                const n = Math.max(0, Math.min(WAR_DOWN, p.hand.length - 1));
                this.pot.down[seat].push(...p.hand.splice(0, n));
                return n;
            });
            this.last = { cards, outcome: -1, gained: 0, round: this.rounds, down };
            this.log(`${this.rounds}回目：${shown}　同じ強さ、戦争（伏せ札 ${down[0]}・${down[1]}枚）`);
            event = { type: 'reveal', cards, outcome: -1, down };
        } else {
            const winner = diff > 0 ? 0 : 1;
            const gather = [...this.pot.up.flat(), ...this.pot.down.flat(), ...cards];
            // 取った札の順をまぜてから、山の下に積む
            shuffle(gather, this.random);
            this.players[winner].hand.push(...gather);
            const war = this.pot.up.length > 0;
            this.pot = { up: [], down: [[], []] };
            this.last = { cards, outcome: winner, gained: gather.length, round: this.rounds, war };
            this.log(`${this.rounds}回目：${shown}　${names[winner]}が${gather.length}枚を取った${war ? '（戦争）' : ''}`);
            event = { type: 'reveal', cards, outcome: winner, gained: gather.length, war };
        }
        this.emit(event);
        this.judge();
    }

    // 終わりかどうかを調べる
    judge() {
        const counts = this.players.map(p => p.hand.length);
        if (counts[0] === 0 || counts[1] === 0) return this.endGame('out');
        // 回数の上限：戦争の途中なら、決着がつくまで続ける
        if (this.rounds >= MAX_ROUNDS && this.pot.up.length === 0) return this.endGame('limit');
    }

    endGame(reason) {
        // 戦争の途中で終わる（出す札がない人が出た）ときは、場の札を、残った人の手札にする
        const counts = this.players.map(p => p.hand.length);
        const rest = [...this.pot.up.flat(), ...this.pot.down.flat()];
        const empty = counts.map(n => n === 0);
        if (rest.length > 0 && empty[0] !== empty[1]) this.players[empty[0] ? 1 : 0].hand.push(...rest);
        this.pot = { up: [], down: [[], []] };
        this.phase = 'end';
        this.chosen = [null, null];
        this.reason = reason;
        const final = this.players.map(p => p.hand.length);
        this.winners = final[0] === final[1] ? [0, 1] : [final[0] > final[1] ? 0 : 1];
        const names = this.players.map(p => p.name);
        const outcome = this.winners.length === 2 ? '引き分け' : `${names[this.winners[0]]}の勝ち`;
        this.log(reason === 'out' ? `手札がなくなりました。${outcome}` : `${MAX_ROUNDS}回に達しました（${final[0]}枚対${final[1]}枚）。${outcome}`);
        this.emit({ type: 'end', winners: [...this.winners], reason });
    }

    // seat が出す札 card が、そのときの手札（全体）の中でどれくらい強いか（0〜1）を数える
    countHabit(seat, card) {
        const hand = this.players[seat].hand;
        if (hand.length < 2) return;
        const v = strengthOf(card);
        let below = 0;
        let same = 0;
        hand.forEach(c => {
            const w = strengthOf(c);
            if (w < v) below++;
            else if (w === v) same++;
        });
        this.habits[seat].sum += (below + (same - 1) / 2) / (hand.length - 1);
        this.habits[seat].count++;
    }

    // ---- 道具 ----

    // 全員に見せてよい状態
    publicState() {
        return {
            phase: this.phase,
            mode: this.mode,
            rounds: this.rounds,
            maxRounds: MAX_ROUNDS,
            ready: this.chosen.map(c => c !== null),
            last: this.last ? structuredClone(this.last) : null,
            pot: { up: this.pot.up.map(pair => [...pair]), down: this.pot.down.map(list => list.length) },
            reason: this.reason,
            winners: [...this.winners],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                habit: { sum: this.habits[p.id].sum, count: this.habits[p.id].count }
            }))
        };
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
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
