/**
 * インディアンポーカーのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * ルール
 * - 2〜4人。全員が同じチップ（初期 100）で始め、決めたラウンド数（10・20・30）か、1人以外のチップが尽きるまで続ける。最後にチップがいちばん多い人の勝ち（同じなら引き分け）
 * - 札は 1〜13 の数字札（スートなし。各数字が4枚、計52枚。ラウンドごとに切り直す）。1 は「A」と書く（11・12・13 は J・Q・K）
 *   強さは、2 < 3 < … < 13（K）< 1（A）。A がいちばん強く、2 がいちばん弱い。同じ数字は引き分け
 * - 1ラウンドの流れ：全員が「アンティ」を出す → 1枚ずつ配る。札は、自分には見えないように額に付ける。ほかの人の札は見える
 *   → ボタンの左の人から順に賭ける（1周で終わらず、上げられたらまた全員に返事の番が回る）→ 残った人が札を開き、いちばん強い札の人がポットをもらう
 * - 賭け方：フォールド・チェック・コール・ベット／レイズ（今の額より大きく、直前の上げ幅以上）・オールイン。上限なし（ノーリミット）
 * - アンティは、5ラウンドごとに上がる（5 → 10 → 15 → 20 → 30 → 50）
 * - オールインの人がいて、ほかの人の賭け金が多いときは、サイドポットに分ける。賭け金を超えた分は、その人にしか権利がない（超えた分は戻る）
 * - 同じ強さの札は、ポットを等分する。割り切れない分は、ボタンの左から数えて先の人
 * - ラウンドが終わったら、全員の札を開く（降りた人の札も、最後の1人になったときも。自分の札が何だったかがわかる）
 * - ラウンドのあとは、全員（CPU も）が「次へ」を押してから、次のラウンドを配る（オンラインでは時間切れで進む）
 *
 * 細かい所は、次のように決めた
 * - 札は、ラウンドごとに52枚を切り直す。自分の札は、ラウンドが終わるまで、どの端末にも送らない（game-view.js）
 * - 最初のボタンはシードから決める。以降は、チップのある人の次の席へ回る。ボタンの左の人から動く
 * - アンティが払えない人は、持っているチップを全部出して（オールイン）、その額までのポットを争う
 * - ラウンドのあと、チップがなくなった人は脱落する（席は残り、観戦する）。人が全員脱落したら、そこで終わる
 * - 降りた人の札も、ほかの人からは見えたままにする（額に付けたままなので）
 * - 時間切れ（timeout）は、そのとき操作していなかった人の席を記録する（CPU かどうかで再現がずれないように）。ベットなら、チェックできればチェック、なければフォールド
 * - 操作の時刻（at）はオンライン対戦のサーバーが付ける。ローカル対戦では null（時間切れなし）
 *
 * 「何がわかるか」（CPU とヒントの手がかり。自分の札だけは入らない）
 * - observe(seat)：ほかの人の札・この回の動きの記録（history）。自分の札は入れない
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const START_CHIPS = 100;
export const ROUND_CHOICES = [10, 20, 30];
export const DEFAULT_ROUNDS = 20;
// アンティ。ROUNDS_PER_LEVEL ラウンドごとに1つ上がる
export const ANTE_LEVELS = [5, 10, 15, 20, 30, 50];
export const ROUNDS_PER_LEVEL = 5;
// オンライン対戦の持ち時間（ミリ秒）：ベットの1手、ラウンドのあとの「次へ」
export const TURN_MS = 25000;
export const READY_MS = 10000;
const MAX_LOGS = 400;
const MAX_EVENTS = 160;
// 操作の種類ごとに、記録する項目。at は、サーバーが受けた時刻（ローカル対戦では null）
export const COMMAND_FIELDS = {
    fold: ['at'], check: ['at'], call: ['at'], raise: ['amount', 'at'], allin: ['at'], ready: ['at'], timeout: ['seats', 'at']
};
// 参加者が送れる操作（timeout は、時間が来たときに進行の側が足す）
export const PLAYER_COMMANDS = ['fold', 'check', 'call', 'raise', 'allin', 'ready'];

// ---- 札 ----

// 札は 1〜13 の整数。強さは、2 < … < 13 < 1（A）
export const RANK_COUNT = 13;
export const COPIES = 4;
export const DECK = Array.from({ length: COPIES }, () => Array.from({ length: RANK_COUNT }, (_, i) => i + 1)).flat();
export const isCard = (card) => Number.isInteger(card) && card >= 1 && card <= RANK_COUNT;
export const power = (card) => (card === 1 ? 14 : card);
const LABELS = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
export const cardLabel = (card) => LABELS[card] ?? String(card);
// 2人の札を比べる：a が強ければ正、同じなら 0、弱ければ負
export const compareCards = (a, b) => power(a) - power(b);

export const normalizeRounds = (value) => (ROUND_CHOICES.includes(Number(value)) ? Number(value) : DEFAULT_ROUNDS);
export const anteFor = (round) => ANTE_LEVELS[Math.min(ANTE_LEVELS.length - 1, Math.floor((Math.max(1, round) - 1) / ROUNDS_PER_LEVEL))];

export default class Game {
    // players: [{ name, isCPU, human? }]、options: { seed, rounds, chips, turnMs, readyMs, startAt, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const positive = (value, fallback) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback);
        this.options = {
            seed,
            rounds: normalizeRounds(options.rounds),
            chips: positive(options.chips, START_CHIPS),
            turnMs: positive(options.turnMs, null),
            readyMs: positive(options.readyMs, READY_MS),
            startAt: Number.isFinite(options.startAt) ? options.startAt : null
        };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, human: p.human ?? !p.isCPU,
            chips: this.options.chips, card: null, bet: 0, total: 0, folded: false, allIn: false, out: false, ready: false,
            last: null, won: 0
        }));
        this.round = 0;
        this.ante = 0;
        this.dealer = -1;
        this.phase = 'bet';          // bet：ベット / showdown：ラウンドの結果（次へを待つ）/ end：終わり
        this.deck = [];
        this.turn = null;            // 動く人
        this.currentBet = 0;         // この回の、いちばん高い賭け金
        this.minRaise = 0;           // 次に上げるときの、最低の上げ幅
        this.needAct = [];           // まだ返事が要る人（上げられたら、ほかの全員がまた入る）
        this.history = [];           // この回の動き（全員に見える。CPU が、自分の札を読む手がかり）
        this.result = null;          // ラウンドの結果（phase が showdown のあいだ）
        this.final = false;          // このラウンドが最後か
        this.winners = [];
        this.deadline = null;        // 時間切れの時刻（サーバーが受けた時刻から決める）
        this.clock = this.options.startAt;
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

    // ---- 見える範囲 ----

    potTotal() {
        return this.players.reduce((sum, p) => sum + p.total, 0);
    }

    toCall(seat) {
        const p = this.players[seat];
        return Math.max(0, Math.min(this.currentBet - p.bet, p.chips));
    }

    // 席が今できる、上げ方の範囲。minTo〜maxTo は「この回の賭け金の合計」で指す
    limits(seat) {
        const p = this.players[seat];
        const maxTo = p.bet + p.chips;
        const minTo = Math.min(Math.max(this.currentBet + this.minRaise, this.ante), maxTo);
        return { toCall: this.toCall(seat), maxTo, minTo, canRaise: maxTo > this.currentBet, canCheck: p.bet >= this.currentBet };
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'bet') return this.turn === null ? [] : [this.turn];
        if (this.phase === 'showdown') return this.players.filter(p => !p.out && !p.ready).map(p => p.id);
        return [];
    }

    // 今操作が必要な人のうち、人（CPU でない席）。時間切れで代わりに動く席
    waitingHumans() {
        return this.actors().filter(id => !this.players[id].isCPU);
    }

    // 勝負に残っている人（フォールドも脱落もしていない）
    contenders() {
        return this.players.filter(p => !p.folded);
    }

    // seat から見える情報だけ。自分の札は入れない（CPU とヒントは、これだけで決める）
    // cards：席ごとの札（自分と、配られなかった脱落した席は null）。history：この回の動き（席・種類・払う額・そのときのポット・その時点で降りていなかった席）
    observe(seat) {
        return {
            seat,
            cards: this.players.map(p => (p.id === seat ? null : p.card)),
            inHand: this.players.map(p => !p.folded && !p.out),
            history: this.history.map(h => ({ ...h, alive: [...h.alive] }))
        };
    }

    // ---- 操作 ----

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）。timeout は playerId を null にする
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (command.type === 'timeout' ? playerId !== null : !this.players[playerId]) return this.fail('参加していません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key] ?? null; });
        if (!Number.isFinite(recorded.at)) recorded.at = null;
        if (command.type === 'raise' && !Number.isInteger(recorded.amount)) return this.fail('額が正しくありません');
        const before = this.clock;
        this.clock = recorded.at;
        const handler = { fold: this.fold, check: this.check, call: this.call, raise: this.raise, allin: this.allin, ready: this.ready, timeout: this.timeout }[command.type];
        if (!handler.call(this, playerId, recorded)) {
            this.clock = before;
            return false;
        }
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    turnError(seat) {
        if (this.phase !== 'bet') return '今はベットの時間ではありません';
        if (seat !== this.turn) return 'あなたの番ではありません';
        return null;
    }

    // { type: 'fold' }
    fold(seat) {
        const error = this.turnError(seat);
        if (error) return this.fail(error);
        this.doFold(seat);
        return true;
    }

    // { type: 'check' }：払うものがないときだけ
    check(seat) {
        const error = this.turnError(seat);
        if (error) return this.fail(error);
        if (this.toCall(seat) > 0) return this.fail('チェックできません（コールかフォールドです）');
        this.doCheck(seat);
        return true;
    }

    // { type: 'call' }：今の額に合わせる（足りなければ、持っているチップを全部出す）
    call(seat) {
        const error = this.turnError(seat);
        if (error) return this.fail(error);
        if (this.toCall(seat) === 0) return this.fail('合わせる額がありません（チェックです）');
        this.doCall(seat);
        return true;
    }

    // { type: 'raise', amount }：この回の賭け金の合計を amount にする（ベット・レイズ）
    raise(seat, { amount }) {
        const error = this.turnError(seat);
        if (error) return this.fail(error);
        const { maxTo, minTo } = this.limits(seat);
        if (amount <= this.currentBet) return this.fail(`今の額（${this.currentBet}）より大きくします`);
        if (amount > maxTo) return this.fail('チップが足りません');
        if (amount < minTo) return this.fail(`最低 ${minTo} まで上げます`);
        this.doRaise(seat, amount);
        return true;
    }

    // { type: 'allin' }：持っているチップを全部出す（今の額に届かなければ、コール）
    allin(seat) {
        const error = this.turnError(seat);
        if (error) return this.fail(error);
        const { maxTo } = this.limits(seat);
        if (maxTo <= this.currentBet) {
            if (this.toCall(seat) === 0) return this.fail('出せるチップがありません');
            this.doCall(seat);
        } else this.doRaise(seat, maxTo);
        return true;
    }

    // { type: 'ready' }：ラウンドの結果を見終わった。全員がそろうと、次のラウンドを配る
    ready(seat) {
        if (this.phase !== 'showdown') return this.fail('今は次へ進めません');
        const p = this.players[seat];
        if (p.out) return this.fail('脱落しています');
        if (p.ready) return this.fail('もう押しています');
        this.markReady(seat, false);
        return true;
    }

    // { type: 'timeout', seats }：時間切れ。操作していなかった seats の代わりに動く
    timeout(_, { seats }) {
        if (this.phase !== 'bet' && this.phase !== 'showdown') return this.fail('今は待っていません');
        if (!Array.isArray(seats) || seats.length === 0) return this.fail('操作を待っている人がいません');
        const waiting = this.actors();
        if (new Set(seats).size !== seats.length || seats.some(s => !waiting.includes(s))) return this.fail('操作を待っている人ではありません');
        if (this.phase === 'bet') {
            if (this.toCall(this.turn) > 0) this.doFold(this.turn, true);
            else this.doCheck(this.turn, true);
        } else {
            seats.forEach(seat => { if (this.phase === 'showdown') this.markReady(seat, true); });
        }
        return true;
    }

    markReady(seat, timeout) {
        this.players[seat].ready = true;
        this.emit({ type: 'ready', seat, timeout });
        if (this.players.every(p => p.out || p.ready)) {
            if (this.final) this.finishGame();
            else this.startRound();
        }
    }

    // ---- ベットの動き ----

    // amount を出す。足りなければ全部。アンティは、この回の賭け金（bet）に数えない
    put(seat, amount, ante = false) {
        const p = this.players[seat];
        const add = Math.min(amount, p.chips);
        p.chips -= add;
        if (!ante) p.bet += add;
        p.total += add;
        if (p.chips === 0) p.allIn = true;
        return add;
    }

    // 動きを記録に残す（全員に見える。CPU が、動いた人の見えているものから、自分の札を読む手がかり）
    record(seat, kind, facing) {
        this.history.push({ seat, kind, facing, toCall: this.toCall(seat), pot: this.potTotal(), alive: this.players.filter(p => !p.folded).map(p => p.id) });
    }

    doFold(seat, timeout = false) {
        const p = this.players[seat];
        this.record(seat, 'fold', this.toCall(seat) > 0);
        p.folded = true;
        this.needAct[seat] = false;
        p.last = { kind: 'fold' };
        this.log(`${p.name}：フォールド${timeout ? '（時間切れ）' : ''}`);
        this.emit({ type: 'action', seat, kind: 'fold', add: 0, timeout });
        this.afterAction(seat);
    }

    doCheck(seat, timeout = false) {
        const p = this.players[seat];
        this.record(seat, 'check', false);
        this.needAct[seat] = false;
        p.last = { kind: 'check' };
        this.log(`${p.name}：チェック${timeout ? '（時間切れ）' : ''}`);
        this.emit({ type: 'action', seat, kind: 'check', add: 0, timeout });
        this.afterAction(seat);
    }

    doCall(seat) {
        const p = this.players[seat];
        this.record(seat, 'call', true);
        const add = this.put(seat, this.currentBet - p.bet);
        this.needAct[seat] = false;
        p.last = { kind: 'call', add, allIn: p.allIn };
        this.log(`${p.name}：コール ${add}${p.allIn ? '（オールイン）' : ''}`);
        this.emit({ type: 'action', seat, kind: 'call', add, to: p.bet, allIn: p.allIn });
        this.afterAction(seat);
    }

    doRaise(seat, to) {
        const p = this.players[seat];
        const kind = this.currentBet === 0 ? 'bet' : 'raise';
        this.record(seat, 'raise', this.toCall(seat) > 0);
        const add = this.put(seat, to - p.bet);
        const size = to - this.currentBet;
        if (size >= this.minRaise) this.minRaise = size;
        this.currentBet = to;
        this.needAct = this.players.map(q => q.id !== seat && !q.folded && !q.allIn);
        p.last = { kind, add, to, allIn: p.allIn };
        this.log(`${p.name}：${kind === 'bet' ? 'ベット' : 'レイズ'} ${to}${p.allIn ? '（オールイン）' : ''}`);
        this.emit({ type: 'action', seat, kind, add, to, allIn: p.allIn });
        this.afterAction(seat);
    }

    // 動いたあと：最後の1人か、賭けが終わったか、次の人か
    afterAction(seat) {
        const alive = this.contenders();
        if (alive.length === 1) {
            this.patchTurn(null);
            return this.finishUncontested(alive[0].id);
        }
        this.settleNeeds();
        const next = this.nextActor(seat);
        if (next === null) {
            this.patchTurn(null);
            return this.showdown();
        }
        this.turn = next;
        this.arm();
        this.patchTurn(next);
        return undefined;
    }

    // 直前の動きのイベントに、そのあとの手番を書き足す（画面が、動いたあとの様子を描けるように）
    patchTurn(turn) {
        const last = this.events.at(-1);
        if (last?.type !== 'action') return;
        last.state.turn = turn;
        last.state.deadline = turn === null ? null : this.deadline;
    }

    // 賭ける相手がいなくなったら、返事を求めない（相手がみんなオールインで、自分は合わせ終わっているとき）
    settleNeeds() {
        const canAct = this.players.filter(p => !p.folded && !p.allIn);
        if (canAct.length === 0) this.needAct = this.players.map(() => false);
        else if (canAct.length === 1 && canAct[0].bet >= this.currentBet) this.needAct[canAct[0].id] = false;
    }

    nextActor(from) {
        const count = this.players.length;
        for (let i = 1; i <= count; i++) {
            const seat = (from + i) % count;
            const p = this.players[seat];
            if (this.needAct[seat] && !p.folded && !p.allIn) return seat;
        }
        return null;
    }

    // ---- ラウンドの始まりと終わり ----

    startRound() {
        this.round++;
        this.ante = anteFor(this.round);
        this.players.forEach(p => {
            if (p.chips <= 0) p.out = true;
            Object.assign(p, { card: null, bet: 0, total: 0, folded: p.out, allIn: false, ready: false, last: null, won: 0 });
        });
        const alive = this.players.filter(p => !p.out).map(p => p.id);
        const after = (seat) => {
            let at = seat;
            do at = (at + 1) % this.players.length; while (this.players[at].out);
            return at;
        };
        this.dealer = this.dealer < 0 ? alive[Math.floor(this.random() * alive.length)] : after(this.dealer);
        this.deck = shuffle([...DECK], this.random);
        this.result = null;
        this.history = [];
        this.phase = 'bet';
        let seat = this.dealer;
        alive.forEach(() => {
            seat = after(seat);
            this.players[seat].card = this.deck.pop();
        });
        alive.forEach(id => this.put(id, this.ante, true));
        this.currentBet = 0;
        this.minRaise = this.ante;
        this.needAct = this.players.map(p => !p.folded && !p.allIn);
        this.log(`第${this.round}ラウンド（アンティ ${this.ante}）　ボタンは${this.players[this.dealer].name}`);
        this.settleNeeds();
        const first = this.nextActor(this.dealer);
        this.turn = first;
        this.arm();
        this.emit({ type: 'deal', dealer: this.dealer });
        if (first === null) this.showdown(); // 賭ける人がいない（みんなアンティでオールイン）
    }

    // 最後の1人になった：札を開いて、ポットをもらう
    finishUncontested(winner) {
        const pot = this.potTotal();
        const payouts = this.players.map(p => (p.id === winner ? pot : 0));
        const returned = this.players[winner].total;
        this.log(`${this.players[winner].name}が、ほかの全員がフォールドして ${pot} をもらう`);
        this.result = {
            uncontested: true,
            pots: [{ amount: pot, eligible: [winner], winners: [winner] }],
            payouts,
            winners: [winner],
            gain: pot - returned
        };
        this.finishRound();
    }

    // 勝負：札を開き、サイドポットごとに勝者を決める
    showdown() {
        const contenders = this.contenders();
        const pots = this.buildPots();
        const payouts = this.players.map(() => 0);
        const order = this.players.map((_, i) => (this.dealer + 1 + i) % this.players.length);
        pots.forEach(pot => {
            const best = Math.max(...pot.eligible.map(id => power(this.players[id].card)));
            pot.winners = pot.eligible.filter(id => power(this.players[id].card) === best);
            const share = Math.floor(pot.amount / pot.winners.length);
            pot.winners.forEach(id => { payouts[id] += share; });
            let rest = pot.amount - share * pot.winners.length;
            order.filter(id => pot.winners.includes(id)).forEach(id => {
                if (rest > 0) {
                    payouts[id]++;
                    rest--;
                }
            });
        });
        const winners = this.players.filter(p => payouts[p.id] > 0).map(p => p.id);
        this.result = { uncontested: false, pots, payouts, winners };
        this.log(`札を開く：${contenders.map(p => `${p.name} ${cardLabel(p.card)}`).join('・')}`);
        pots.forEach((pot, i) => {
            const names = pot.winners.map(id => `${this.players[id].name}（${cardLabel(this.players[id].card)}）`).join('・');
            this.log(`${pots.length > 1 ? (i === 0 ? 'メインポット' : `サイドポット${i}`) : 'ポット'} ${pot.amount}：${names}${pot.winners.length > 1 ? 'で分ける' : 'の勝ち'}`);
        });
        this.finishRound();
    }

    // 賭け金の段ごとに、ポットを分ける（それぞれ、その段まで賭けて、フォールドしていない人だけが権利を持つ）
    buildPots() {
        const levels = [...new Set(this.players.filter(p => p.total > 0).map(p => p.total))].sort((a, b) => a - b);
        const pots = [];
        let prev = 0;
        for (const level of levels) {
            const amount = this.players.reduce((sum, p) => sum + Math.max(0, Math.min(p.total, level) - prev), 0);
            const eligible = this.players.filter(p => !p.folded && p.total >= level).map(p => p.id);
            if (eligible.length === 0 && pots.length > 0) pots[pots.length - 1].amount += amount;
            else pots.push({ amount, eligible });
            prev = level;
        }
        return pots;
    }

    finishRound() {
        this.players.forEach(p => {
            p.chips += this.result.payouts[p.id];
            p.won = this.result.payouts[p.id] - p.total;
        });
        this.players.forEach(p => { if (p.chips <= 0) p.out = true; });
        const alive = this.players.filter(p => !p.out);
        const humanAlive = this.players.some(p => p.human && !p.out);
        const hadHuman = this.players.some(p => p.human);
        this.final = this.round >= this.options.rounds || alive.length <= 1 || (hadHuman && !humanAlive);
        this.phase = 'showdown';
        this.turn = null;
        this.needAct = [];
        this.players.forEach(p => { p.ready = p.out; });
        this.emit({ type: 'showdown', winners: [...this.result.winners], uncontested: this.result.uncontested, final: this.final });
        this.arm();
    }

    finishGame() {
        const best = Math.max(...this.players.map(p => p.chips));
        this.winners = this.players.filter(p => p.chips === best).map(p => p.id);
        this.phase = 'end';
        this.turn = null;
        this.deadline = null;
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${best} チップで${this.winners.length === 1 ? '勝ち' : this.winners.length === this.players.length ? '引き分け' : '同点で1位'}`);
        this.emit({ type: 'end', winners: [...this.winners] });
    }

    // 時間切れの時刻を、今の操作の時刻（サーバーが受けた時刻）から決める
    arm() {
        const ms = this.phase === 'bet' ? this.options.turnMs : this.phase === 'showdown' ? this.options.readyMs : null;
        this.deadline = ms && this.clock !== null && this.clock !== undefined ? this.clock + ms : null;
    }

    // ---- 道具 ----

    // 札が開いているか（ラウンドの結果と、終わったあと）。開くまで、札はそれぞれの人に見えるものだけを送る
    revealed() {
        return this.phase === 'showdown' || this.phase === 'end';
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）。札と山札は入れない
    publicState() {
        const revealed = this.revealed();
        return {
            phase: this.phase,
            round: this.round,
            maxRounds: this.options.rounds,
            final: this.final,
            ante: this.ante,
            dealer: this.dealer,
            pot: this.potTotal(),
            turn: this.turn,
            currentBet: this.currentBet,
            minRaise: this.minRaise,
            turnMs: this.options.turnMs,
            deadline: this.deadline,
            revealed,
            result: revealed && this.result ? structuredClone(this.result) : null,
            winners: [...this.winners],
            history: this.history.map(h => ({ ...h, alive: [...h.alive] })),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, chips: p.chips, bet: p.bet, total: p.total, folded: p.folded, allIn: p.allIn,
                out: p.out, ready: p.ready, last: p.last ? { ...p.last } : null, won: p.won, inHand: !p.folded && !p.out
            }))
        };
    }

    // 席ごとの札（このラウンドに配られなかった席は null）。ビューを作るときに、見る人に合わせて隠す（game-view.js）
    cardsNow() {
        return this.players.map(p => p.card);
    }

    // イベントには全員の札を付けておき、ビューを作るときに、見る人に見えないものを隠す（game-view.js）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, cards: this.cardsNow(), state: this.publicState() });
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
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, human: p.human })),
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
