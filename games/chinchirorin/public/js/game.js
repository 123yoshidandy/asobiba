/**
 * ちんちろりん（チンチロリン）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（出目はシードから決まる）
 *
 * ルール（日本の遊び方に合わせ、細部は次のように決めた。README にも書いた）
 * - 2〜5人。全員が持ち点（はじめは 1000点）を持つ。1回ごとに「親」が1人、残りは「子」。親は1回ごとに順番に交代する
 * - 1回の流れ
 *   1. 子が、それぞれ賭け点を決める（10点刻みで 10〜100点、持ち点まで。全員が同時に決める）
 *   2. 親が、サイコロ3個をお椀に振る
 *   3. 親の役が出目か目なしのとき、子は親の役を見て、「倍賭け」（賭け点を2倍にする。持ち点が賭け点の2倍以上のときだけ）か、そのままかを選ぶ
 *   4. 子が、席の順に続いて振る
 *   5. 役の強さを比べて、親と子が1人ずつ勝負する。負けた側が、勝った側の役の倍率 × 賭け点を払う
 * - 振り方
 *   - 1人につき、振れるのは3回まで。役（下の表）が出れば、そこで決まる。役のない出目（目なし）なら、振り直す
 *   - 3回振っても役が出なければ「目なし」（ヒフミより上、出目より下）
 *   - お椀から出た（サイコロが椀の外に飛び出した）振りは無効で、役なしと同じに数える（1回分を使う）
 *   - 出目（ペアのほかの1個が目になる）が出たときは、そのままにするか、残りの回数で振り直すか選べる。
 *     振り直すと、前の出目は捨てて、新しい出目だけが残る（ヒフミが出ることもある）
 * - 役の強さ（強い順）と倍率
 *   ピンゾロ（1・1・1）5倍 ＞ ゾロ目（6・6・6〜2・2・2）3倍 ＞ シゴロ（4・5・6）2倍 ＞ 出目（6〜1）1倍 ＞ 目なし ＞ ヒフミ（1・2・3）
 *   ヒフミで負けると、倍率がさらに2倍になる（親がヒフミなら、全員に賭け点の2倍を払う）。同じ強さは引き分けで、やりとりはない
 * - 親の一発勝負：親が最初に、ピンゾロ・ゾロ目・シゴロを出したら、子は振らずに親の勝ち（全員から、倍率 × 賭け点）。
 *   ヒフミを出したら、子は振らずに全員の勝ち（親が全員に賭け点の2倍を払う）
 * - 払えるのは、持ち点まで。払いきれないときは、持ち点がなくなるまでを払う（親が払うときは、子の席の順に払う）
 * - 持ち点が0になったら脱落。1人だけ残ったら、その人の勝ち。決めた回数（options.rounds）が終わったら、一番持ち点が多い人の勝ち（同点は分け合う）
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const START_POINTS = 1000;
export const MIN_BET = 10;
export const MAX_BET = 100;
export const MAX_ROLLS = 3;
export const OUT_RATE = 0.07;     // 1回振って、サイコロがお椀から出る確率
export const DEFAULT_ROUNDS = 10;
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

// 操作の種類ごとに、記録する項目（bet：賭ける / double：倍賭けするか / roll：振る / stay：出目のままにする / next：次の回へ）
export const COMMAND_FIELDS = { bet: ['amount'], double: ['yes'], roll: [], stay: [], next: [] };

// 役の表（強い順）。rank は強さ、mult は倍率
export const HANDS = [
    { kind: 'pinzoro', name: 'ピンゾロ', rank: 40, mult: 5, label: '1・1・1' },
    { kind: 'zorome', name: 'ゾロ目', rank: 30, mult: 3, label: '2〜6が3個' },
    { kind: 'shigoro', name: 'シゴロ', rank: 20, mult: 2, label: '4・5・6' },
    { kind: 'me', name: '出目', rank: 10, mult: 1, label: 'ペア＋1個（その目が出目）' },
    { kind: 'none', name: '目なし', rank: 1, mult: 1, label: '役なし' },
    { kind: 'hifumi', name: 'ヒフミ', rank: 0, mult: 1, label: '1・2・3' }
];

// 3個の出目（1〜6）の役を判定する。{ kind, eye, rank, mult }（eye は、出目の目か、ゾロ目の目）
export function judge(dice) {
    const [a, b, c] = [...dice].sort((x, y) => x - y);
    if (a === b && b === c) return a === 1 ? { kind: 'pinzoro', eye: 1, rank: 40, mult: 5 } : { kind: 'zorome', eye: a, rank: 30 + a, mult: 3 };
    if (a === 4 && b === 5 && c === 6) return { kind: 'shigoro', eye: 0, rank: 20, mult: 2 };
    if (a === 1 && b === 2 && c === 3) return { kind: 'hifumi', eye: 0, rank: 0, mult: 1 };
    if (a === b) return { kind: 'me', eye: c, rank: 10 + c, mult: 1 };
    if (b === c) return { kind: 'me', eye: a, rank: 10 + a, mult: 1 };
    return { kind: 'none', eye: 0, rank: 1, mult: 1 };
}

// 目なし（3回振っても役が出なかったとき）の役
export const NONE_HAND = Object.freeze({ kind: 'none', eye: 0, rank: 1, mult: 1 });

// 役の名前（画面・ログ用）
export function handName(hand) {
    if (!hand) return '';
    if (hand.kind === 'zorome') return `${hand.eye}のゾロ目`;
    if (hand.kind === 'me') return `${hand.eye}の目`;
    return HANDS.find(h => h.kind === hand.kind).name;
}

// 振り直せない役（出た時点で決まる）か
export const isFixed = (hand) => hand.kind !== 'me' && hand.kind !== 'none';

// 親の一発勝負になる役（子は振らずに決まる）
export const isInstant = (hand) => isFixed(hand);

// 賭け点の上限（持ち点か、MAX_BET の小さいほう）
export const betLimit = (points) => Math.min(points, MAX_BET);

// 賭け点の選び方（画面のボタン・CPU の候補）。10点刻みで、よく使う額と上限
export function betChoices(points) {
    const limit = betLimit(points);
    if (limit < MIN_BET) return [];
    return [...new Set([10, 20, 50, 100, limit].filter(v => v <= limit))].sort((a, b) => a - b);
}

// 親の役 parent に対して、子の役 child が勝つ・負ける・引き分けのときの、子から見た倍率（正が子の受け取り）
export function payoutFor(parentHand, childHand) {
    if (isInstant(parentHand)) return parentHand.kind === 'hifumi' ? 2 : -parentHand.mult;
    if (parentHand.rank > childHand.rank) return -parentHand.mult * (childHand.kind === 'hifumi' ? 2 : 1);
    if (parentHand.rank < childHand.rank) return childHand.mult;
    return 0;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds, points }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const rounds = Number.isInteger(options.rounds) && options.rounds > 0 && options.rounds <= 99 ? options.rounds : DEFAULT_ROUNDS;
        const points = Number.isInteger(options.points) && options.points >= MIN_BET && options.points % MIN_BET === 0 ? options.points : START_POINTS;
        this.options = { seed, rounds, points };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, points, out: false
        }));
        this.round = 0;
        this.parent = -1;
        this.phase = 'bet';  // bet：子が賭け点を決める / double：子が倍賭けするか選ぶ / roll：振る / choice：出目を、そのままにするか振り直すか / settled：精算を見せる（親が「次へ」） / end：終わり
        this.bets = {};      // 席 → 賭け点
        this.hands = {};     // 席 → 決まった役
        this.doubled = {};   // 席 → 倍賭けするか（親の役を見たあとの選び）
        this.order = [];     // 今の回の子（席の順）
        this.roller = null;  // 今振る人
        this.rolls = 0;      // 今振っている人が、ここまでに振った回数
        this.current = null; // 今振っている人の、残っている出目（choice のとき）
        this.last = null;    // 最後の1振り { seat, dice, out, attempt, hand }
        this.summary = null; // 回の精算
        this.winners = [];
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

    alive() {
        return this.players.filter(p => !p.out).map(p => p.id);
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'bet') return this.order.filter(seat => this.bets[seat] === undefined);
        if (this.phase === 'double') return this.order.filter(seat => this.doubled[seat] === undefined);
        if (this.phase === 'roll' || this.phase === 'choice') return [this.roller];
        if (this.phase === 'settled') return [this.parent];
        return [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { bet: this.bet, double: this.double, roll: this.roll, stay: this.stay, next: this.next }[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.actors().includes(playerId)) return this.fail(this.players[playerId].out ? '脱落しています' : 'あなたの番ではありません');
        const recorded = handler.call(this, playerId, command);
        if (!recorded) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'bet', amount }：子が賭け点を決める
    bet(seat, command) {
        if (this.phase !== 'bet') return this.fail('今は賭けられません');
        const amount = command.amount;
        const limit = betLimit(this.players[seat].points);
        if (!Number.isInteger(amount) || amount < MIN_BET || amount % MIN_BET !== 0) return this.fail(`賭け点は${MIN_BET}点刻みで決めてください`);
        if (amount > limit) return this.fail(`賭けられるのは${limit}点までです`);
        this.bets[seat] = amount;
        this.emit({ type: 'bet', seat, amount });
        if (this.order.every(s => this.bets[s] !== undefined)) this.beginRolls();
        return { type: 'bet', amount };
    }

    // { type: 'double', yes }：親の役を見て、倍賭けするか選ぶ（持ち点が賭け点の2倍以上のときだけ倍賭けできる）
    double(seat, command) {
        if (this.phase !== 'double') return this.fail('今は倍賭けを選べません');
        if (typeof command.yes !== 'boolean') return this.fail('倍賭けするかどうかを選んでください');
        if (command.yes && !this.canDouble(seat)) return this.fail('持ち点が足りないので、倍賭けできません');
        this.doubled[seat] = command.yes;
        if (command.yes) {
            this.bets[seat] *= 2;
            this.emit({ type: 'double', seat, amount: this.bets[seat] });
            this.log(`${this.players[seat].name}：倍賭け！（${this.bets[seat]}点）`);
        }
        if (this.order.every(s => this.doubled[s] !== undefined)) this.beginChildRolls();
        return { type: 'double', yes: command.yes };
    }

    canDouble(seat) {
        return this.phase === 'double' && this.players[seat].points >= this.bets[seat] * 2;
    }

    // { type: 'roll' }：サイコロ3個を振る。役が出たら決まり、目なし・無効なら、回数が残っていれば振り直し
    roll(seat) {
        if (this.phase !== 'roll' && this.phase !== 'choice') return this.fail('今は振れません');
        this.rolls++;
        const dice = [0, 0, 0].map(() => 1 + Math.floor(this.random() * 6));
        const out = this.random() < OUT_RATE;
        const hand = out ? null : judge(dice);
        const lastTry = this.rolls >= MAX_ROLLS;
        this.last = { seat, dice, out, attempt: this.rolls, hand };
        this.current = null;
        this.emit({ type: 'roll', seat, dice: [...dice], out, attempt: this.rolls, hand });
        const name = this.players[seat].name;
        if (out) {
            this.log(`${name}：お椀から出た！（無効）`);
            if (lastTry) this.finishRoll(seat, NONE_HAND, true);
            else this.phase = 'roll';
        } else if (hand.kind === 'none') {
            this.log(`${name}：目なし`);
            if (lastTry) this.finishRoll(seat, NONE_HAND, true);
            else this.phase = 'roll';
        } else if (hand.kind === 'me' && !lastTry) {
            this.log(`${name}：${handName(hand)}`);
            this.current = hand;
            this.phase = 'choice';
        } else {
            this.finishRoll(seat, hand, false);
        }
        return { type: 'roll' };
    }

    // { type: 'stay' }：出目のまま、振り直さない
    stay(seat) {
        if (this.phase !== 'choice' || !this.current) return this.fail('今はその操作はできません');
        this.finishRoll(seat, this.current, false);
        return { type: 'stay' };
    }

    // { type: 'next' }：精算を見届けて、次の回（か、終わり）へ
    next() {
        if (this.phase !== 'settled') return this.fail('今はその操作はできません');
        if (this.alive().length <= 1 || this.round >= this.options.rounds) this.endGame();
        else this.startRound();
        return { type: 'next' };
    }

    // ---- 進行 ----

    startRound() {
        this.round++;
        const alive = this.alive();
        // 親は、前の親の次の（脱落していない）席。最初は席0
        let parent = this.parent < 0 ? 0 : (this.parent + 1) % this.players.length;
        while (!alive.includes(parent)) parent = (parent + 1) % this.players.length;
        this.parent = parent;
        this.order = alive.filter(seat => seat !== parent).sort((a, b) => ((a - parent + this.players.length) % this.players.length) - ((b - parent + this.players.length) % this.players.length));
        this.bets = {};
        this.hands = {};
        this.doubled = {};
        this.roller = null;
        this.rolls = 0;
        this.current = null;
        this.last = null;
        this.summary = null;
        this.phase = 'bet';
        this.emit({ type: 'round', round: this.round, parent });
        this.log(`第${this.round}回：親は${this.players[parent].name}`);
    }

    // 賭けがそろったら、親から振る
    beginRolls() {
        this.roller = this.parent;
        this.rolls = 0;
        this.phase = 'roll';
    }

    // 親の役が出目か目なし：子が倍賭けを選ぶ（倍賭けできる子がいなければ、すぐ子が振る）
    beginDouble() {
        this.phase = 'double';
        this.doubled = {};
        this.order.forEach(seat => { if (this.players[seat].points < this.bets[seat] * 2) this.doubled[seat] = false; });
        if (this.order.every(s => this.doubled[s] !== undefined)) this.beginChildRolls();
    }

    // 子が、席の順に振る
    beginChildRolls() {
        this.roller = this.order[0];
        this.rolls = 0;
        this.phase = 'roll';
    }

    // 1人の振りが終わった：役が決まる
    finishRoll(seat, hand, forced) {
        this.hands[seat] = hand;
        this.current = null;
        this.emit({ type: 'hand', seat, hand, forced });
        this.log(`${this.players[seat].name}：${handName(hand)}${forced ? '（3回振って役が出なかった）' : ''}`);
        this.rolls = 0;
        if (seat === this.parent) {
            if (isInstant(hand)) return this.settle();
            this.beginDouble();
            return undefined;
        }
        const next = this.order[this.order.indexOf(seat) + 1];
        if (next === undefined) return this.settle();
        this.roller = next;
        this.phase = 'roll';
        return undefined;
    }

    // 回の精算：子ごとに、親と役を比べて払う
    settle() {
        const parent = this.players[this.parent];
        const parentHand = this.hands[this.parent];
        const instant = isInstant(parentHand);
        const entries = [];
        const net = Object.fromEntries(this.players.map(p => [p.id, 0]));
        for (const seat of this.order) {
            const child = this.players[seat];
            const bet = this.bets[seat];
            const childHand = instant ? null : this.hands[seat];
            const mult = payoutFor(parentHand, childHand);
            // mult > 0：子の勝ち（親が払う）、mult < 0：親の勝ち（子が払う）
            const amount = Math.abs(mult) * bet;
            const payer = mult > 0 ? parent : child;
            const payee = mult > 0 ? child : parent;
            const paid = mult === 0 ? 0 : Math.min(amount, payer.points);
            payer.points -= paid;
            payee.points += paid;
            net[payer.id] -= paid;
            net[payee.id] += paid;
            entries.push({
                seat, bet, hand: childHand, mult: Math.abs(mult),
                outcome: mult > 0 ? 'win' : mult < 0 ? 'lose' : 'draw', // 子から見た結果
                amount, paid
            });
        }
        const gone = this.players.filter(p => !p.out && p.points <= 0).map(p => p.id);
        gone.forEach(id => { this.players[id].out = true; });
        this.summary = { round: this.round, parent: this.parent, parentHand, instant, entries, net };
        this.phase = 'settled';
        this.roller = null;
        this.emit({ type: 'settle', round: this.round, parent: this.parent, instant, entries: structuredClone(entries), net: { ...net } });
        entries.forEach(e => {
            const who = this.players[e.seat].name;
            if (e.outcome === 'draw') this.log(`${who}：引き分け`);
            else if (e.outcome === 'win') this.log(`${who}：勝ち +${e.paid}点${e.paid < e.amount ? '（払いきれず）' : ''}`);
            else this.log(`${who}：負け -${e.paid}点${e.paid < e.amount ? '（払いきれず）' : ''}`);
        });
        gone.forEach(id => {
            this.emit({ type: 'out', seat: id });
            this.log(`${this.players[id].name}：持ち点がなくなった（脱落）`);
        });
    }

    results() {
        return this.players.map(p => ({ seat: p.id, total: p.points, out: p.out }));
    }

    endGame() {
        this.phase = 'end';
        this.roller = null;
        const results = this.results();
        const best = Math.max(...results.map(r => r.total));
        this.winners = results.filter(r => r.total === best).map(r => r.seat);
        this.emit({ type: 'end', winners: [...this.winners], results });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです（${best}点）`);
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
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
