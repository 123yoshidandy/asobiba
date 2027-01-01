/**
 * テキサスホールデム（ノーリミット）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * ルール
 * - 2〜6人。全員が同じチップ（初期 1000）で始め、決めたハンド数（10・20・30）か、1人以外のチップが尽きるまで続ける。最後にチップがいちばん多い人の勝ち（同じなら引き分け）
 * - 1ハンドの流れ：ディーラーボタンの左がスモールブラインド・その左がビッグブラインドを出す → 手札2枚 → プリフロップのベット
 *   → フロップ（場に3枚）→ ターン（1枚）→ リバー（1枚）と、それぞれベット → ショーダウン（残った人の7枚から、いちばん強い5枚で比べる）
 * - ベット：フォールド・チェック・コール・ベット／レイズ（今の額より大きく、直前の上げ幅以上）・オールイン。上限なし（ノーリミット）
 * - 二人のとき（ヘッズアップ）は、ボタンがスモールブラインドで、プリフロップは先に動く
 * - ブラインドは、5ハンドごとに上がる（10/20 → 15/30 → 25/50 → 50/100 → 75/150 → 100/200 のあとは同じ）
 * - オールインの人がいて、ほかの人の賭け金が多いときは、サイドポットに分ける。賭け金を超えた分は、その人にしか権利がない（超えた分は戻る）
 * - 同じ強さの手は、ポットを等分する。割り切れない分は、ボタンの左から数えて先の人
 * - 最後の1人になったら、手札を見せずにポットをもらう。ショーダウンまで残った人の手札は、全員に見せる
 * - ハンドのあとは、全員（CPU も）が「次へ」を押してから、次のハンドを配る（オンラインでは時間切れで進む）
 *
 * 細かい所は、次のように決めた
 * - 最初のボタンは、シードから決める。以降は、チップのある人の次の席へ回る
 * - ハンドのあと、チップがなくなった人は脱落する（席は残り、観戦する）。人が全員脱落したら、そこで終わる
 * - オールインの上げ幅が最低の上げ幅に届かなくても、そのままベットとして受ける。ほかの人は、コールかフォールドを選ぶ（再び上げてもよい）
 * - 相手がみんなオールインで、自分が合わせ終わっているときは、ベットを求めず、場を全部開く
 * - 時間切れ（timeout）は、そのとき操作していなかった人の席を記録する（CPU かどうかで再現がずれないように）。ベットなら、チェックできればチェック、なければフォールド
 * - 操作の時刻（at）はオンライン対戦のサーバーが付ける。ローカル対戦では null（時間切れなし）
 *
 * パイナップル（options.holeCards が 3）：手札を3枚配り、フロップが開いたら、賭けの前に全員が1枚ずつ捨てる（phase 'discard'。同時に選ぶ。
 * オールインの人も捨てる）。捨てた札は、記録（commands）のほかには残さず、だれのビューにもログにも出さない。時間切れは、フロップで強い2枚を残す
 *
 * 勝ち残り戦（options.knockout：参加料が上がる間隔のハンド数。3・5・10。指定がなければ、ハンド数を決めた対戦）
 * - ハンド数の上限がなく、1人だけがチップを持つまで続ける（人が全員脱落したら、そこで終わる）
 * - ブラインドは決めた間隔で上がり、100/200 より先も上がり続ける
 *
 * 変わった遊び方（options。別々に選べる。指定のない保存と部屋は、今までの決まり）
 * - holeCards: 4：手札を4枚配り、手札からちょうど2枚と場の3枚で役を作る（上限なしのまま）
 * - shortDeck: true：2〜5を除いた36枚。フラッシュがフルハウスより強く、A-6-7-8-9 もストレート
 *
 * 「何がわかるか」（CPU とヒントの手がかり。全員に見えるものだけ）
 * - stats：席ごとのこれまでの動き（参加率・上げる率・フォールドの率など）。強い CPU が、相手の癖を読むのに使う
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { deckFor, evaluateHand, bestHandCards, describeHand, categoryName, keepPair } from './hand.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const START_CHIPS = 1000;
export const HANDS_CHOICES = [10, 20, 30];
export const DEFAULT_HANDS = 20;
// ブラインド（スモール・ビッグ）。HANDS_PER_LEVEL ハンドごとに1つ上がる
export const BLIND_LEVELS = [[10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200]];
export const HANDS_PER_LEVEL = 5;
// 勝ち残り戦：上がる間隔の選択肢と、その先の段階（終わらないことがないように、大きくしていく）
export const KNOCKOUT_CHOICES = [3, 5, 10];
export const KNOCKOUT_LEVELS = [...BLIND_LEVELS, [150, 300], [200, 400], [300, 600], [500, 1000], [1000, 2000], [2000, 4000], [3000, 6000]];
// オンライン対戦の持ち時間（ミリ秒）：ベットの1手、ハンドのあとの「次へ」
export const TURN_MS = 30000;
export const READY_MS = 12000;
export const STREETS = ['preflop', 'flop', 'turn', 'river'];
const MAX_LOGS = 400;
const MAX_EVENTS = 160;
// 操作の種類ごとに、記録する項目。at は、サーバーが受けた時刻（ローカル対戦では null）
export const COMMAND_FIELDS = {
    fold: ['at'], check: ['at'], call: ['at'], raise: ['amount', 'at'], discard: ['card', 'at'], allin: ['at'], ready: ['at'], timeout: ['seats', 'at']
};
// 参加者が送れる操作（timeout は、時間が来たときに進行の側が足す）
export const PLAYER_COMMANDS = ['fold', 'check', 'call', 'raise', 'allin', 'ready', 'discard'];

// 操作した場面の印（配りの番号・場の札の枚数・今の賭け金の額）。オンラインで、遅れて届いた操作が次の場面に当たらないように使う
export const sceneOf = ({ handNo, board, currentBet }) => `${handNo}:${board.length}:${currentBet}`;

// 遊び方の名前（ふつうは空）。画面と記録で使う
export const variantText = ({ holeCards, shortDeck }) => [holeCards === 4 ? '手札4枚' : '', holeCards === 3 ? 'パイナップル' : '', shortDeck ? '短い山札' : ''].filter(Boolean).join('・');
// options や view から、役の決まりを作る
export const handRules = ({ holeCards, shortDeck }) => ({ omaha: holeCards === 4, short: !!shortDeck, ...(holeCards === 3 ? { pineapple: true } : {}) });
export const normalizeHands = (value) => (HANDS_CHOICES.includes(Number(value)) ? Number(value) : DEFAULT_HANDS);
// knockout：勝ち残り戦の上がる間隔（なければ、ハンド数を決めた対戦）
export const blindsFor = (handNo, knockout) => {
    const levels = knockout ? KNOCKOUT_LEVELS : BLIND_LEVELS;
    return levels[Math.min(levels.length - 1, Math.floor((Math.max(1, handNo) - 1) / (knockout || HANDS_PER_LEVEL)))];
};
export const STREET_NAMES = { preflop: 'プリフロップ', flop: 'フロップ', turn: 'ターン', river: 'リバー' };

// ハンドの結果を、勝ち取った分と、返す分に分ける（表示と記録用。チップの動きは payouts のまま）
// 返す分は、いちばん多く出した人の、2番目に多い人を超えた分。受ける人がいないので、勝ちに数えない
export function splitResult(result, players) {
    const [top, second] = [...players].sort((a, b) => b.total - a.total);
    const extra = top.total - (second?.total ?? 0);
    const last = result.pots.at(-1);
    const refunded = !result.uncontested && result.pots.length > 1 && extra > 0
        && last.amount === extra && last.winners.length === 1 && last.winners[0] === top.id;
    const refund = refunded ? { seat: top.id, amount: extra } : null;
    const pots = refunded ? result.pots.slice(0, -1) : result.pots;
    return {
        pots,
        refund,
        winners: [...new Set(pots.flatMap(pot => pot.winners))],
        won: result.payouts.map((amount, seat) => (seat === refund?.seat ? amount - refund.amount : amount))
    };
}

// 対戦の終わりの説明。決めたハンド数より早く終わったときは、そのわけを出す
export function endNote({ handNo, maxHands, players, you }) {
    const knockout = !maxHands; // 勝ち残り戦は、ハンド数の上限がない
    if (!knockout && handNo >= maxHands) return `${handNo}ハンドを戦って、チップがいちばん多い人の勝ちです`;
    const alive = players.filter(p => p.chips > 0).length;
    const reason = you !== null && players[you].chips <= 0 ? 'あなたのチップがなくなったので'
        : alive <= 1 ? 'チップが残っているのが1人になったので' : '人の参加者のチップがなくなったので';
    if (knockout && alive <= 1) return `${handNo}ハンドを戦って、勝ち残った人の勝ちです`;
    return `${reason}、ここで終わりです（${knockout ? `第${handNo}ハンド` : `${handNo}/${maxHands}ハンド`}）`;
}

export default class Game {
    // players: [{ name, isCPU, human? }]、options: { seed, hands, chips, turnMs, readyMs, startAt, cpuLevel, holeCards, shortDeck }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const positive = (value, fallback) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback);
        this.options = {
            seed,
            hands: normalizeHands(options.hands),
            chips: positive(options.chips, START_CHIPS),
            turnMs: positive(options.turnMs, null),
            readyMs: positive(options.readyMs, READY_MS),
            startAt: Number.isFinite(options.startAt) ? options.startAt : null
        };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        // ふつうの遊び方の保存は、今までと同じ形にする
        if (options.holeCards === 4 || options.holeCards === 3) this.options.holeCards = options.holeCards;
        if (options.shortDeck === true) this.options.shortDeck = true;
        if (KNOCKOUT_CHOICES.includes(options.knockout)) this.options.knockout = options.knockout;
        this.rules = handRules(this.options);
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, human: p.human ?? !p.isCPU,
            chips: this.options.chips, hole: [], bet: 0, total: 0, folded: false, allIn: false, out: false, ready: false,
            last: null, shown: null, won: 0, voluntary: false, aggressive: false
        }));
        this.stats = this.players.map(() => ({ hands: 0, vpip: 0, pfr: 0, aggr: 0, passive: 0, faced: 0, foldedToBet: 0 }));
        this.handNo = 0;
        this.dealer = -1;
        this.phase = 'bet';          // bet：ベット / showdown：ハンドの結果（次へを待つ）/ end：終わり
        this.street = 'preflop';
        this.board = [];
        this.deck = [];
        this.blinds = { sb: 0, bb: 0 };
        this.blindSeats = { sb: null, bb: null };
        this.turn = null;            // 動く人
        this.currentBet = 0;         // この回の、いちばん高い賭け金
        this.minRaise = 0;           // 次に上げるときの、最低の上げ幅
        this.needAct = [];           // まだ返事が要る人（上げられたら、ほかの全員がまた入る）
        this.result = null;          // ハンドの結果（phase が showdown のあいだ）
        this.final = false;          // このハンドが最後か
        this.winners = [];
        this.deadline = null;        // 時間切れの時刻（サーバーが受けた時刻から決める）
        this.clock = this.options.startAt;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        if (variantText(this.options)) this.log(`遊び方：${variantText(this.options)}`);
        this.startHand();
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
        const minTo = Math.min(Math.max(this.currentBet + this.minRaise, this.blinds.bb), maxTo);
        return { toCall: this.toCall(seat), maxTo, minTo, canRaise: maxTo > this.currentBet, canCheck: p.bet >= this.currentBet };
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'bet') return this.turn === null ? [] : [this.turn];
        if (this.phase === 'showdown') return this.players.filter(p => !p.out && !p.ready).map(p => p.id);
        if (this.phase === 'discard') return this.players.filter(p => !p.folded && p.hole.length === 3).map(p => p.id);
        return [];
    }

    // 今操作が必要な人のうち、人（CPU でない席）。時間切れで代わりに動く席
    waitingHumans() {
        return this.actors().filter(id => !this.players[id].isCPU);
    }

    // 手札を残している人（フォールドも脱落もしていない）
    contenders() {
        return this.players.filter(p => !p.folded);
    }

    // ボタンから見た、席の位置（0＝ボタン、1＝スモール…）。ボタンのいない（脱落した）席は飛ばして数える
    positionOf(seat) {
        const alive = this.players.filter(p => !p.out || p.id === seat).map(p => p.id);
        const start = alive.indexOf(this.dealer);
        const at = alive.indexOf(seat);
        return start < 0 || at < 0 ? 0 : (at - start + alive.length) % alive.length;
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
        const handler = { fold: this.fold, check: this.check, call: this.call, raise: this.raise, allin: this.allin, ready: this.ready, discard: this.discard, timeout: this.timeout }[command.type];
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
        if (maxTo <= this.currentBet) this.doCall(seat);
        else this.doRaise(seat, maxTo);
        return true;
    }

    // { type: 'ready' }：ハンドの結果を見終わった。全員がそろうと、次のハンドを配る
    ready(seat) {
        if (this.phase !== 'showdown') return this.fail('今は次へ進めません');
        const p = this.players[seat];
        if (p.out) return this.fail('脱落しています');
        if (p.ready) return this.fail('もう押しています');
        this.markReady(seat, false);
        return true;
    }

    // { type: 'discard', card }：パイナップルで、手札3枚から1枚を捨てる
    discard(seat, { card }) {
        if (this.phase !== 'discard') return this.fail('今は捨てられません');
        const p = this.players[seat];
        if (p.folded || p.hole.length !== 3) return this.fail('捨てる札はありません');
        if (!p.hole.includes(card)) return this.fail('手札にない札です');
        this.doDiscard(seat, card, false);
        return true;
    }

    doDiscard(seat, card, timeout) {
        const p = this.players[seat];
        p.hole = p.hole.filter(c => c !== card);
        this.log(`${p.name}：1枚捨てた${timeout ? '（時間切れ）' : ''}`);
        // 全員が捨てたら、フロップの賭けを始める（どの札かは、出来事にも入れない）
        let first = null;
        const done = this.actors().length === 0;
        if (done) {
            this.phase = 'bet';
            this.needAct = this.players.map(q => !q.folded && !q.allIn);
            this.settleNeeds();
            first = this.nextActor(this.dealer);
            this.turn = first;
            this.arm();
        }
        this.emit({ type: 'discard', seat, timeout });
        if (done && first === null) this.endStreet(); // 全員オールイン：場を開ききる
    }

    // { type: 'timeout', seats }：時間切れ。操作していなかった seats の代わりに動く
    timeout(_, { seats }) {
        if (!['bet', 'showdown', 'discard'].includes(this.phase)) return this.fail('今は待っていません');
        if (!Array.isArray(seats) || seats.length === 0) return this.fail('操作を待っている人がいません');
        const waiting = this.actors();
        if (new Set(seats).size !== seats.length || seats.some(s => !waiting.includes(s))) return this.fail('操作を待っている人ではありません');
        if (this.phase === 'bet') {
            if (this.toCall(this.turn) > 0) this.doFold(this.turn, true);
            else this.doCheck(this.turn, true);
        } else if (this.phase === 'discard') {
            seats.forEach(seat => {
                const { hole } = this.players[seat];
                const kept = keepPair(hole, this.board.slice(0, 3), this.rules);
                this.doDiscard(seat, hole.find(c => !kept.includes(c)), true);
            });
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
            else this.startHand();
        }
    }

    // ---- ベットの動き ----

    put(seat, amount) {
        const p = this.players[seat];
        const add = Math.min(amount, p.chips);
        p.chips -= add;
        p.bet += add;
        p.total += add;
        if (p.chips === 0) p.allIn = true;
        return add;
    }

    // 動きを記録に残す（相手の癖を読む手がかり）
    track(seat, kind, faced) {
        const p = this.players[seat];
        const s = this.stats[seat];
        if (kind === 'raise' || kind === 'bet') p.aggressive = true;
        if (this.street === 'preflop') {
            if ((kind === 'call' || kind === 'raise' || kind === 'bet') && !p.voluntary) {
                p.voluntary = true;
                s.vpip++;
            }
            if (kind === 'raise' || kind === 'bet') s.pfr++;
        } else {
            if (kind === 'raise' || kind === 'bet') s.aggr++;
            else if (kind === 'call') s.passive++;
            if (faced) {
                s.faced++;
                if (kind === 'fold') s.foldedToBet++;
            }
        }
    }

    doFold(seat, timeout = false) {
        const p = this.players[seat];
        this.track(seat, 'fold', this.toCall(seat) > 0);
        p.folded = true;
        this.needAct[seat] = false;
        p.last = { kind: 'fold' };
        this.log(`${p.name}：フォールド${timeout ? '（時間切れ）' : ''}`);
        this.emit({ type: 'action', seat, kind: 'fold', add: 0, timeout });
        this.afterAction(seat);
    }

    doCheck(seat, timeout = false) {
        const p = this.players[seat];
        this.track(seat, 'check', false);
        this.needAct[seat] = false;
        p.last = { kind: 'check' };
        this.log(`${p.name}：チェック${timeout ? '（時間切れ）' : ''}`);
        this.emit({ type: 'action', seat, kind: 'check', add: 0, timeout });
        this.afterAction(seat);
    }

    doCall(seat) {
        const p = this.players[seat];
        this.track(seat, 'call', true);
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
        this.track(seat, kind, this.toCall(seat) > 0);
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

    // 動いたあと：最後の1人か、回が終わったか、次の人か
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
            return this.endStreet();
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

    // 回の終わり：賭け金をポットに集め、次の場のカードを開く（最後ならショーダウン）
    endStreet() {
        this.players.forEach(p => {
            p.bet = 0;
            if (!p.folded && p.last?.kind !== 'fold') p.last = p.allIn ? p.last : null;
        });
        this.currentBet = 0;
        this.minRaise = this.blinds.bb;
        if (this.street === 'river') return this.showdown();
        const next = STREETS[STREETS.indexOf(this.street) + 1];
        const cards = this.deck.splice(0, next === 'flop' ? 3 : 1);
        this.street = next;
        this.board.push(...cards);
        this.log(`${STREET_NAMES[next]}：${cards.join(' ')}`);
        if (next === 'flop' && this.options.holeCards === 3) {
            // パイナップル：賭けの前に、残っている全員が1枚捨てる
            this.phase = 'discard';
            this.turn = null;
            this.needAct = [];
            this.arm();
            this.emit({ type: 'street', street: next, cards: [...cards] });
            return undefined;
        }
        this.needAct = this.players.map(p => !p.folded && !p.allIn);
        this.settleNeeds();
        const first = this.nextActor(this.dealer);
        this.turn = first;
        this.arm();
        this.emit({ type: 'street', street: next, cards: [...cards] });
        if (first === null) return this.endStreet(); // 全員オールイン：場を開ききる
        return undefined;
    }

    // ---- ハンドの始まりと終わり ----

    startHand() {
        this.handNo++;
        const [sb, bb] = blindsFor(this.handNo, this.options.knockout);
        this.blinds = { sb, bb };
        this.players.forEach(p => {
            if (p.chips <= 0) p.out = true;
            Object.assign(p, { hole: [], bet: 0, total: 0, folded: p.out, allIn: false, ready: false, last: null, shown: null, won: 0, voluntary: false, aggressive: false });
        });
        const alive = this.players.filter(p => !p.out).map(p => p.id);
        const after = (seat, step = 1) => {
            let at = seat;
            for (let i = 0; i < step; i++) {
                do at = (at + 1) % this.players.length; while (this.players[at].out);
            }
            return at;
        };
        this.dealer = this.dealer < 0 ? alive[Math.floor(this.random() * alive.length)] : after(this.dealer);
        this.deck = shuffle([...deckFor(this.rules)], this.random);
        this.board = [];
        this.street = 'preflop';
        this.result = null;
        this.phase = 'bet';
        let seat = this.dealer;
        const order = alive.map(() => (seat = after(seat)));
        for (let round = 0; round < (this.options.holeCards ?? 2); round++) order.forEach(id => this.players[id].hole.push(this.deck.pop()));
        const headsUp = alive.length === 2;
        const sbSeat = headsUp ? this.dealer : after(this.dealer);
        const bbSeat = after(sbSeat);
        this.blindSeats = { sb: sbSeat, bb: bbSeat };
        this.put(sbSeat, sb);
        this.put(bbSeat, bb);
        this.players[sbSeat].last = { kind: 'blind', add: this.players[sbSeat].bet };
        this.players[bbSeat].last = { kind: 'blind', add: this.players[bbSeat].bet };
        this.currentBet = Math.max(this.players[sbSeat].bet, this.players[bbSeat].bet);
        this.minRaise = bb;
        this.needAct = this.players.map(p => !p.folded && !p.allIn);
        alive.forEach(id => { this.stats[id].hands++; });
        this.log(`第${this.handNo}ハンド（ブラインド ${sb}/${bb}）　ボタンは${this.players[this.dealer].name}`);
        this.settleNeeds();
        const first = this.nextActor(bbSeat);
        this.turn = first;
        this.arm();
        this.emit({ type: 'deal', dealer: this.dealer, sb: sbSeat, bb: bbSeat });
        if (first === null) this.endStreet(); // ブラインドで全員オールイン
    }

    // 最後の1人になった：手札を見せずに、ポットをもらう
    finishUncontested(winner) {
        const pot = this.potTotal();
        const payouts = this.players.map(p => (p.id === winner ? pot : 0));
        const returned = this.players[winner].total;
        this.log(`${this.players[winner].name}が、ほかの全員がフォールドして ${pot} をもらう`);
        this.result = {
            uncontested: true,
            pots: [{ amount: pot, eligible: [winner], winners: [winner] }],
            payouts,
            hands: this.players.map(() => null),
            winners: [winner],
            gain: pot - returned
        };
        this.finishHand();
    }

    // ショーダウン：残った人の手札を見せ、サイドポットごとに勝者を決める
    showdown() {
        const contenders = this.contenders();
        const scores = {};
        const hands = this.players.map(() => null);
        contenders.forEach(p => {
            const score = evaluateHand(p.hole, this.board, this.rules);
            scores[p.id] = score;
            p.shown = [...p.hole];
            hands[p.id] = { score, name: describeHand(score), category: categoryName(score), cards: bestHandCards(p.hole, this.board, this.rules) };
        });
        const pots = this.buildPots();
        const payouts = this.players.map(() => 0);
        const order = this.players.map((_, i) => (this.dealer + 1 + i) % this.players.length);
        pots.forEach(pot => {
            const best = Math.max(...pot.eligible.map(id => scores[id]));
            pot.winners = pot.eligible.filter(id => scores[id] === best);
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
        this.result = { uncontested: false, pots, payouts, hands, winners };
        const split = splitResult(this.result, this.players);
        split.pots.forEach((pot, i) => {
            const names = pot.winners.map(id => `${this.players[id].name}（${hands[id].name}）`).join('・');
            this.log(`${split.pots.length > 1 ? (i === 0 ? 'メインポット' : `サイドポット${i}`) : 'ポット'} ${pot.amount}：${names}${pot.winners.length > 1 ? 'で分ける' : 'の勝ち'}`);
        });
        if (split.refund) this.log(`${this.players[split.refund.seat].name}に ${split.refund.amount} を返す（受ける人のいない分）`);
        this.finishHand();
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

    finishHand() {
        this.players.forEach(p => {
            p.chips += this.result.payouts[p.id];
            p.won = this.result.payouts[p.id] - p.total;
        });
        this.players.forEach(p => { if (p.chips <= 0) p.out = true; });
        const alive = this.players.filter(p => !p.out);
        const humanAlive = this.players.some(p => p.human && !p.out);
        const hadHuman = this.players.some(p => p.human);
        this.final = (!this.options.knockout && this.handNo >= this.options.hands) || alive.length <= 1 || (hadHuman && !humanAlive);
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
        const ms = this.phase === 'bet' || this.phase === 'discard' ? this.options.turnMs : this.phase === 'showdown' ? this.options.readyMs : null;
        this.deadline = ms && this.clock !== null && this.clock !== undefined ? this.clock + ms : null;
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）。伏せた手札と山札は入れない
    publicState() {
        const showdown = this.phase === 'showdown' || this.phase === 'end';
        return {
            ...(this.options.holeCards ? { holeCards: this.options.holeCards } : {}),
            ...(this.options.shortDeck ? { shortDeck: true } : {}),
            phase: this.phase,
            handNo: this.handNo,
            ...(this.options.knockout ? { knockout: this.options.knockout } : {}),
            maxHands: this.options.knockout ? null : this.options.hands,
            final: this.final,
            blinds: { ...this.blinds },
            blindSeats: { ...this.blindSeats },
            dealer: this.dealer,
            street: this.street,
            board: [...this.board],
            pot: this.potTotal(),
            turn: this.turn,
            currentBet: this.currentBet,
            minRaise: this.minRaise,
            turnMs: this.options.turnMs,
            deadline: this.deadline,
            result: showdown && this.result ? structuredClone(this.result) : null,
            winners: [...this.winners],
            stats: this.stats.map(s => ({ ...s })),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, chips: p.chips, bet: p.bet, total: p.total, folded: p.folded, allIn: p.allIn,
                out: p.out, ready: p.ready, last: p.last ? { ...p.last } : null, won: p.won,
                ...(this.options.holeCards === 3 ? { cards: p.hole.length } : {}), // 持っている枚数（中身は入れない）
                inHand: !p.folded && !p.out, shown: p.shown ? [...p.shown] : null, voluntary: p.voluntary, aggressive: p.aggressive
            }))
        };
    }

    // イベントには全員の手札を付けておき、ビューを作るときに本人の分だけを残す（game-view.js）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, hands: this.players.map(p => [...p.hole]), state: this.publicState() });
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
