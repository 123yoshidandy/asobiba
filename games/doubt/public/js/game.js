/**
 * ダウト（トランプ）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10。ジョーカーは 'JK'
 * 席は 0 から順に回る。出す数字は、A・2・3…K・A…と、1手ごとに1つずつ進む（出す人の枚数や、ダウトの結果に関係なく）
 *
 * ルール
 * - 3〜5人。52枚とジョーカー2枚（設定でなしも選べる）を配りきる
 * - 手番の人は、言われた数字のカードを1〜4枚、裏向きで出す。中身は何でもよい（うそをついてよい）。ジョーカーは何の数字にもなる
 * - 出したあと、ほかの全員に「ダウトする・しない」を選ぶ時間がある。先に「ダウト」を宣言した人が有効
 *   - ダウトを言われて、出したカードがすべて言った数字（かジョーカー）だった：言った人が、場のカードをすべて引き取る
 *   - 1枚でも違った：出した人が、場のカードをすべて引き取る
 *   - だれも言わない（全員が「しない」か、時間切れ）：場のカードはそのまま残り、次の人へ
 * - 先に手札をなくした人の勝ち。最後のカードにダウトを言われて本当だったときも、上がり（うそなら引き取って続ける）
 *
 * 設定（options.near）：宣言する数字を、前の宣言の「前・同じ・次」から選べる（1手ごとに自動では進まない）。最初の1手は A。
 *   play の rank（RANKS の番号）で宣言する。rank は「直前の宣言」を表し、ダウトのあともそのまま
 *
 * 細かい所は、次のように決めた
 * - 最初に出す人は、シードから決める。最初の数字は A
 * - 引き取ったあとの手番は、ダウトに関係なく、出した人の次の席。数字も1つ進む
 * - 時間切れ（timeout）は、そのとき返事をしていなかった人の席を記録する（CPU かどうかで再現がずれないように）
 * - 手札は、いつも数字の順に並べる（引き取ったあとも）。出すカードは、手札の何番目かで指す
 *
 * 「何がわかるか」（CPU とヒントの手がかり。全員に見えるものだけ）
 * - claims：場にあるカードの、言われた数字と枚数
 * - shown：ダウトで開いたときの、本当・うその回数（席ごと。2枚以上だった分も別に数える）
 * - exposed：ダウトで開いて、だれかの手札に入ったと全員が知っているカード
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const JOKER = 'JK';
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const JOKER_COUNT = 2;
export const JOKERS = { on: 'あり', off: 'なし' };
export const MAX_PLAY = 4;
// ダウトを選べる時間（ミリ秒）
export const CHALLENGE_MS = 6000;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目。play の at は、サーバーが受けた時刻（ローカル対戦では null）
export const COMMAND_FIELDS = { play: ['indices', 'at'], doubt: [], pass: [], timeout: ['seats'] };
// 参加者が送れる操作（timeout は、時間が来たときに進行の側が足す）
export const PLAYER_COMMANDS = ['play', 'doubt', 'pass'];

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const isJoker = (card) => card === JOKER;
export const normalizeJoker = (value) => (value === 'off' ? 'off' : 'on');
export const rankIndex = (card) => RANKS.indexOf(card[0]);
// 数字の表示（10 は T と書かない）
export const rankName = (index) => (RANKS[index] === 'T' ? '10' : RANKS[index]);
export const rankText = (card) => (isJoker(card) ? 'ジョーカー' : rankName(rankIndex(card)));
// その数字として出せるカードか（ジョーカーは何の数字にもなる）
// 次の出す人が宣言できる数字。near でないときは、言われた1つだけ
export const rankChoices = ({ near, rank, plays }) => (near && plays > 0
    ? [(rank + RANKS.length - 1) % RANKS.length, rank, (rank + 1) % RANKS.length]
    : [rank]);
export const matches = (card, rank) => isJoker(card) || rankIndex(card) === rank;
// 手札の並び：数字の順、同じ数字ならスートの順。ジョーカーは最後
export const cardOrder = (card) => (isJoker(card) ? 1000 : rankIndex(card) * 4 + SUITS.indexOf(suitOf(card)));
export const sortHand = (hand) => hand.sort((a, b) => cardOrder(a) - cardOrder(b));

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, joker, challengeMs }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            joker: normalizeJoker(options.joker),
            challengeMs: Number.isFinite(options.challengeMs) && options.challengeMs > 0 ? options.challengeMs : CHALLENGE_MS
        };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        if (options.near === true) this.options.near = true;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: []
        }));
        this.phase = 'play';         // play：出す / challenge：ダウトを選ぶ時間 / end：終わり
        this.turn = null;            // 出す人（challenge のあいだは、今出した人）
        this.rank = 0;               // 言う数字（RANKS の番号）
        this.pile = [];              // 場のカード（出した順。中身はだれにも見せない）
        this.claims = [];            // 場のカードの言われた数字と枚数 [{ seat, rank, count }]
        this.pending = null;         // 今出されたカード { seat, rank, count, cards }
        this.answers = [];           // challenge のあいだの返事（null：まだ / 'pass' / 'self'：出した人）
        this.challengeEndsAt = null; // サーバーが受けた時刻から決める。時間切れの合図（オンライン対戦）
        this.plays = 0;              // 出した回数（CPU が、長引いた対戦の判断を変える合図）
        this.winner = null;
        this.winners = [];
        this.shown = this.players.map(() => ({ truth: 0, lie: 0, multiLie: 0, multiTruth: 0 }));
        this.exposed = this.players.map(() => []);
        this.lastReveal = null;      // 直近にダウトで開いた結果（全員に見える）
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

    // 今のカードの総数のうち、ジョーカーの数
    jokerTotal() {
        return this.options.joker === 'on' ? JOKER_COUNT : 0;
    }

    // challenge のあいだ、返事をまだしていない人の席（出した人は入れない）
    undecided() {
        if (this.phase !== 'challenge') return [];
        return this.players.map(p => p.id).filter(id => this.answers[id] === null);
    }

    // 返事をまだしていない人のうち、人（CPU でない席）。時間切れで「しない」にされる席
    waitingHumans() {
        return this.undecided().filter(id => !this.players[id].isCPU);
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'play') return [this.turn];
        if (this.phase === 'challenge') return this.undecided();
        return [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）。timeout は playerId を null にする
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (command.type === 'timeout' ? playerId !== null : !this.players[playerId]) return this.fail('参加していません');
        const handler = { play: this.play, doubt: this.doubt, pass: this.pass, timeout: this.timeout }[command.type];
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key] ?? null; });
        if (recorded.type === 'play' && !Number.isFinite(recorded.at)) recorded.at = null;
        if (recorded.type === 'play' && this.options.near) recorded.rank = command.rank ?? null;
        if (!handler.call(this, playerId, recorded)) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', indices, at }：手番の人が、手札の indices 番目のカードを裏向きで出し、今の数字だと言う
    play(seat, { indices, at, rank }) {
        if (this.phase !== 'play') return this.fail('今はカードを出せません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const hand = this.players[seat].hand;
        if (!Array.isArray(indices) || indices.length < 1 || indices.length > MAX_PLAY) return this.fail(`カードは1〜${MAX_PLAY}枚を選びます`);
        if (new Set(indices).size !== indices.length || indices.some(i => !Number.isInteger(i) || i < 0 || i >= hand.length)) return this.fail('その札はありません');
        if (this.options.near) {
            if (!rankChoices(this.publicState()).includes(rank)) return this.fail('言えるのは、前の宣言の前・同じ・次の数字です');
            this.rank = rank;
        }
        const cards = indices.map(i => hand[i]);
        [...indices].sort((a, b) => b - a).forEach(i => hand.splice(i, 1));
        cards.forEach(card => {
            const at = this.exposed[seat].indexOf(card);
            if (at >= 0) this.exposed[seat].splice(at, 1);
        });
        this.pile.push(...cards);
        this.claims.push({ seat, rank: this.rank, count: cards.length });
        this.pending = { seat, rank: this.rank, count: cards.length, cards };
        this.plays++;
        this.answers = this.players.map(p => (p.id === seat ? 'self' : null));
        this.phase = 'challenge';
        this.challengeEndsAt = at === null || at === undefined ? null : at + this.options.challengeMs;
        this.log(`${this.players[seat].name}が「${rankName(this.rank)}」を${cards.length}枚出した`);
        this.emit({ type: 'play', seat, rank: this.rank, count: cards.length });
        return true;
    }

    // { type: 'doubt' }：ダウト。先に言った人が有効
    doubt(seat) {
        const error = this.answerError(seat);
        if (error) return this.fail(error);
        this.log(`${this.players[seat].name}が「ダウト！」`);
        this.resolve(seat);
        return true;
    }

    // { type: 'pass' }：ダウトしない
    pass(seat) {
        const error = this.answerError(seat);
        if (error) return this.fail(error);
        this.answers[seat] = 'pass';
        this.emit({ type: 'answer', seat });
        if (this.undecided().length === 0) this.resolve(null);
        return true;
    }

    // { type: 'timeout', seats }：時間切れ。返事をしていなかった seats を「しない」にする
    timeout(_, { seats }) {
        if (this.phase !== 'challenge') return this.fail('今は返事を待っていません');
        if (!Array.isArray(seats) || seats.length === 0) return this.fail('返事を待っている人がいません');
        const waiting = this.undecided();
        if (new Set(seats).size !== seats.length || seats.some(s => !waiting.includes(s))) return this.fail('返事を待っている人ではありません');
        seats.forEach(seat => {
            this.answers[seat] = 'pass';
            this.emit({ type: 'answer', seat, timeout: true });
        });
        if (this.undecided().length === 0) this.resolve(null);
        return true;
    }

    answerError(seat) {
        if (this.phase !== 'challenge') return '今はダウトを選べません';
        if (seat === this.pending.seat) return '自分が出したカードにはダウトできません';
        if (this.answers[seat] !== null) return 'もう返事をしています';
        return null;
    }

    // ---- 進行 ----

    deal() {
        const count = this.players.length;
        const deck = [...DECK];
        if (this.options.joker === 'on') for (let i = 0; i < JOKER_COUNT; i++) deck.push(JOKER);
        shuffle(deck, this.random);
        deck.forEach((card, i) => this.players[i % count].hand.push(card));
        this.players.forEach(p => sortHand(p.hand));
        this.turn = Math.floor(this.random() * count);
        this.log('ダウトを始めます');
        this.emit({ type: 'deal' });
    }

    // ダウトを言われた（doubter が席）か、全員が「しない」だった（null）。出したカードを判定して、次の手番へ
    resolve(doubter) {
        const { seat, rank, cards } = this.pending;
        const names = this.players.map(p => p.name);
        const truth = cards.every(card => matches(card, rank));
        const event = { type: doubter === null ? 'accept' : 'reveal', seat, doubter, rank };
        if (doubter !== null) {
            const taker = truth ? doubter : seat;
            const pileCount = this.pile.length;
            this.players[taker].hand.push(...this.pile);
            sortHand(this.players[taker].hand);
            this.exposed[taker].push(...cards);
            this.shown[seat][truth ? 'truth' : 'lie']++;
            if (cards.length >= 2) this.shown[seat][truth ? 'multiTruth' : 'multiLie']++;
            this.pile = [];
            this.claims = [];
            this.lastReveal = { seat, doubter, truth, taker, count: cards.length };
            Object.assign(event, { cards: [...cards], truth, taker, pileCount });
            this.log(`${names[seat]}の${cards.length}枚は${truth ? '本当でした' : 'うそでした'}。${names[taker]}が${pileCount}枚を引き取る`);
        } else {
            this.lastReveal = null;
            this.log('ダウトなし。そのまま次の人へ');
        }
        this.pending = null;
        this.answers = [];
        this.challengeEndsAt = null;
        if ((doubter === null || truth) && this.players[seat].hand.length === 0) {
            this.phase = 'end';
            this.turn = null;
            this.winner = seat;
            this.winners = [seat];
            this.log(`${names[seat]}が手札をなくして、勝ち`);
        } else {
            this.phase = 'play';
            this.turn = (seat + 1) % this.players.length;
            if (!this.options.near) this.rank = (this.rank + 1) % RANKS.length;
        }
        event.winner = this.winner;
        this.emit(event);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）。出したカードの中身は入れない
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            rank: this.rank,
            ...(this.options.near ? { near: true } : {}),
            plays: this.plays,
            pileCount: this.pile.length,
            pending: this.pending ? { seat: this.pending.seat, rank: this.pending.rank, count: this.pending.count } : null,
            claims: this.claims.map(c => ({ ...c })),
            exposed: this.exposed.map(list => [...list]),
            lastReveal: this.lastReveal ? { ...this.lastReveal } : null,
            jokers: this.jokerTotal(),
            challengeMs: this.options.challengeMs,
            challengeEndsAt: this.challengeEndsAt,
            winner: this.winner,
            winners: [...this.winners],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                answered: this.phase === 'challenge' ? this.answers[p.id] !== null : null,
                shown: { ...this.shown[p.id] }
            }))
        };
    }

    // イベントには全員の手札を付けておき、ビューを作るときに本人の分だけを残す（game-view.js）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, hands: this.players.map(p => [...p.hand]), state: this.publicState() });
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
