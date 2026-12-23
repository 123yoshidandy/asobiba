/**
 * マウマウのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の戻し方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'7H'）。T は10。ジョーカーは使わない
 * 席は 0 から順に回る
 *
 * ルール
 * - 2〜4人。32枚（7〜A）か52枚（2〜A）を使う（deckSize）。各自に5枚か7枚を配り（handSize）、残りを山札にして、1枚めくって場に置く
 * - 自分の番には、場の札と同じスートか同じ数字の札を1枚出す
 * - 特殊札：
 *   - 7：次の人は2枚引く。次の人が7を持っていれば、重ねて返せる（返すと4枚、6枚…と増えていき、返せなくなった人がまとめて引く）
 *   - 休み札（skipRank：8 か A）：次の人は1回休み（2人のときは、もう一度自分の番）
 *   - J：どの札にもいつでも出せて、次のスートを宣言する（ただし、7が重なっているときは出せない）
 * - 出せる札がないときは、山札から1枚引く。引いた札が出せるなら、出してもよい（出さずにパスもできる）。出せなければ番が移る
 *   出せる札があるときは、山札から引けない。7が重なっているときは、7を返すか、重なった枚数を引くかのどちらか（引いたら番が移る）
 * - 手札が1枚になる札を出すときは、「マウ」を宣言する（play の mau）。言い忘れたら、次の人が自分の番のはじめに「指摘」（catch）でき、
 *   言い忘れた人は2枚引く。次の人が出すか引くかしたあとは、もう指摘できない
 * - 手札を最初になくした人が、その局の勝ち。ほかの人は、手札に残った札が点になる（少ないほどよい）
 *   点：A は11点、J は20点、10・Q・K は10点、ほかはその数
 * - 1局戦か3局戦（3局戦は、3局の点の合計が最も少ない人が勝ち。同じなら同着）
 *
 * 細かい所は、次のように決めた
 * - 最初に出す人は、シードから決める。次の局は、1つ隣の席から始める
 * - 最初にめくった札が J・7・休み札なら、山札の底へ戻して、めくり直す（始まりは、ふつうの札から）
 * - 山札がなくなったら、場の一番上以外の札を切り直して山札にする（シードの乱数を使う）。7の罰で引く枚数が足りなければ、引ける分だけ引く
 * - 山札も切り直す札もなく、だれも出せなくなったら、その局は終わり。手札の点が最も少ない人（同点なら全員）をその局の勝ちとする（blocked）。
 *   点は、全員が手札の分を受ける。出せる札も引く札もない人の番は、自動でパスになる（7が重なっていたら、その罰はなくなる）
 * - J や 7 で上がってもよい（上がったあとの効果はない）
 * - 手札は、いつもスート・数字の順に並べる（並べ替えの操作はない）
 *
 * だれが何を知っているか：その席から見える情報だけが、ビュー（game-view.js）に入る。CPU とヒントもビューだけで決める
 * - lacks[席]：その席が持っていないと分かるスート（山札から引いたとき、場のスートの札がなかったと分かる）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SUITS = ['S', 'H', 'C', 'D'];     // 手札の並び順（黒・赤が交互）
export const ALL_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const SHORT_RANKS = ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const ROUND_CHOICES = [1, 3];
export const DECK_CHOICES = [32, 52];
export const HAND_CHOICES = [5, 7];
export const SKIP_CHOICES = ['8', 'A'];
export const WILD = 'J';
export const DRAW_RANK = '7';
export const DRAW_PENALTY = 2;       // 7を1枚出すごとに増える枚数
export const MAU_PENALTY = 2;        // マウの言い忘れを指摘されたときに引く枚数
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card', 'suit', 'mau'], draw: [], pass: [], catch: [] };

export const ranksFor = (deckSize) => (Number(deckSize) === 52 ? ALL_RANKS : SHORT_RANKS);
export const deckFor = (deckSize) => SUITS.flatMap(s => ranksFor(deckSize).map(r => r + s));
export const DECK = deckFor(52);

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const isWild = (card) => card[0] === WILD;
export const isDraw = (card) => card[0] === DRAW_RANK;
export const isSkip = (card, skipRank) => card[0] === skipRank;
export const normalizeRounds = (value) => (Number(value) === 1 ? 1 : 3);
export const normalizeDeckSize = (value) => (Number(value) === 52 ? 52 : 32);
export const normalizeHandSize = (value) => (Number(value) === 7 ? 7 : 5);
export const normalizeSkipRank = (value) => (value === 'A' ? 'A' : '8');

// 手札に残ったときの点
export function pointsOf(card) {
    const rank = rankOf(card);
    if (rank === 'A') return 11;
    if (rank === WILD) return 20;
    if ('TQK'.includes(rank)) return 10;
    return Number(rank);
}
export const handPoints = (hand) => hand.reduce((sum, card) => sum + pointsOf(card), 0);

// 手札の並び：スートの順、同じスートの中は数字の順
const sortKey = (card) => SUITS.indexOf(suitOf(card)) * 13 + ALL_RANKS.indexOf(rankOf(card));
export const sortHand = (hand) => hand.sort((a, b) => sortKey(a) - sortKey(b));

// 場の札（top）と宣言されたスート（suit）に対して、card が出せるか。pending：重なっている7の罰の枚数（あれば、7だけが出せる）
export function isPlayable(card, top, suit, pending = 0) {
    if (pending > 0) return isDraw(card);
    if (isWild(card) || suitOf(card) === suit) return true;
    return !isWild(top) && rankOf(card) === rankOf(top);
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds, deckSize, handSize, skipRank }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            rounds: normalizeRounds(options.rounds),
            deckSize: normalizeDeckSize(options.deckSize),
            handSize: normalizeHandSize(options.handSize),
            skipRank: normalizeSkipRank(options.skipRank)
        };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.rounds = this.options.rounds;
        this.deckSize = this.options.deckSize;
        this.handSize = this.options.handSize;
        this.skipRank = this.options.skipRank;
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: []
        }));
        this.phase = 'play';          // play：遊んでいる / end：終わり
        this.round = 0;               // 今の局（0 から）
        this.first = 0;               // 今の局で最初に出す席
        this.turn = null;
        this.drawPile = [];
        this.discardPile = [];        // 一番上（最後）が場の札
        this.suit = null;             // 宣言されたスート（J を出したとき）か、場の札のスート
        this.drew = false;            // 今の番で、山札から引いたか
        this.pending = 0;             // 重なっている7の罰の枚数
        this.mauMissed = null;        // マウを言い忘れて手札が1枚になった席（次の人が指摘できる）
        this.called = this.players.map(() => false); // マウを宣言して、手札が1枚の席
        this.lacks = this.players.map(() => []);
        this.totals = this.players.map(() => 0);
        this.history = [];            // 終わった局：{ winner, blocked, points }
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.first = Math.floor(this.random() * this.players.length);
        this.startRound();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' && this.turn !== null ? [this.turn] : [];
    }

    get top() {
        return this.discardPile.at(-1) ?? null;
    }

    // 山札から引ける（山札があるか、切り直せる札がある）
    drawable() {
        return this.drawPile.length > 0 || this.discardPile.length > 1;
    }

    // seat が今出せる札
    playable(seat) {
        return this.players[seat].hand.filter(card => isPlayable(card, this.top, this.suit, this.pending));
    }

    // seat が今、マウの言い忘れを指摘できる（自分の番のはじめで、前の人が言い忘れている）
    catchable(seat) {
        return this.phase === 'play' && seat === this.turn && this.mauMissed !== null && this.mauMissed !== seat;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const handler = { play: this.play, draw: this.draw, pass: this.pass, catch: this.catchMau }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (command.type === 'play') {
            if (!isWild(command.card)) recorded.suit = null;
            // マウは、手札が1枚になるときだけ意味がある
            recorded.mau = this.players[playerId].hand.length === 1 && !!command.mau;
        }
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', card, suit, mau }：card を場に出す。J なら、suit に次のスートを宣言する。手札が1枚になるなら、mau でマウを宣言する
    play(seat, { card, suit, mau }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const me = this.players[seat];
        if (typeof card !== 'string' || !me.hand.includes(card)) return this.fail('その札は持っていません');
        if (!isPlayable(card, this.top, this.suit, this.pending)) {
            return this.fail(this.pending > 0 ? '7が重なっているので、7を出すか、山札から引きます' : 'その札は出せません');
        }
        if (isWild(card) && !SUITS.includes(suit)) return this.fail('次のスートを選んでください');

        me.hand.splice(me.hand.indexOf(card), 1);
        this.discardPile.push(card);
        this.suit = isWild(card) ? suit : suitOf(card);
        this.drew = false;
        this.mauMissed = null;
        this.called[seat] = false;
        const out = me.hand.length === 0;
        const skip = !out && isSkip(card, this.skipRank);
        const declared = me.hand.length === 1 && !!mau;
        if (me.hand.length === 1) {
            if (declared) this.called[seat] = true;
            else this.mauMissed = seat;
        }
        if (isDraw(card) && !out) this.pending += DRAW_PENALTY;
        this.log(this.playText(me, card, suit, out));
        if (declared) this.log(`${me.name}が「マウ！」と宣言した`);
        this.emit({ type: 'play', seat, card, suit: this.suit, out, mau: declared, skip, pending: this.pending });
        if (out) this.endRound(seat, false);
        else this.nextTurn(seat, skip);
        return true;
    }

    playText(me, card, suit, out) {
        if (isWild(card)) return `${me.name}がJを出して、${SUIT_NAMES[suit]}にした`;
        if (out) return `${me.name}が${cardText(card)}を出した`;
        if (isDraw(card)) return `${me.name}が7を出した（罰は${this.pending}枚）`;
        if (isSkip(card, this.skipRank)) return `${me.name}が${cardText(card)}を出した（次の人は休み）`;
        return `${me.name}が${cardText(card)}を出した`;
    }

    // { type: 'draw' }：山札から引く。ふつうは1枚（出せる札がないときだけ）。7が重なっているときは、その枚数を引いて番が移る
    draw(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.drew) return this.fail('山札から引くのは、1回だけです');
        if (this.pending === 0 && this.playable(seat).length > 0) return this.fail('出せる札があるときは、山札から引けません');
        if (!this.drawable()) return this.fail('山札がありません');

        const me = this.players[seat];
        this.mauMissed = null;
        this.called[seat] = false;
        if (this.pending > 0) {
            const cards = this.takeCards(seat, this.pending);
            this.log(`${me.name}が7の罰で${cards.length}枚引いた`);
            this.pending = 0;
            this.lacks[seat] = [];
            this.emit({ type: 'draw', seat, cards, penalty: true, playable: false });
            this.nextTurn(seat);
            return true;
        }
        const [card] = this.takeCards(seat, 1);
        // 引く前は、場のスートの札を持っていなかった。引いた札は、出せなければそのスートではない
        this.lacks[seat] = [this.suit];
        this.drew = true;
        const playable = isPlayable(card, this.top, this.suit);
        this.log(`${me.name}が山札から1枚引いた`);
        this.emit({ type: 'draw', seat, cards: [card], penalty: false, playable });
        if (!playable) this.nextTurn(seat);
        return true;
    }

    // { type: 'pass' }：山札から引いた札を出さずに、番を移す
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.drew) return this.fail('出せる札があるときは、パスできません');
        // 引いた札を持ち続けるので、持っていないスートはもう言えない
        this.lacks[seat] = [];
        this.mauMissed = null;
        this.log(`${this.players[seat].name}は出さずにパス`);
        this.emit({ type: 'pass', seat });
        this.nextTurn(seat);
        return true;
    }

    // { type: 'catch' }：前の人がマウを言い忘れたことを指摘する。言い忘れた人は、2枚引く（番は続く）
    catchMau(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.catchable(seat)) return this.fail('指摘できる人がいません');
        const target = this.mauMissed;
        this.mauMissed = null;
        const cards = this.takeCards(target, MAU_PENALTY);
        this.called[target] = false;
        this.lacks[target] = [];
        this.log(`${this.players[seat].name}が、${this.players[target].name}のマウの言い忘れを指摘した。${this.players[target].name}は${cards.length}枚引く`);
        this.emit({ type: 'catch', seat, target, cards });
        // 指摘で山札が尽きると、手番の人が出せも引けもしないことがある（打てる手があれば、何も変わらない）
        this.settle();
        return true;
    }

    // ---- 進行 ----

    // seat の手札に、山札から count 枚（足りなければ引ける分だけ）足す。山札が尽きたら切り直す
    takeCards(seat, count) {
        const me = this.players[seat];
        const cards = [];
        for (let i = 0; i < count; i++) {
            if (this.drawPile.length === 0) {
                if (this.discardPile.length <= 1) break;
                this.reshuffle();
            }
            cards.push(this.drawPile.pop());
        }
        me.hand.push(...cards);
        sortHand(me.hand);
        return cards;
    }

    // 局を始める：配って、場に1枚めくる
    startRound() {
        const count = this.players.length;
        const deck = shuffle(deckFor(this.deckSize), this.random);
        this.players.forEach(p => { p.hand = sortHand(deck.splice(0, this.handSize)); });
        // J・7・休み札がめくれたら、山札の底へ戻して、めくり直す（ふつうの札しか残っていなければ、そのまま）
        const special = (card) => isWild(card) || isDraw(card) || isSkip(card, this.skipRank);
        let starter = deck.pop();
        for (let tries = 0; special(starter) && tries < deck.length; tries++) {
            deck.unshift(starter);
            starter = deck.pop();
        }
        this.drawPile = deck;
        this.discardPile = [starter];
        this.suit = suitOf(starter);
        this.drew = false;
        this.pending = 0;
        this.mauMissed = null;
        this.called = this.players.map(() => false);
        this.lacks = this.players.map(() => []);
        this.turn = (this.first + this.round) % count;
        this.log(this.rounds > 1 ? `第${this.round + 1}局を始めます` : '始めます');
        this.emit({ type: 'deal', round: this.round });
        this.settle();
    }

    // 次の席へ（skip なら、1人飛ばす）。出せる札も引ける札もない人は、自動でパスにする
    nextTurn(seat, skip = false) {
        const count = this.players.length;
        if (skip) {
            const skipped = (seat + 1) % count;
            this.log(`${this.players[skipped].name}は1回休み`);
            this.emit({ type: 'rest', seat: skipped });
        }
        this.turn = (seat + (skip ? 2 : 1)) % count;
        this.drew = false;
        // 自分が言い忘れたマウは、自分の番になっても指摘されない
        if (this.mauMissed === this.turn) this.mauMissed = null;
        this.settle();
    }

    // 今の席が動けるまで、動けない席を飛ばす。全員が動けなくなったら、その局を終える
    settle() {
        const count = this.players.length;
        for (let guard = 0; guard < count; guard++) {
            if (this.playable(this.turn).length > 0 || this.drawable()) return;
            this.log(`${this.players[this.turn].name}は出せる札も引く札もなく、パス`);
            this.emit({ type: 'skip', seat: this.turn });
            this.pending = 0;
            this.turn = (this.turn + 1) % count;
            if (this.mauMissed === this.turn) this.mauMissed = null;
        }
        this.endRound(null, true);
    }

    // 山札がなくなったとき：場の一番上以外を切り直して山札にする
    reshuffle() {
        const top = this.discardPile.pop();
        this.drawPile = shuffle(this.discardPile, this.random);
        this.discardPile = [top];
        this.log('山札がなくなったので、場の札を切り直した');
        this.emit({ type: 'reshuffle' });
    }

    // winner：手札をなくした席（だれも出せなくなって終わったときは null）
    endRound(winner, blocked) {
        const points = this.players.map(p => handPoints(p.hand));
        const best = Math.min(...points);
        const roundWinners = winner !== null ? [winner] : this.players.filter(p => points[p.id] === best).map(p => p.id);
        points.forEach((value, seat) => { this.totals[seat] += value; });
        this.history.push({ winner, blocked, points });
        const reveal = this.players.map(p => [...p.hand]);
        this.turn = null;
        this.pending = 0;
        this.mauMissed = null;
        this.log(blocked ? 'だれも出せなくなったので、この局は終わり' : `${this.players[winner].name}が手札をなくして、この局の勝ち`);
        this.emit({ type: 'roundEnd', round: this.round, winner, winners: roundWinners, blocked, points, reveal });
        if (this.round + 1 >= this.rounds) return this.endGame();
        this.round++;
        this.startRound();
    }

    endGame() {
        this.phase = 'end';
        this.turn = null;
        const best = Math.min(...this.totals);
        this.winners = this.players.filter(p => this.totals[p.id] === best).map(p => p.id);
        this.log(`終わり。${this.winners.map(id => this.players[id].name).join('・')}の勝ち`);
        this.emit({ type: 'end', winners: [...this.winners] });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            rounds: this.rounds,
            deckSize: this.deckSize,
            skipRank: this.skipRank,
            turn: this.turn,
            top: this.top,
            suit: this.suit,
            drawCount: this.drawPile.length,
            discardCount: this.discardPile.length,
            drew: this.drew,
            pending: this.pending,
            mauMissed: this.mauMissed,
            totals: [...this.totals],
            history: this.history.map(h => ({ winner: h.winner, blocked: h.blocked, points: [...h.points] })),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, total: this.totals[p.id], called: this.called[p.id] }))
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

export const SUIT_NAMES = { S: 'スペード', H: 'ハート', C: 'クラブ', D: 'ダイヤ' };

// ログに出す札（10 は T と書かない）
export function cardText(card) {
    return `${SUIT_NAMES[suitOf(card)]}の${rankOf(card) === 'T' ? '10' : rankOf(card)}`;
}
