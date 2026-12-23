/**
 * カシノ（Cassino）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」（例：'AS'・'10D'・'KH'）。ランクは A・2〜10・J・Q・K、スートは S スペード・H ハート・D ダイヤ・C クラブ（52枚）
 * 数は A=1・2〜10・J=11・Q=12・K=13
 *
 * ルール（簡易版）
 * - 2〜4人（4人も個人戦）。最初に場へ4枚を表にして置き、各自に4枚ずつ配る。手札を使い切ったら、また4枚ずつ配る
 *   （山札がなくなるまで。1ラウンドで全部の札を使い切る）
 * - 手番は、手札を1枚出して、次のどれかをする
 *   取る：出した札の数と同じ数の「場の札・組」を、何組でも取る。バラの札は、合計が出した札の数になる組み合わせでも取れる
 *        （J・Q・K は、同じランクの札だけ取れる。合計には使えない）
 *   組む：出した札と場のバラの札（と自分の組）を重ねて、合計が 2〜10 の「組」を場に作る。
 *        あとで取るための手札（組の数と同じ数の札）が、出した札のほかに手元に残っていなければならない
 *        組は、その数の札で、だれでも取れる。バラの札と合わせて取ることもできる（相手の組は動かせない）。J・Q・K は組めない
 *   置く：取らずに、出した札を場へバラの札として置く（いつでもできる）
 * - 最後の1手のあと、場に残った札（組の札も）は、最後に札を取った人のものになる
 * - ラウンドの終わりに、取った札で点を数える
 *   札の枚数が一番多い人 3点・スペードの枚数が一番多い人 1点・大カシノ（ダイヤの10）2点・小カシノ（スペードの2）1点・A 1枚ごとに1点
 *   （札とスペードは、同数だとだれにも入らない。1ラウンドで合計11点）
 * - ラウンドの終わりに、目標の点（11点か21点）に届いた人がいれば終わり。一番点の多い人の勝ち。
 *   一番が同点なら、次のラウンドで決める（最大 MAX_ROUNDS ラウンド。それでも同点なら、その全員を勝ちとする）
 * - 最初に出す人は、ラウンドごとに1つずつ席が進む
 * 実際のカシノにある、Aを14と数える・複数の組・相手の組への足し込み・場を空にする点（スイープ）は、この簡易版にはない
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 4;
export const TABLE_START = 4;
export const TARGET_CHOICES = [11, 21];
export const DEFAULT_TARGET = 11;
export const MAX_ROUNDS = 12;
export const MAX_BUILD_VALUE = 10;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
const MAX_OPTIONS = 400; // 取り方・組み方の候補を数える上限（CPU とヒントが使う）
// 操作の種類ごとに、記録する項目（take は取る・組むために選んだ場の札と組の id。置くときは空）
export const COMMAND_FIELDS = { play: ['card', 'action', 'take'] };
export const ACTIONS = ['capture', 'build', 'trail'];

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ' };
export const BIG_CASSINO = '10D';
export const LITTLE_CASSINO = '2S';
// ラウンドの点
export const POINTS = { cards: 3, spades: 1, big: 2, little: 1, ace: 1 };

export const suitOf = (card) => card.slice(-1);
export const rankOf = (card) => card.slice(0, -1);
export const valueOf = (card) => RANKS.indexOf(rankOf(card)) + 1; // 1〜13
export const isSpade = (card) => suitOf(card) === 'S';
export const isAce = (card) => rankOf(card) === 'A';
export const isFace = (card) => valueOf(card) > 10;
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));

export const cardName = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankOf(card)}`;
export const isBuildId = (id) => /^b\d+$/.test(id);

// 並び：スペード・ハート・ダイヤ・クラブの順に、小さい順
export const sortCards = (cards) => [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || valueOf(a) - valueOf(b));

export const normalizeTarget = (value) => (TARGET_CHOICES.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);

const sum = (values) => values.reduce((s, v) => s + v, 0);

// values を、それぞれ合計が target になる組に、あまりなく分けられるか
function partitionable(values, target) {
    if (values.length === 0) return true;
    if (sum(values) % target !== 0) return false;
    const [first, ...rest] = [...values].sort((x, y) => y - x);
    if (first > target) return false;
    // 最大の値を含む組を1つ決めて、残りを同じように分ける
    const search = (index, need, chosen) => {
        if (need === 0) return partitionable(rest.filter((_, i) => !chosen.includes(i)), target);
        for (let i = index; i < rest.length; i++) {
            if (rest[i] > need) continue;
            chosen.push(i);
            if (search(i + 1, need - rest[i], chosen)) return true;
            chosen.pop();
        }
        return false;
    };
    return search(0, target - first, []);
}

const buildMap = (builds) => new Map(builds.map(b => [b.id, b]));

// card を出して、take（場のバラの札と組の id）を取れるか。取れなければ理由、取れれば null
export function captureProblem(card, take, loose, builds) {
    const v = valueOf(card);
    if (take.length === 0) return '取る札を選んでください';
    const byId = buildMap(builds);
    const looseTake = take.filter(id => !byId.has(id));
    for (const id of take) {
        const build = byId.get(id);
        if (build && build.value !== v) return `${build.value}の組は、${v}では取れません`;
        if (!build && !loose.includes(id)) return '場にない札です';
    }
    if (v > MAX_BUILD_VALUE) return looseTake.every(c => valueOf(c) === v) ? null : `${rankOf(card)}は、同じランクの札だけ取れます`;
    if (looseTake.some(isFace)) return `絵札は、合計では取れません`;
    return partitionable(looseTake.map(valueOf), v) ? null : `合計が${v}になる組み合わせで選んでください`;
}

// card を出して、take で組を作れるか。作れなければ理由、作れれば null（組の数は ok.value）
// hand：出す前の手札、seat：組を作る席
export function buildProblem(card, take, hand, loose, builds, seat) {
    if (take.length === 0) return '組む札を選んでください';
    if (isFace(card)) return '絵札は組めません';
    const byId = buildMap(builds);
    let total = valueOf(card);
    for (const id of take) {
        const build = byId.get(id);
        if (build) {
            if (build.owner !== seat) return '相手の組には足せません';
            total += build.value;
        } else if (loose.includes(id)) {
            if (isFace(id)) return '絵札は組めません';
            total += valueOf(id);
        } else {
            return '場にない札です';
        }
    }
    if (total > MAX_BUILD_VALUE) return `合計が${MAX_BUILD_VALUE}を超えます`;
    if (!hand.some(c => c !== card && valueOf(c) === total)) return `あとで取るための${total}の札が、手札に残りません`;
    return null;
}

// 組む手の、できあがる組の数
export function buildValueOf(card, take, builds) {
    const byId = buildMap(builds);
    return valueOf(card) + sum(take.map(id => byId.get(id)?.value ?? valueOf(id)));
}

// 場の並びの順に直した take
export function orderTake(take, loose, builds) {
    const order = [...loose, ...builds.map(b => b.id)];
    return [...take].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

// 値 v の札を出して取れる「ひとまとまり」の一覧（バラの1枚・合計が v になるバラの札の組・値が v の組）
export function captureGroups(v, loose, builds) {
    const groups = builds.filter(b => b.value === v).map(b => [b.id]);
    if (v > MAX_BUILD_VALUE) {
        loose.filter(c => valueOf(c) === v).forEach(c => groups.push([c]));
    } else {
        const small = loose.filter(c => valueOf(c) <= MAX_BUILD_VALUE);
        const walk = (index, total, chosen) => {
            if (groups.length >= MAX_OPTIONS) return;
            if (total === v) {
                groups.push([...chosen]);
                return;
            }
            for (let i = index; i < small.length; i++) {
                const next = total + valueOf(small[i]);
                if (next > v) continue;
                chosen.push(small[i]);
                walk(i + 1, next, chosen);
                chosen.pop();
            }
        };
        walk(0, 0, []);
    }
    return groups;
}

// card を出したときに取れる組み合わせ（take の一覧）。取れなければ空
export function captureOptions(card, loose, builds) {
    const groups = captureGroups(valueOf(card), loose, builds);
    // 重ならない組み合わせの集まりを、すべて数える
    const found = new Map();
    const pick = (index, used) => {
        for (let i = index; i < groups.length && found.size < MAX_OPTIONS; i++) {
            if (groups[i].some(id => used.has(id))) continue;
            const next = new Set([...used, ...groups[i]]);
            const take = orderTake([...next], loose, builds);
            found.set(take.join(','), take);
            pick(i + 1, next);
        }
    };
    pick(0, new Set());
    return [...found.values()];
}

// card を出して作れる組（take の一覧と、できる組の数）。seat の手札 hand（card を含む）から
export function buildOptions(card, hand, loose, builds, seat) {
    if (isFace(card)) return [];
    const items = [
        ...loose.filter(c => valueOf(c) <= MAX_BUILD_VALUE).map(id => ({ id, value: valueOf(id) })),
        ...builds.filter(b => b.owner === seat).map(b => ({ id: b.id, value: b.value }))
    ];
    const found = [];
    const walk = (index, total, chosen) => {
        if (chosen.length > 0 && hand.some(c => c !== card && valueOf(c) === total)) found.push({ take: orderTake(chosen, loose, builds), value: total });
        if (found.length >= MAX_OPTIONS) return;
        for (let i = index; i < items.length; i++) {
            if (total + items[i].value > MAX_BUILD_VALUE) continue;
            chosen.push(items[i].id);
            walk(i + 1, total + items[i].value, chosen);
            chosen.pop();
        }
    };
    walk(0, valueOf(card), []);
    return found;
}

// 打てる手の一覧 [{ card, action, take }]（置く手は、どの札でも打てる）
export function legalMoves(hand, loose, builds, seat) {
    const moves = [];
    for (const card of hand) {
        captureOptions(card, loose, builds).forEach(take => moves.push({ card, action: 'capture', take }));
        buildOptions(card, hand, loose, builds, seat).forEach(({ take }) => moves.push({ card, action: 'build', take }));
        moves.push({ card, action: 'trail', take: [] });
    }
    return moves;
}

// 取った札の一覧（席ごと）から、そのラウンドの点を数える
// 返す値：cards・spades（枚数と勝った席）、big・little（持っている席）、aces（枚数）、points（席ごとの点）
export function scoreRound(captured) {
    const most = (counts) => {
        const top = Math.max(...counts);
        const leaders = counts.flatMap((n, seat) => (n === top ? [seat] : []));
        return top > 0 && leaders.length === 1 ? leaders[0] : null;
    };
    const holder = (card) => { const seat = captured.findIndex(list => list.includes(card)); return seat >= 0 ? seat : null; };
    const cards = captured.map(list => list.length);
    const spades = captured.map(list => list.filter(isSpade).length);
    const aces = captured.map(list => list.filter(isAce).length);
    const winners = { cards: most(cards), spades: most(spades), big: holder(BIG_CASSINO), little: holder(LITTLE_CASSINO) };
    const points = captured.map((_, seat) => (winners.cards === seat ? POINTS.cards : 0) + (winners.spades === seat ? POINTS.spades : 0)
        + (winners.big === seat ? POINTS.big : 0) + (winners.little === seat ? POINTS.little : 0) + aces[seat] * POINTS.ace);
    return {
        cards: { counts: cards, winner: winners.cards },
        spades: { counts: spades, winner: winners.spades },
        big: winners.big,
        little: winners.little,
        aces: { counts: aces },
        points
    };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target), cpuLevel: typeof options.cpuLevel === 'string' ? options.cpuLevel : 'normal' };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], captured: [], score: 0
        }));
        this.round = 0;
        this.phase = 'play';         // play：出す / end：終わり
        this.deck = [];
        this.table = [];             // 場のバラの札
        this.builds = [];            // 場の組 [{ id, cards, value, owner }]
        this.buildSeq = 0;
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
        return legalMoves(this.players[seat].hand, this.table, this.builds, seat);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'play' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const done = this.play(playerId, command);
        if (done === false) return false;
        this.commands.push({ playerId, command: { type: 'play', card: command.card, action: command.action, take: done } });
        return true;
    }

    // { type: 'play', card, action, take }：手番の人が1枚出す。受け付けたら、記録する take（場の並びの順）を返す。断ったら false
    play(seat, { card, action, take = [] }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (typeof card !== 'string' || !player.hand.includes(card)) return this.fail('持っていない札です');
        if (!ACTIONS.includes(action)) return this.fail('操作が正しくありません');
        if (!Array.isArray(take) || take.some(c => typeof c !== 'string') || new Set(take).size !== take.length) return this.fail('選んだ札が正しくありません');
        let problem = null;
        if (action === 'trail') problem = take.length > 0 ? '置くときは、場の札を選びません' : null;
        else if (action === 'capture') problem = captureProblem(card, take, this.table, this.builds);
        else problem = buildProblem(card, take, player.hand, this.table, this.builds, seat);
        if (problem) return this.fail(problem);

        const ordered = orderTake(take, this.table, this.builds);
        player.hand.splice(player.hand.indexOf(card), 1);
        if (action === 'trail') {
            this.table.push(card);
            this.log(`${player.name}は${cardName(card)}を場に置きました`);
            this.emit({ type: 'play', seat, card, action, take: [], cards: [] });
        } else {
            const taken = this.removeFromTable(ordered); // { cards: バラの札と組の札、builds: 取った組 }
            if (action === 'capture') {
                const flat = taken.cards;
                player.captured.push(card, ...flat);
                this.gone.push(card, ...flat);
                this.lastCapturer = seat;
                this.log(`${player.name}は${cardName(card)}で${flat.map(cardName).join('・')}を取りました`);
                this.emit({ type: 'play', seat, card, action, take: ordered, cards: flat, big: [card, ...flat].includes(BIG_CASSINO), little: [card, ...flat].includes(LITTLE_CASSINO) });
            } else {
                const value = valueOf(card) + sum(ordered.map(id => (isBuildId(id) ? taken.builds.find(b => b.id === id).value : valueOf(id))));
                const build = { id: `b${++this.buildSeq}`, cards: [card, ...taken.cards], value, owner: seat };
                this.builds.push(build);
                this.log(`${player.name}は${cardName(card)}で${value}の組を作りました`);
                this.emit({ type: 'play', seat, card, action, take: ordered, cards: taken.cards, build: structuredClone(build) });
            }
        }
        this.advance(seat);
        return ordered;
    }

    // 場から、バラの札と組を取り除く。{ cards: 札の一覧（組の札も）, builds: 取り除いた組 }
    removeFromTable(ids) {
        const builds = this.builds.filter(b => ids.includes(b.id));
        const looseCards = this.table.filter(c => ids.includes(c));
        this.table = this.table.filter(c => !ids.includes(c));
        this.builds = this.builds.filter(b => !ids.includes(b.id));
        return { cards: [...looseCards, ...builds.flatMap(b => b.cards)], builds };
    }


    // ---- 進行 ----

    startRound() {
        this.round++;
        this.deck = shuffle([...DECK], this.random);
        this.table = this.deck.splice(0, TABLE_START);
        this.builds = [];
        this.buildSeq = 0;
        this.players.forEach(p => { p.captured = []; p.hand = []; });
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
        this.players.forEach(p => { p.hand = sortCards(this.deck.splice(0, HAND_SIZE)); });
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

    // ラウンドの終わり：場に残った札（組の札も）は最後に取った人のもの。点を数えて足す
    finishRound() {
        const rest = [...this.table, ...this.builds.flatMap(b => b.cards)];
        if (rest.length > 0 && this.lastCapturer !== null) {
            const owner = this.players[this.lastCapturer];
            owner.captured.push(...rest);
            this.gone.push(...rest);
            this.table = [];
            this.builds = [];
            this.log(`${owner.name}が場に残った札${rest.length}枚を取りました`);
            this.emit({ type: 'sweep', seat: this.lastCapturer, cards: rest });
        }
        const details = scoreRound(this.players.map(p => p.captured));
        this.players.forEach((p, i) => { p.score += details.points[i]; });
        this.history.push([...details.points]);
        this.lastRound = { round: this.round, details: structuredClone(details) };
        this.turn = null;
        this.emit({ type: 'roundEnd', round: this.round, details: structuredClone(details), scores: this.players.map(p => p.score) });
        this.log(`第${this.round}ラウンドが終わりました（${this.players.map((p, i) => `${p.name}+${details.points[i]}`).join('・')}）`);
        const scores = this.players.map(p => p.score);
        const top = Math.max(...scores);
        const leaders = scores.filter(s => s === top).length;
        if ((top >= this.options.target && leaders === 1) || this.round >= MAX_ROUNDS) return this.endGame();
        this.startRound();
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score) });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            target: this.options.target,
            turn: this.turn,
            first: this.first,
            dealNo: this.dealNo,
            deckCount: this.deck.length,
            table: [...this.table],
            builds: structuredClone(this.builds),
            gone: [...this.gone],
            lastCapturer: this.lastCapturer,
            lastRound: this.lastRound ? structuredClone(this.lastRound) : null,
            history: this.history.map(points => [...points]),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                cards: p.captured.length, spades: p.captured.filter(isSpade).length, aces: p.captured.filter(isAce).length,
                big: p.captured.includes(BIG_CASSINO), little: p.captured.includes(LITTLE_CASSINO), score: p.score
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
