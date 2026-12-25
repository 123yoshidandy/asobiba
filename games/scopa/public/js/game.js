/**
 * スコパ（Scopa）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'7D'・'AC'・'KS'・'JB'）。ランクは A・2〜7・J・Q・K の10種類、スートは4つ
 *   D コイン（金貨）・C カップ・S 剣・B 棍棒。数は A=1・2〜7・J=8・Q=9・K=10（40枚）
 *
 * ルール（基本形）
 * - 2〜4人（4人も個人戦）。40枚。最初に場へ4枚を表にして置き、各自に3枚ずつ配る。手札を使い切ったら、また3枚ずつ配る
 *   （山札がなくなるまで。1ラウンドで全部の札を使い切る）。最初の場に K が3枚以上あれば、切り直す
 * - 手番は、手札を1枚出す。場に同じ数の札があれば、それを1枚取る（同じ数の札があるときは、合計では取れない）。
 *   なければ、合計がその数になる場の札を、何枚でも取れる。取れる組み合わせが複数あれば、どれかを選ぶ。
 *   取れる札があるときは、取らずに置くことはできない。取れる札がなければ、出した札を場に置く
 * - 場の札を全部取ったら「スコパ」で1点（最後の1手は数えない）
 * - 最後の1手のあと、場に残った札は、最後に札を取った人のものになる（スコパにはならない）
 * - ラウンドが終わったら、取った札で点を数える
 *   カード（取った枚数が一番多い）・コイン（コインの枚数が一番多い）・セッテベッロ（コインの7）・
 *   プリミエラ（各スートの一番よい札を1枚ずつ選んだ合計が一番大きい）・スコパ。各1点
 * - プリミエラの札の値は、7=21・6=18・A=16・5=15・4=14・3=13・2=12・絵札（J・Q・K）=10。
 *   4つのスートがそろっていない人は、プリミエラを争えない
 * - カード・コイン・プリミエラは、同数・同点なら、だれにも点が入らない
 * - ラウンドの終わりに、目標の点（7点か11点）に届いた人がいれば終わり。一番点の多い人の勝ち。
 *   一番が同点なら、次のラウンドで決める（最大 MAX_ROUNDS ラウンド。それでも同点なら、その全員を勝ちとする）
 * - 最初に出す人は、ラウンドごとに1つずつ席が進む
 *
 * 遊び方（options.scopone）：スコポーネ（4人の2人組。向かい合う 0・2 と 1・3 が味方）
 * - 1人10枚ずつ配り、場には札を置かずに始める（スコポーネ・シェンティフィコ）。取り方・スコパ・残った札・点の項目はスコパと同じ
 * - 取った札とスコパは組で合わせて数え、点は組に入る（組の2人の score は同じ）。一番点の多い組の2人が勝ち
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 3;
export const TABLE_START = 4;
export const TARGET_CHOICES = [7, 11];
export const DEFAULT_TARGET = 7;
export const SCOPONE_PLAYERS = 4;
export const SCOPONE_HAND = 10;
export const teamOf = (seat) => seat % 2;
export const MAX_ROUNDS = 12;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目（take は取る場の札。置くときは空）
export const COMMAND_FIELDS = { play: ['card', 'take'] };

export const SUITS = ['D', 'C', 'S', 'B'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', 'J', 'Q', 'K'];
export const SUIT_NAMES = { D: 'コイン', C: 'カップ', S: '剣', B: '棍棒' };
export const SETTEBELLO = '7D';
// プリミエラの札の値（ランク → 値）
export const PRIME_VALUES = { 7: 21, 6: 18, A: 16, 5: 15, 4: 14, 3: 13, 2: 12, J: 10, Q: 10, K: 10 };

export const suitOf = (card) => card[1];
export const rankOf = (card) => card[0];
export const valueOf = (card) => RANKS.indexOf(card[0]) + 1; // 1〜10
export const primeOf = (card) => PRIME_VALUES[card[0]];
export const isCoin = (card) => card[1] === 'D';
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));

export const rankLabel = (card) => card[0];
export const cardName = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`;

// 並び：コイン・カップ・剣・棍棒の順に、小さい順
export const sortCards = (cards) => [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || valueOf(a) - valueOf(b));

export const normalizeTarget = (value) => (TARGET_CHOICES.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);

// card を出したときに取れる組み合わせ（場の札の配列の一覧）。取れなければ空
// 同じ数の札が場にあれば、その1枚だけ（札ごとに1つの組）。なければ、合計がその数になる組すべて
export function capturesFor(card, table) {
    const value = valueOf(card);
    const singles = table.filter(c => valueOf(c) === value);
    if (singles.length > 0) return singles.map(c => [c]);
    const found = [];
    const walk = (index, sum, chosen) => {
        if (sum === value) {
            found.push([...chosen]);
            return;
        }
        for (let i = index; i < table.length; i++) {
            const next = sum + valueOf(table[i]);
            if (next > value) continue;
            chosen.push(table[i]);
            walk(i + 1, next, chosen);
            chosen.pop();
        }
    };
    walk(0, 0, []);
    return found;
}

// 手札と場から、打てる手の一覧 [{ card, take }]。取れる札があるなら、取る手だけ。なければ置く手（take は空）
export function legalMoves(hand, table) {
    return hand.flatMap(card => {
        const options = capturesFor(card, table);
        return options.length > 0 ? options.map(take => ({ card, take })) : [{ card, take: [] }];
    });
}

const sameSet = (a, b) => a.length === b.length && a.every(c => b.includes(c));

// 取った札の一覧（席ごと）とスコパの数から、そのラウンドの点を数える
// 返す値：cards・coins（枚数と勝った席）、settebello（持っている席）、prime（合計・選ばれた札・勝った席）、scopes、points（席ごとの点）
export function scoreRound(captured, scopes) {
    const most = (counts) => {
        const top = Math.max(...counts);
        const leaders = counts.flatMap((n, seat) => (n === top ? [seat] : []));
        return top > 0 && leaders.length === 1 ? leaders[0] : null;
    };
    const cards = captured.map(list => list.length);
    const coins = captured.map(list => list.filter(isCoin).length);
    const settebello = captured.findIndex(list => list.includes(SETTEBELLO));
    const best = captured.map(list => SUITS.map(suit => list.filter(c => suitOf(c) === suit)
        .reduce((top, c) => (top === null || primeOf(c) > primeOf(top) ? c : top), null)));
    const totals = best.map(cs => (cs.every(c => c !== null) ? cs.reduce((s, c) => s + primeOf(c), 0) : null));
    const primeWinner = (() => {
        const top = Math.max(...totals.map(t => t ?? -1));
        const leaders = totals.flatMap((t, seat) => (t === top && top >= 0 ? [seat] : []));
        return leaders.length === 1 ? leaders[0] : null;
    })();
    const winners = { cards: most(cards), coins: most(coins), settebello: settebello >= 0 ? settebello : null, prime: primeWinner };
    const points = captured.map((_, seat) => Object.values(winners).filter(w => w === seat).length + scopes[seat]);
    return {
        cards: { counts: cards, winner: winners.cards },
        coins: { counts: coins, winner: winners.coins },
        settebello: winners.settebello,
        prime: { totals, best: best.map(cs => cs.filter(Boolean)), winner: winners.prime },
        scopes: [...scopes],
        points
    };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        if (options.scopone && players.length !== SCOPONE_PLAYERS) throw new Error('スコポーネは4人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target), cpuLevel: typeof options.cpuLevel === 'string' ? options.cpuLevel : 'normal', ...(options.scopone ? { scopone: true } : {}) };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], captured: [], scopes: 0, score: 0
        }));
        this.round = 0;
        this.phase = 'play';         // play：出す / end：終わり
        this.deck = [];
        this.table = [];
        this.turn = 0;
        this.first = 0;              // このラウンドで最初に出す席
        this.dealNo = 0;             // このラウンドで何回目の配りか
        this.lastCapturer = null;
        this.gone = [];              // このラウンドで取られて、場から消えた札（みんなが見ていた札）
        this.lastRound = null;       // 直前のラウンドの結果 { round, details }
        this.history = [];           // ラウンドごとの点 [[席ごとの点]]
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

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalMoves(this.players[seat].hand, this.table);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'play' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const take = this.play(playerId, command);
        if (take === false) return false;
        this.commands.push({ playerId, command: { type: 'play', card: command.card, take } });
        return true;
    }

    // { type: 'play', card, take }：手番の人が1枚出す。取れる札があれば、take に取る場の札を渡す（置くときは空）
    // 受け付けたら、記録する take（場の並びの順）を返す。断ったら false
    play(seat, { card, take = [] }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (typeof card !== 'string' || !player.hand.includes(card)) return this.fail('持っていない札です');
        if (!Array.isArray(take) || take.some(c => typeof c !== 'string') || new Set(take).size !== take.length) return this.fail('取る札が正しくありません');
        if (!take.every(c => this.table.includes(c))) return this.fail('場にない札です');
        const options = capturesFor(card, this.table);
        if (options.length === 0) {
            if (take.length > 0) return this.fail('その札では取れません');
        } else if (take.length === 0) {
            return this.fail('取れる札があるときは、取ってください');
        } else if (!options.some(option => sameSet(option, take))) {
            return this.fail(this.whyIllegal(card));
        }
        const taken = this.table.filter(c => take.includes(c));
        player.hand.splice(player.hand.indexOf(card), 1);
        const last = this.isLastPlayAfter();
        if (taken.length === 0) {
            this.table.push(card);
            this.log(`${player.name}は${cardName(card)}を場に置きました`);
            this.emit({ type: 'play', seat, card, take: [], scopa: false });
        } else {
            this.table = this.table.filter(c => !take.includes(c));
            player.captured.push(card, ...taken);
            this.gone.push(card, ...taken);
            this.lastCapturer = seat;
            const scopa = this.table.length === 0 && !last;
            if (scopa) player.scopes++;
            this.log(`${player.name}は${cardName(card)}で${taken.map(cardName).join('・')}を取りました${scopa ? '（スコパ）' : ''}`);
            this.emit({ type: 'play', seat, card, take: taken, scopa });
        }
        this.advance(seat);
        return taken;
    }

    // 手札から1枚出したあとの時点で、最後の1手だったか（手札・山札がともになくなったか）
    isLastPlayAfter() {
        return this.deck.length === 0 && this.players.every(p => p.hand.length === 0);
    }

    whyIllegal(card) {
        const value = valueOf(card);
        if (this.table.some(c => valueOf(c) === value)) return '同じ数の札があるときは、その札を取ります';
        return `合計が${value}になる札を選んでください`;
    }

    // ---- 進行 ----

    startRound() {
        this.round++;
        let deck = [];
        for (let i = 0; i < 20; i++) {
            deck = shuffle([...DECK], this.random);
            if (deck.slice(0, TABLE_START).filter(c => c[0] === 'K').length < 3) break; // 場に K が3枚以上なら切り直す
        }
        this.deck = deck;
        this.table = this.deck.splice(0, this.options.scopone ? 0 : TABLE_START);
        this.players.forEach(p => { p.captured = []; p.scopes = 0; p.hand = []; });
        this.gone = [];
        this.lastCapturer = null;
        this.dealNo = 0;
        this.first = (this.round - 1) % this.players.length;
        this.turn = this.first;
        this.log(`第${this.round}ラウンド`);
        this.dealHands();
    }

    dealHands() {
        this.dealNo++;
        this.players.forEach(p => { p.hand = sortCards(this.deck.splice(0, this.options.scopone ? SCOPONE_HAND : HAND_SIZE)); });
        this.emit({ type: 'deal', round: this.round, dealNo: this.dealNo, hands: this.players.map(p => [...p.hand]) });
    }

    // 次の手番へ。全員の手札がなくなったら、配り直すか、ラウンドを終える
    advance(seat) {
        if (this.players.every(p => p.hand.length === 0)) {
            if (this.deck.length > 0) {
                this.turn = (seat + 1) % this.players.length;
                this.dealHands();
                return;
            }
            this.finishRound();
            return;
        }
        this.turn = (seat + 1) % this.players.length;
    }

    // ラウンドの終わり：場に残った札は最後に取った人のもの。点を数えて足す
    finishRound() {
        if (this.table.length > 0 && this.lastCapturer !== null) {
            const owner = this.players[this.lastCapturer];
            const cards = [...this.table];
            owner.captured.push(...cards);
            this.gone.push(...cards);
            this.table = [];
            this.log(`${owner.name}が場に残った札${cards.length}枚を取りました`);
            this.emit({ type: 'sweep', seat: this.lastCapturer, cards });
        }
        const details = this.roundDetails();
        const points = this.players.map((_, i) => details.points[details.teams ? teamOf(i) : i]);
        this.players.forEach((p, i) => { p.score += points[i]; });
        this.history.push(points);
        this.lastRound = { round: this.round, details: structuredClone(details) };
        this.turn = null;
        this.emit({ type: 'roundEnd', round: this.round, details: structuredClone(details), scores: this.players.map(p => p.score) });
        const sides = details.teams ? details.points.map((_, team) => this.teamName(team)) : this.players.map(p => p.name);
        this.log(`第${this.round}ラウンドが終わりました（${sides.map((name, i) => `${name}+${details.points[i]}`).join('・')}）`);
        const scores = this.players.map(p => p.score);
        const top = Math.max(...scores);
        const leaders = scores.filter(s => s === top).length / (this.options.scopone ? 2 : 1);
        if ((top >= this.options.target && leaders === 1) || this.round >= MAX_ROUNDS) return this.endGame();
        this.startRound();
    }

    teamName(team) {
        return `${this.players[team].name}と${this.players[team + 2].name}の組`;
    }

    // ラウンドの点の内訳。スコポーネは組（0：席0・2、1：席1・3）ごとに数える
    roundDetails() {
        const captured = this.players.map(p => p.captured);
        const scopes = this.players.map(p => p.scopes);
        if (!this.options.scopone) return scoreRound(captured, scopes);
        return { ...scoreRound([0, 1].map(t => [...captured[t], ...captured[t + 2]]), [0, 1].map(t => scopes[t] + scopes[t + 2])), teams: true };
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score) });
        const names = this.options.scopone && this.winners.length === 2 ? this.teamName(teamOf(this.winners[0])) : this.winners.map(id => this.players[id].name).join('と');
        this.log(`${names}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            target: this.options.target,
            ...(this.options.scopone ? { scopone: true } : {}),
            turn: this.turn,
            first: this.first,
            dealNo: this.dealNo,
            deckCount: this.deck.length,
            table: [...this.table],
            gone: [...this.gone],
            lastCapturer: this.lastCapturer,
            lastRound: this.lastRound ? structuredClone(this.lastRound) : null,
            history: this.history.map(points => [...points]),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                cards: p.captured.length, coins: p.captured.filter(isCoin).length,
                settebello: p.captured.includes(SETTEBELLO), scopes: p.scopes, score: p.score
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
