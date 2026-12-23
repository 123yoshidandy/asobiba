/**
 * ルーレット（ヨーロピアン・0〜36の37マス）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（玉の出る目はシードの乱数から決まる）
 *
 * チップは、ゲームの中だけの持ち点。お金ではなく、換金もできない
 *
 * ルール
 * - 1〜5人の席が、同じ円盤に賭ける（席どうしは勝負しない。持ち点の多さを競う）。全員が同時にベットする
 * - 初期の持ち点は 1000。ラウンドの初めに、盤の好きなところにチップを置く（1か所 5 から。持ち点まで。置かなくてもよい）
 * - 全員がベットしたら玉を回して、出た目で払う。0 は、数字の賭け（ストレート・スプリット・ストリート・コーナー・ライン）にだけ当たる
 *   赤黒・偶奇・ハイロー・ダズン・コラムは、0 が出ると外れ（標準のゼロの扱い。返金はしない）
 * - 賭けの種類と払い（払い戻し＝賭け金を含む倍率。当たった賭け金の何倍が戻るか）
 *   ストレート：1つの数字 36倍 / スプリット：隣り合う2つ 18倍 / ストリート：横3つ 12倍 / コーナー：4つ（四角）9倍
 *   ライン：横に並ぶ2つのストリート（6つ）6倍 / コラム：縦の12個 3倍 / ダズン：1〜12・13〜24・25〜36 の12個 3倍
 *   赤/黒・偶数/奇数・ハイ（19〜36）/ロー（1〜18）：18個 2倍
 *   盤は、横3つが1行（1・2・3 / 4・5・6 / …）で、縦に12行並ぶ。0 は、いちばん上
 * - モードは2つ。「対戦」：決めたラウンド数（10・20・30）を終えるか、全員が持ち点を使い切ったら終わり。持ち点がいちばん多い人が勝ち（同点は同じ順位）
 *   一人だけの席なら、初めより増えていれば勝ち
 *   「遊び放題」（1人用）：持ち点が尽きるか、自分でやめるまで続く。出た目の履歴と偏りを見られる
 * - 持ち点が 5 に満たなくなった席は、賭けられないので休む
 *
 * 時間（オンライン対戦）：ベット・次へ、には時間があり、切れたら自動で進む
 *   ベットは前回と同じ賭け（持ち点に収まる分だけ）、次へは、そのまま進める。サーバーが付けた t（始まりからの経過ミリ秒）を記録して再現する
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 5;
export const START_CHIPS = 1000;
export const MIN_BET = 5;                 // 1か所に置ける最小の額（チップの単位）
export const CHIP_VALUES = [5, 10, 50, 100, 500];
export const ROUND_COUNTS = [10, 20, 30];
export const MODES = ['versus', 'free'];
export const MAX_BETS = 100;              // 1回に置ける、別々の賭けの数
export const MAX_FREE_ROUNDS = 100000;
// 時間（ミリ秒）。オンライン対戦のサーバーだけが使う
export const TIME_LIMITS = { bet: 60000, result: 20000 };
const MAX_LOGS = 200;
const MAX_EVENTS = 80;
const HISTORY_SHOWN = 100;

// 円盤の目の並び（時計回り。0 から）
export const POCKETS = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const REDS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
export const colorOf = (n) => (n === 0 ? 'green' : REDS.includes(n) ? 'red' : 'black');
export const COLOR_TEXT = { green: '緑', red: '赤', black: '黒' };

// 操作の種類ごとに、記録する項目（timeup はサーバーだけが記録する）
export const COMMAND_FIELDS = { bet: ['bets'], next: [], quit: [], timeup: [] };
export const CLIENT_COMMANDS = ['bet', 'next', 'quit'];

// ---- 賭けの種類 ----
// 賭けは、場所を表すキーの文字列で書く
//   n:17（ストレート）・s:1-2（スプリット。小さい数-大きい数）・t:4（ストリート。行の最初の数）・c:1（コーナー。左上の数）・l:1（ライン。上の行の最初の数）
//   col:1〜3（コラム）・doz:1〜3（ダズン）・red・black・even・odd・low・high

const NUM = /^(0|[1-9]\d?)$/;
const range = (from, count) => Array.from({ length: count }, (_, i) => from + i);
const FIXED = {
    red: () => REDS,
    black: () => range(1, 36).filter(n => !REDS.includes(n)),
    even: () => range(1, 36).filter(n => n % 2 === 0),
    odd: () => range(1, 36).filter(n => n % 2 === 1),
    low: () => range(1, 18),
    high: () => range(19, 18)
};
export const FIXED_KEYS = Object.keys(FIXED);

// キーが指す数字の一覧（小さい順）。正しくないキーは null
export function betNumbers(key) {
    if (typeof key !== 'string') return null;
    if (Object.hasOwn(FIXED, key)) return [...FIXED[key]()];
    const [kind, rest] = key.split(':');
    if (rest === undefined) return null;
    const parts = rest.split('-');
    if (!parts.every(part => NUM.test(part))) return null;
    const [a, b] = parts.map(Number);
    switch (kind) {
    case 'n': return parts.length === 1 && a <= 36 ? [a] : null;
    case 's': {
        if (parts.length !== 2 || a >= b || b > 36) return null;
        const ok = a === 0 ? b <= 3 : b === a + 3 || (b === a + 1 && a % 3 !== 0);
        return ok ? [a, b] : null;
    }
    case 't': return parts.length === 1 && a >= 1 && a <= 34 && a % 3 === 1 ? [a, a + 1, a + 2] : null;
    case 'c': return parts.length === 1 && a >= 1 && a <= 32 && a % 3 !== 0 ? [a, a + 1, a + 3, a + 4] : null;
    case 'l': return parts.length === 1 && a >= 1 && a <= 31 && a % 3 === 1 ? range(a, 6) : null;
    case 'col': return parts.length === 1 && a >= 1 && a <= 3 ? range(1, 36).filter(n => n % 3 === a % 3) : null;
    case 'doz': return parts.length === 1 && a >= 1 && a <= 3 ? range((a - 1) * 12 + 1, 12) : null;
    default: return null;
    }
}

export const isBetKey = (key) => betNumbers(key) !== null;
// 払い戻しの倍率（賭け金を含む）。36 ÷ 数字の数
export const betMultiplier = (key) => 36 / betNumbers(key).length;

export const FIXED_NAMES = { red: '赤', black: '黒', even: '偶数', odd: '奇数', low: 'ロー（1〜18）', high: 'ハイ（19〜36）' };
export function betKind(key) {
    if (Object.hasOwn(FIXED, key)) return 'even-money';
    return { n: 'straight', s: 'split', t: 'street', c: 'corner', l: 'line', col: 'column', doz: 'dozen' }[key.split(':')[0]];
}
export const KIND_NAMES = { straight: 'ストレート', split: 'スプリット', street: 'ストリート', corner: 'コーナー', line: 'ライン', column: 'コラム', dozen: 'ダズン', 'even-money': '外側' };

// 賭けの名前（ログと、賭けの一覧に使う）
export function betName(key) {
    if (Object.hasOwn(FIXED_NAMES, key)) return FIXED_NAMES[key];
    const nums = betNumbers(key);
    const [kind, rest] = key.split(':');
    switch (kind) {
    case 'n': return `ストレート ${rest}`;
    case 's': return `スプリット ${nums.join('・')}`;
    case 't': return `ストリート ${nums[0]}〜${nums[2]}`;
    case 'c': return `コーナー ${nums.join('・')}`;
    case 'l': return `ライン ${nums[0]}〜${nums[5]}`;
    case 'col': return `コラム ${'123'[rest - 1]}（${nums.slice(0, 2).join('・')}…）`;
    default: return `ダズン ${rest}（${nums[0]}〜${nums[11]}）`;
    }
}

export const isUnit = (amount) => Number.isInteger(amount) && amount >= MIN_BET && amount % MIN_BET === 0 && amount <= 1e9;
export const totalOf = (bets) => bets.reduce((sum, b) => sum + b.amount, 0);

// 賭けの一覧を、同じ場所をまとめた形にする。正しくなければ null と理由
export function cleanBets(bets, chips) {
    if (!Array.isArray(bets)) return { error: '賭けの形が正しくありません' };
    if (bets.length > MAX_BETS * 4) return { error: '賭けが多すぎます' };
    const sums = new Map();
    for (const bet of bets) {
        if (!bet || typeof bet !== 'object' || !isBetKey(bet.key)) return { error: '賭ける場所が正しくありません' };
        if (!isUnit(bet.amount)) return { error: `ひとつの賭けは ${MIN_BET} の倍数です` };
        sums.set(bet.key, (sums.get(bet.key) ?? 0) + bet.amount);
    }
    if (sums.size > MAX_BETS) return { error: '賭ける場所が多すぎます' };
    const list = [...sums].map(([key, amount]) => ({ key, amount }));
    if (totalOf(list) > chips) return { error: '持ち点が足りません' };
    return { bets: list };
}

// 前回の賭けを、持ち点に収まる分だけ（先に置いたものから）にする
export function fitBets(bets, chips) {
    const out = [];
    let left = chips;
    for (const { key, amount } of bets) {
        const take = Math.min(amount, Math.floor(left / MIN_BET) * MIN_BET);
        if (take < MIN_BET) break;
        out.push({ key, amount: take });
        left -= take;
    }
    return out;
}

const clampInt = (value, fallback, min, max) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);

export default class Game {
    // players: [{ name, isCPU, human? }]、options: { seed, mode, rounds, level, startChips }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const mode = options.mode === 'free' ? 'free' : 'versus';
        if (mode === 'free' && players.length !== 1) throw new Error('遊び放題は1人用です');
        this.options = {
            seed, mode,
            rounds: mode === 'free' ? 0 : clampInt(options.rounds, 20, 1, 1000000), // 0 は回数の決まりなし
            startChips: clampInt(options.startChips, START_CHIPS, MIN_BET, 1e12)
        };
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            human: p.human ?? !p.isCPU,      // 最初から人間の席（途中で CPU に替わっても変わらない。終わり方の判定に使う）
            chips: this.options.startChips, status: 'seated', // seated：遊んでいる / broke：持ち点がなくなった
            bets: [], betPlaced: false, ready: false, lastBets: [], net: 0, payout: 0
        }));
        this.phase = 'bet';          // bet：ベット / result：玉の結果 / end：終わり
        this.round = 0;
        this.clock = 0;              // 最後に受け付けた操作の時刻（始まりからのミリ秒。サーバーが付ける）
        this.phaseSince = 0;         // いまの段階が始まった時刻
        this.history = [];           // 出た目（古い順）
        this.counts = Array(37).fill(0);
        this.lastNumber = null;      // 直前の目（結果が出るまで null）
        this.winners = [];
        this.result = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.wagered = this.players.map(() => 0); // 席ごとの賭けた合計（強さを測るためで、保存しない）
        this.quiet = false;          // true なら、演出用のイベントとログを作らない（CPU 同士の多数回の試合用）
        this.startRound();
    }

    isOver() {
        return this.phase === 'end';
    }

    get free() {
        return this.options.mode === 'free';
    }

    seatsInGame() {
        return this.players.filter(p => p.status === 'seated');
    }

    // seat が今できること。bet：{ min, max }（置ける額の範囲）か null
    legalFor(seat) {
        const none = { bet: null, next: false, quit: false };
        const player = this.players[seat];
        if (!player || this.phase === 'end') return none;
        const quit = this.free;
        if (player.status !== 'seated') return { ...none, quit };
        if (this.phase === 'bet') return { ...none, quit, bet: player.betPlaced ? null : { min: MIN_BET, max: Math.floor(player.chips / MIN_BET) * MIN_BET } };
        return { ...none, quit, next: !player.ready };
    }

    // 今、その席の操作が必要か（ベット前・次へを押す前）。やめるは数えない
    needsAction(seat) {
        const legal = this.legalFor(seat);
        return legal.bet !== null || legal.next;
    }

    // 今操作が必要な席
    actors() {
        return this.players.filter(p => this.needsAction(p.id)).map(p => p.id);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    // t：サーバーが付ける、始まりからの経過ミリ秒（段階が始まった時刻に使う）
    applyCommand(playerId, command, t) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const before = this.clock;
        if (Number.isFinite(t)) this.clock = Math.max(this.clock, t);
        let ok;
        if (command.type === 'timeup') {
            ok = playerId === null ? this.timeup() : this.fail('今はその操作はできません');
        } else if (!this.players[playerId]) {
            ok = this.fail('参加していません');
        } else {
            const handler = { bet: this.bet, next: this.next, quit: this.quit }[command.type];
            ok = handler.call(this, playerId, command);
        }
        if (!ok) {
            this.clock = before;
            return false;
        }
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        // 賭けは、種類と額だけを記録する
        if (command.type === 'bet') recorded.bets = command.bets.map(({ key, amount }) => ({ key, amount }));
        const entry = { playerId, command: recorded };
        if (Number.isFinite(t)) entry.t = t;
        this.commands.push(entry);
        return true;
    }

    // { type: 'bet', bets: [{ key, amount }] }：盤にチップを置いて、賭けを決める（空なら見送り）
    bet(seat, { bets }) {
        const player = this.players[seat];
        if (this.phase !== 'bet') return this.fail('今はベットできません');
        if (player.status !== 'seated') return this.fail('持ち点がありません');
        if (player.betPlaced) return this.fail('ベット済みです');
        const cleaned = cleanBets(bets, player.chips);
        if (cleaned.error) return this.fail(cleaned.error);
        this.placeBets(player, cleaned.bets);
        this.checkBets();
        return true;
    }

    // { type: 'next' }：結果を見終わった
    next(seat) {
        const player = this.players[seat];
        if (this.phase !== 'result') return this.fail('今は進められません');
        if (player.status !== 'seated' || player.ready) return this.fail('もう進めています');
        player.ready = true;
        this.checkReady();
        return true;
    }

    // { type: 'quit' }：遊び放題をやめる（そこまでの持ち点で終わる）
    quit() {
        if (!this.free) return this.fail('遊び放題だけの操作です');
        this.endGame();
        return true;
    }

    // 時間切れ：ベットしていない席は前回と同じ賭け（持ち点に収まる分だけ）、次へを押していない席は次へ
    timeup() {
        if (this.phase === 'bet') {
            const waiting = this.seatsInGame().filter(p => !p.betPlaced);
            if (waiting.length === 0) return false;
            waiting.forEach(p => this.placeBets(p, fitBets(p.lastBets, p.chips)));
            this.emit({ type: 'timeup' });
            this.log('時間切れ：ベットしていない席は、前回と同じ賭け');
            this.checkBets();
            return true;
        }
        if (this.phase === 'result') {
            const waiting = this.seatsInGame().filter(p => !p.ready);
            if (waiting.length === 0) return false;
            waiting.forEach(p => { p.ready = true; });
            this.checkReady();
            return true;
        }
        return false;
    }

    // ---- 進行 ----

    startRound() {
        this.round++;
        this.players.forEach(p => {
            p.bets = [];
            p.betPlaced = false;
            p.ready = false;
            p.net = 0;
            p.payout = 0;
        });
        this.lastNumber = this.history.at(-1) ?? null;
        this.phase = 'bet';
        this.phaseSince = this.clock;
        this.emit({ type: 'round', round: this.round });
        this.log(this.options.rounds > 0 ? `ラウンド ${this.round}/${this.options.rounds}` : `${this.round} 回目`);
    }

    placeBets(player, list) {
        const total = totalOf(list);
        player.chips -= total;
        this.wagered[player.id] += total;
        player.bets = list.map(({ key, amount }) => ({ key, amount, hit: null }));
        player.betPlaced = true;
        if (list.length > 0) player.lastBets = list.map(({ key, amount }) => ({ key, amount }));
        this.emit({ type: 'bet', seat: player.id, total, count: list.length });
        this.log(list.length > 0 ? `${player.name}：${list.length}か所に ${total} をベット` : `${player.name}：見送り`);
    }

    // 全員がベットしたら、玉を回す
    checkBets() {
        if (this.seatsInGame().every(p => p.betPlaced)) this.spin();
    }

    // 玉の出る目を決めて、払う。演出のため、玉が回る出来事（spin）と、払いの出来事（settle）を分ける
    spin() {
        const number = Math.floor(this.random() * 37);
        this.phase = 'result';
        this.phaseSince = this.clock;
        // 回している間は、目はまだ履歴に入れない（賭けは全員に見せる）
        this.emit({ type: 'spin', number });
        this.history.push(number);
        this.counts[number]++;
        this.lastNumber = number;
        this.log(`玉は ${number}（${COLOR_TEXT[colorOf(number)]}）`);
        this.players.forEach(p => {
            let back = 0;
            p.bets.forEach(bet => {
                bet.hit = betNumbers(bet.key).includes(number);
                if (bet.hit) back += bet.amount * 36 / betNumbers(bet.key).length;
            });
            p.payout = back;
            p.net = back - totalOf(p.bets);
            p.chips += back;
        });
        this.emit({ type: 'settle', number });
        this.players.forEach(p => {
            if (p.bets.length > 0) this.log(`${p.name}：${p.net >= 0 ? '+' : '−'}${Math.abs(p.net)} → ${p.chips}`);
        });
        this.players.forEach(p => {
            if (p.chips < MIN_BET) p.status = 'broke';
        });
        const humans = this.players.filter(p => p.human);
        const humansOut = humans.length > 0 && humans.every(p => p.status === 'broke');
        const limit = this.free ? MAX_FREE_ROUNDS : this.options.rounds;
        if (this.round >= limit || humansOut || this.seatsInGame().length === 0) return this.endGame();
        this.players.forEach(p => { p.ready = p.status !== 'seated'; });
        // 席が休んでいて、残りの席が全員次へ進めているなら、すぐ進める
        this.checkReady();
    }

    // 全員が次へ進めたら、次のラウンドを始める
    checkReady() {
        if (this.phase === 'result' && this.players.every(p => p.ready)) this.startRound();
    }

    endGame() {
        const start = this.options.startChips;
        this.phase = 'end';
        const top = Math.max(...this.players.map(p => p.chips));
        this.winners = this.players.length === 1
            ? this.players.filter(p => p.chips > start).map(p => p.id)
            : this.players.filter(p => p.chips === top).map(p => p.id);
        this.result = { standings: this.ranking(), winners: [...this.winners] };
        this.emit({ type: 'end', ranking: this.ranking() });
        this.log(this.winners.length > 0 ? `${this.winners.map(id => this.players[id].name).join('と')}の勝ち` : '初めより増えた席はありません');
    }

    // 順位（[{ seat, rank, chips }]、持ち点の多い順。同じ額は同じ順位）
    ranking() {
        const sorted = [...this.players].sort((a, b) => b.chips - a.chips || a.id - b.id);
        return sorted.map(p => ({ seat: p.id, rank: 1 + sorted.filter(q => q.chips > p.chips).length, chips: p.chips }));
    }

    // ---- 道具 ----

    // 全員に見せてよい状態。ベットは、玉が回るまで（ベットの段階のあいだ）は他の席に見せない
    publicState() {
        const hideBets = this.phase === 'bet';
        return {
            phase: this.phase,
            round: this.round,
            rules: { mode: this.options.mode, rounds: this.options.rounds, startChips: this.options.startChips },
            number: this.phase === 'result' || this.phase === 'end' ? this.lastNumber : null, // いま回った目（結果の段階だけ）
            history: this.history.slice(-HISTORY_SHOWN),
            spins: this.history.length,
            counts: [...this.counts],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, chips: p.chips, status: p.status, ready: p.ready,
                betPlaced: p.betPlaced,
                bets: hideBets ? [] : p.bets.map(b => ({ ...b })),
                stake: hideBets ? 0 : totalOf(p.bets),
                payout: p.payout, net: p.net
            }))
        };
    }

    emit(event) {
        if (this.quiet) return;
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        if (this.quiet) return;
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
        commands.forEach(({ playerId, command, t }, index) => {
            if (!game.applyCommand(playerId, command, t)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}

// 出た目の偏りの統計（カウントから）。画面の統計に使う
export function statsOf(counts) {
    const total = counts.reduce((a, b) => a + b, 0);
    const sum = (nums) => nums.reduce((s, n) => s + counts[n], 0);
    return {
        total,
        red: sum(REDS), black: sum(FIXED.black()), zero: counts[0],
        even: sum(FIXED.even()), odd: sum(FIXED.odd()),
        low: sum(FIXED.low()), high: sum(FIXED.high()),
        dozens: [1, 2, 3].map(k => sum(betNumbers(`doz:${k}`))),
        columns: [1, 2, 3].map(k => sum(betNumbers(`col:${k}`)))
    };
}
