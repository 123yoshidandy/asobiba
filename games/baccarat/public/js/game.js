/**
 * バカラ（プントバンコ）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（シューの並びはシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'7D'・'TH'・'KC'）。T は10。スートは S♠・H♥・D♦・C♣
 * 席は 0 から。配る・引く・勝ち負けは、ディーラー（サーバー＝このクラス）が決まりどおりに進める。席に選ぶ手はない
 *
 * ルール
 * - 1〜5人の席が、同じ卓で賭ける。卓には「プレイヤー」と「バンカー」の2つの手があり、合計が 9 に近いほうが勝つ
 * - 札の数え方：A は 1、2〜9 はその数、10・J・Q・K は 0。合計の1の位が、その手の点（15 なら 5）
 * - 賭け先（ラウンドの初めに、全員が同時に賭ける。複数の賭け先に分けてもよい）
 *   - プレイヤー：プレイヤーの勝ちに1倍（賭け金と同じだけ増える）
 *   - バンカー：バンカーの勝ちに1倍。ただし5%のコミッションを引く（95 の払いで、10 なら 9）。
 *     設定で「ノーコミッション」にすると、コミッションはなく、バンカーが 6 で勝ったときだけ半額（0.5倍）
 *   - タイ：引き分け（同じ点）に8倍。タイのとき、プレイヤー・バンカーへの賭けは、賭け金が戻る
 *   - プレイヤーペア・バンカーペア（任意）：その手の最初の2枚が同じランク（K と K など。K と Q は違う）なら11倍
 *   - プレイヤーとバンカーの両方には賭けられない（打ち消し合うだけなので）。1つの賭け先は 500 まで、合計は手持ちまで
 * - 配り方：プレイヤー・バンカー・プレイヤー・バンカーの順に、2枚ずつ（全部表向き）
 *   - どちらかが 8 か 9（ナチュラル）なら、そこで終わり。引かない
 *   - 第3カード：プレイヤーは 0〜5 なら引き、6・7 なら引かない。バンカーは、プレイヤーが引かなかったなら 0〜5 で引く。
 *     プレイヤーが引いたなら、バンカーの点と、プレイヤーの第3カードの数え方（0〜9）で決める
 *       バンカー 0〜2：引く／3：8 以外なら引く／4：2〜7 なら引く／5：4〜7 なら引く／6：6・7 なら引く／7：引かない
 * - ラウンド数（10・20・30）を終えるか、全員のチップがなくなるか、人間の席がすべてなくなったら終わる。最後のチップが初期より多ければ勝ち
 *
 * 時間（オンライン対戦）：ベット・次へ、には時間があり、切れたら自動で進む
 *   ベットは前回と同じ賭け（初回や、足りないときは、プレイヤーに最小額）。端末から時刻は送らせず、サーバーが付けた t（始まりからの経過ミリ秒）を記録して再現する
 *
 * 公式のルールの揺れは、次のように決めた
 * - 5%のコミッションは、払いの端数を切り捨てる（15 の賭けなら 14）。賭け金は 1 きざみで決められる
 * - 「ペア」は、プレイヤーペアとバンカーペアの2つに分ける（カジノのふつうの形）。完全ペア・どちらかのペアは入れない
 * - 札を切る（カットカード）：シューの残りが少なくなったら、ラウンドの初めにシャッフルし直す。燃やし札（最初に捨てる札）は入れない
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 5;
export const START_CHIPS = 1000;
export const MIN_BET = 10;
export const MAX_BET = 500;
export const BET_STEPS = [10, 50, 100, 500];
export const DECK_COUNTS = [1, 6, 8];
export const ROUND_COUNTS = [10, 20, 30];
export const COMMISSIONS = ['normal', 'none'];
// 時間（ミリ秒）。オンライン対戦のサーバーだけが使う
export const TIME_LIMITS = { bet: 20000, result: 15000 };
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
// 賭け先。払いの倍率（net の倍率）は PAYOUT 参照
export const SPOTS = ['player', 'banker', 'tie', 'playerPair', 'bankerPair'];
export const SPOT_NAMES = { player: 'プレイヤー', banker: 'バンカー', tie: 'タイ', playerPair: 'プレイヤーペア', bankerPair: 'バンカーペア' };
export const SPOT_SHORT = { player: 'プレイヤー', banker: 'バンカー', tie: 'タイ', playerPair: 'Pペア', bankerPair: 'Bペア' };
export const TIE_PAYOUT = 8;
export const PAIR_PAYOUT = 11;
const MAX_LOGS = 200;
const MAX_EVENTS = 80;
export const MAX_HISTORY = 60;
// 操作の種類ごとに、記録する項目（timeup はサーバーだけが記録する）
export const COMMAND_FIELDS = { bet: ['bets'], next: [], timeup: [] };
export const CLIENT_COMMANDS = ['bet', 'next'];

export const suitOf = (card) => card[1];
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);
// 数え方：A は 1、10・J・Q・K は 0
export const cardValue = (card) => (card[0] === 'A' ? 1 : 'TJQK'.includes(card[0]) ? 0 : Number(card[0]));
// 手の点（合計の1の位）
export const handTotal = (cards) => cards.reduce((sum, card) => sum + cardValue(card), 0) % 10;
export const isNatural = (total) => total >= 8;
export const isPair = (cards) => cards.length >= 2 && cards[0][0] === cards[1][0];

// プレイヤーは 0〜5 で引く
export const playerDraws = (total) => total <= 5;
// バンカーが引くか。playerThird：プレイヤーの第3カードの数え方（引かなかったなら null）
export function bankerDraws(total, playerThird) {
    if (playerThird === null) return total <= 5;
    switch (total) {
    case 0: case 1: case 2: return true;
    case 3: return playerThird !== 8;
    case 4: return playerThird >= 2 && playerThird <= 7;
    case 5: return playerThird >= 4 && playerThird <= 7;
    case 6: return playerThird === 6 || playerThird === 7;
    default: return false;
    }
}

const clampInt = (value, fallback, min, max) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);

// 手持ち chips のときの、ベットの範囲。min・max は、賭けの合計の下限と上限、spotMax は1つの賭け先の上限
export const betRange = (chips) => ({ min: Math.min(MIN_BET, chips), max: chips, spotMax: Math.min(MAX_BET, chips) });

export const emptyBets = () => Object.fromEntries(SPOTS.map(spot => [spot, 0]));
export const betsTotal = (bets) => SPOTS.reduce((sum, spot) => sum + (bets?.[spot] ?? 0), 0);

// 受け取った賭けを、全賭け先が整数の形にそろえる（形が合わなければ null）
export function normalizeBets(bets) {
    if (!bets || typeof bets !== 'object' || Array.isArray(bets)) return null;
    if (Object.keys(bets).some(key => !SPOTS.includes(key))) return null;
    const result = emptyBets();
    for (const spot of SPOTS) {
        const value = bets[spot] ?? 0;
        if (!Number.isInteger(value) || value < 0) return null;
        result[spot] = value;
    }
    return result;
}

// 賭けが決まりに合っているか（合っていなければ理由を返す。合っていれば null）
export function betProblem(bets, chips) {
    const range = betRange(chips);
    if (bets.player > 0 && bets.banker > 0) return 'プレイヤーとバンカーの両方には賭けられません';
    if (SPOTS.some(spot => bets[spot] > range.spotMax)) return `1つの賭け先は ${range.spotMax} までです`;
    const total = betsTotal(bets);
    if (total < range.min || total > range.max) return `賭けの合計は ${range.min}〜${range.max} です`;
    return null;
}

// 時間切れのときの賭け：前回と同じ（払えるなら）。なければ、プレイヤーに最小額
export function defaultBetsFor(chips, last = null) {
    const prev = normalizeBets(last);
    if (prev && betsTotal(prev) > 0 && !betProblem(prev, chips)) return prev;
    return { ...emptyBets(), player: betRange(chips).min };
}

export default class Game {
    // players: [{ name, isCPU, human? }]、options: { seed, decks, rounds, commission, level, startChips }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            decks: DECK_COUNTS.includes(options.decks) ? options.decks : 8,
            rounds: clampInt(options.rounds, 20, 1, 1000000),
            commission: options.commission === 'none' ? 'none' : 'normal',
            startChips: clampInt(options.startChips, START_CHIPS, MIN_BET, 1e12)
        };
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            human: p.human ?? !p.isCPU,      // 最初から人間の席（途中で CPU に替わっても変わらない。終わり方の判定に使う）
            chips: this.options.startChips, status: 'seated', // seated：遊んでいる / broke：チップがなくなった
            bets: null,                      // このラウンドの賭け（賭けるまで null）
            results: null,                   // 賭け先ごとの増減（勝つと +、負けると −、戻りは 0）
            net: 0, lastBets: null, lossStreak: 0, ready: false
        }));
        this.table = this.emptyTable();
        this.history = [];           // 過去の勝ち（'P'・'B'・'T'）。新しいものが後ろ
        this.shoe = [];
        this.phase = 'bet';          // bet：ベット / deal：配っている途中（出来事の状態にだけ現れる）/ result：ラウンドの結果 / end：終わり
        this.round = 0;
        this.clock = 0;              // 最後に受け付けた操作の時刻（始まりからのミリ秒。サーバーが付ける）
        this.phaseSince = 0;         // いまの段階が始まった時刻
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
        this.newShoe();
        this.startRound();
    }

    emptyTable() {
        return { player: [], banker: [], outcome: null, natural: false, bankerSix: false };
    }

    isOver() {
        return this.phase === 'end';
    }

    seatsInGame() {
        return this.players.filter(p => p.status === 'seated');
    }

    // seat が今できること
    legalFor(seat) {
        const none = { bet: null, next: false };
        const player = this.players[seat];
        if (!player || this.phase === 'end' || player.status !== 'seated') return none;
        if (this.phase === 'bet') return player.bets === null ? { ...none, bet: betRange(player.chips) } : none;
        if (this.phase === 'result') return { ...none, next: !player.ready };
        return none;
    }

    // 今、その席の操作が必要か（ベット前・次へを押す前）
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
            const handler = { bet: this.bet, next: this.next }[command.type];
            ok = handler.call(this, playerId, command);
        }
        if (!ok) {
            this.clock = before;
            return false;
        }
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        if (command.type === 'bet') recorded.bets = normalizeBets(command.bets); // 記録は、全賭け先がそろった形にする
        const entry = { playerId, command: recorded };
        if (Number.isFinite(t)) entry.t = t;
        this.commands.push(entry);
        return true;
    }

    // { type: 'bet', bets: { player, banker, tie, playerPair, bankerPair } }（賭けない先は省いてよい）
    bet(seat, { bets }) {
        const player = this.players[seat];
        if (this.phase !== 'bet') return this.fail('今はベットできません');
        if (player.status !== 'seated') return this.fail('チップがありません');
        if (player.bets !== null) return this.fail('ベット済みです');
        const normal = normalizeBets(bets);
        if (!normal) return this.fail('ベットの形が正しくありません');
        const problem = betProblem(normal, player.chips);
        if (problem) return this.fail(problem);
        this.placeBets(player, normal);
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

    // 時間切れ：ベットしていない席は前回と同じ賭け、次へを押していない席は次へ
    timeup() {
        if (this.phase === 'bet') {
            const waiting = this.seatsInGame().filter(p => p.bets === null);
            if (waiting.length === 0) return false;
            waiting.forEach(p => this.placeBets(p, defaultBetsFor(p.chips, p.lastBets)));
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

    newShoe() {
        const cards = [];
        for (let i = 0; i < this.options.decks; i++) cards.push(...DECK);
        this.shoe = shuffle(cards, this.random);
        this.emit({ type: 'shuffle' });
        this.log('シューをシャッフルしました');
    }

    // シューの残りが、この枚数を下回ったら、ラウンドの初めにシャッフルし直す（カットカード）
    cutAt() {
        return Math.min(52 * this.options.decks * 0.25, 16);
    }

    draw() {
        // ラウンドの途中で尽きたら、新しいシューを足す（1デッキのときに、ごくまれ）
        if (this.shoe.length === 0) this.newShoe();
        return this.shoe.pop();
    }

    startRound() {
        if (this.round > 0 && this.shoe.length < this.cutAt()) this.newShoe();
        this.round++;
        this.table = this.emptyTable();
        this.players.forEach(p => {
            p.bets = null;
            p.results = null;
            p.net = 0;
            p.ready = false;
        });
        this.phase = 'bet';
        this.phaseSince = this.clock;
        this.emit({ type: 'round', round: this.round });
        this.log(`ラウンド ${this.round}/${this.options.rounds}`);
    }

    placeBets(player, bets) {
        const total = betsTotal(bets);
        player.chips -= total;
        this.wagered[player.id] += total;
        player.bets = { ...bets };
        player.lastBets = { ...bets };
        this.emit({ type: 'bet', seat: player.id, total });
        this.log(`${player.name}：${betsText(bets)} をベット`);
    }

    // 全員がベットしたら配る
    checkBets() {
        if (this.seatsInGame().every(p => p.bets !== null)) this.deal();
    }

    deal() {
        this.phase = 'deal';
        const t = this.table;
        const order = [];
        for (let i = 0; i < 2; i++) {
            for (const side of ['player', 'banker']) {
                const card = this.draw();
                t[side].push(card);
                order.push({ to: side, card });
            }
        }
        this.emit({ type: 'deal', order });
        this.log(`配りました。プレイヤー ${t.player.map(cardText).join(' ')}（${handTotal(t.player)}）・バンカー ${t.banker.map(cardText).join(' ')}（${handTotal(t.banker)}）`);
        const pt = handTotal(t.player);
        const bt = handTotal(t.banker);
        if (isNatural(pt) || isNatural(bt)) {
            t.natural = true;
            this.log('ナチュラル（8か9）：ここで終わり');
        } else {
            // 第3カード：プレイヤー、そのあとバンカー
            let third = null;
            if (playerDraws(pt)) {
                const card = this.draw();
                t.player.push(card);
                third = cardValue(card);
                this.emit({ type: 'playerDraw', card });
                this.log(`プレイヤーが引いた ${cardText(card)}（${handTotal(t.player)}）`);
            }
            if (bankerDraws(bt, third)) {
                const card = this.draw();
                t.banker.push(card);
                this.emit({ type: 'bankerDraw', card });
                this.log(`バンカーが引いた ${cardText(card)}（${handTotal(t.banker)}）`);
            }
        }
        this.settle();
    }

    // 勝敗を決めて、チップを払う
    settle() {
        const t = this.table;
        const pt = handTotal(t.player);
        const bt = handTotal(t.banker);
        t.outcome = pt > bt ? 'player' : bt > pt ? 'banker' : 'tie';
        t.bankerSix = t.outcome === 'banker' && bt === 6;
        this.history.push({ player: 'P', banker: 'B', tie: 'T' }[t.outcome]);
        if (this.history.length > MAX_HISTORY) this.history.splice(0, this.history.length - MAX_HISTORY);
        const pairs = { playerPair: isPair(t.player), bankerPair: isPair(t.banker) };
        this.players.forEach(p => {
            if (!p.bets) return;
            p.results = Object.fromEntries(SPOTS.map(spot => [spot, p.bets[spot] > 0 ? this.spotNet(spot, p.bets[spot], t, pairs) : 0]));
            p.net = SPOTS.reduce((sum, spot) => sum + p.results[spot], 0);
            // 賭け金は、ベットのときに引いてある。戻り＝賭け金＋増減（負けは 0）
            p.chips += betsTotal(p.bets) + p.net;
            p.lossStreak = p.net < 0 ? p.lossStreak + 1 : 0;
        });
        this.phase = 'result';
        this.emit({ type: 'settle' });
        this.log(`結果：${OUTCOME_TEXT[t.outcome]}（プレイヤー ${pt}・バンカー ${bt}${t.bankerSix ? '・バンカーの6' : ''}）`);
        this.players.forEach(p => {
            if (p.bets) this.log(`${p.name}：${signedText(p.net)} → ${p.chips}`);
        });
        this.players.forEach(p => {
            if (p.chips <= 0) p.status = 'broke';
        });
        const humans = this.players.filter(p => p.human);
        const humansOut = humans.length > 0 && humans.every(p => p.status === 'broke');
        if (this.round >= this.options.rounds || humansOut || this.seatsInGame().length === 0) return this.endGame();
        this.phaseSince = this.clock;
        this.players.forEach(p => { p.ready = p.status !== 'seated'; });
    }

    // 賭け先ごとの増減（勝ち＝+、負け＝−賭け金、戻り＝0）
    spotNet(spot, amount, t, pairs) {
        switch (spot) {
        case 'player': return t.outcome === 'player' ? amount : t.outcome === 'tie' ? 0 : -amount;
        case 'banker':
            if (t.outcome === 'tie') return 0;
            if (t.outcome !== 'banker') return -amount;
            if (this.options.commission === 'none') return t.bankerSix ? Math.floor(amount / 2) : amount;
            return Math.floor(amount * 0.95);
        case 'tie': return t.outcome === 'tie' ? amount * TIE_PAYOUT : -amount;
        default: return pairs[spot] ? amount * PAIR_PAYOUT : -amount;
        }
    }

    // 全員が次へ進めたら、次のラウンドを始める
    checkReady() {
        if (this.phase === 'result' && this.players.every(p => p.ready)) this.startRound();
    }

    endGame() {
        const start = this.options.startChips;
        this.phase = 'end';
        this.winners = this.players.filter(p => p.chips > start).map(p => p.id);
        this.result = { standings: this.ranking(), winners: [...this.winners] };
        this.emit({ type: 'end', ranking: this.ranking() });
        this.log(this.winners.length > 0 ? `${this.winners.map(id => this.players[id].name).join('と')}が、初めより増やしました` : '初めより増えた席はありません');
    }

    // 順位（[{ seat, rank, chips }]、チップの多い順。同じ額は同じ順位）
    ranking() {
        const sorted = [...this.players].sort((a, b) => b.chips - a.chips || a.id - b.id);
        return sorted.map(p => ({ seat: p.id, rank: 1 + sorted.filter(q => q.chips > p.chips).length, chips: p.chips }));
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（札は全部表向きなので、隠すものはない）
    publicState() {
        const t = this.table;
        return {
            phase: this.phase,
            round: this.round,
            rules: { decks: this.options.decks, rounds: this.options.rounds, commission: this.options.commission, startChips: this.options.startChips },
            shoeLeft: this.shoe.length,
            history: [...this.history],
            table: {
                player: [...t.player], banker: [...t.banker], outcome: t.outcome, natural: t.natural, bankerSix: t.bankerSix,
                playerTotal: handTotal(t.player), bankerTotal: handTotal(t.banker)
            },
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, chips: p.chips, status: p.status, ready: p.ready,
                bets: p.bets ? { ...p.bets } : null, results: p.results ? { ...p.results } : null, net: p.net,
                lastBets: p.lastBets ? { ...p.lastBets } : null, lossStreak: p.lossStreak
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

export const OUTCOME_TEXT = { player: 'プレイヤーの勝ち', banker: 'バンカーの勝ち', tie: 'タイ' };
const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
// ログに書く札の名前（♠10 など）
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${card[0] === 'T' ? '10' : card[0]}`;
export const signedText = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0');
// 賭けの説明（バンカー 50・タイ 10）
export const betsText = (bets) => SPOTS.filter(spot => bets[spot] > 0).map(spot => `${SPOT_SHORT[spot]} ${bets[spot]}`).join('・');
