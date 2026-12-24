/**
 * 8切り（クレイジーエイト）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の戻し方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'8H'）。T は10。ジョーカーは使わない
 * 席は 0 から順に回る
 *
 * ルール
 * - 2〜4人。52枚を使う。2人は7枚、3〜4人は5枚を配り、残りを山札にして、1枚めくって場に置く（8がめくれたら山札の底へ戻して、めくり直す）
 * - 自分の番には、場の札と同じスートか同じ数字の札を1枚出す。8はいつでも出せて、次のスートを宣言する（8切り）
 * - 山札から、1番に1回、1枚引ける。出せる札があっても引ける（札の温存）。引いたあと、手札に出せる札があれば、出してもよい（出さずにパスもできる）。出せる札がなければ番が移る
 * - 出せる札があるときは、山札から引けない
 * - 手札を最初になくした人が、その局の勝ち。ほかの人は、手札に残った札が点になる（少ないほどよい）
 *   点：A は1点、2〜9はその数、10・J・Q・K は10点、8は50点
 * - 1局戦か3局戦（3局戦は、3局の点の合計が最も少ない人が勝ち。同じなら同着）
 *
 * 変わった遊び方（options。別々に選べる。指定のない保存と部屋は、今までの決まり）
 * - stack 重ねて出す：同じ数字の札は、まとめて何枚でも出せる（最初の1枚が出せればよい。最後の札が場の札になる）
 * - swap 手札の交換：7を出したら、選んだ相手と手札を交換する。10を出したら、全員が手札を次の席へ回す
 *   （何枚重ねても1回。出して手札がなくなった人は、そのまま局の勝ちで、交換しない）
 *
 * 細かい所は、次のように決めた
 * - 最初に出す人は、シードから決める。次の局は、1つ隣の席から始める
 * - 山札がなくなったら、場の一番上以外の札を切り直して山札にする（シードの乱数を使う）
 * - 山札も切り直す札もなく、だれも出せなくなったら、その局は終わり。手札の点が最も少ない人（同点なら全員）をその局の勝ちとする（blocked）。点は、全員が手札の分を受ける
 * - 山札も切り直す札もなく、出せる札もない人の番は、自動でパスになる
 * - 手札は、いつもスート・数字の順に並べる（並べ替えの操作はない）
 *
 * だれが何を知っているか：その席から見える情報だけが、ビュー（game-view.js）に入る。CPU とヒントもビューだけで決める
 * - lacks[席]：その席が持っていないと分かるスート（出せる札がないまま山札から引いたとき、場のスートの札がなかったと分かる）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SUITS = ['S', 'H', 'C', 'D'];     // 手札の並び順（黒・赤が交互）
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const ROUND_CHOICES = [1, 3];
export const WILD = '8';
export const EXCHANGE = '7';   // 手札の交換：相手と交換する札
export const ROTATE = 'T';     // 手札の交換：全員で回す札
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card', 'suit'], draw: [], pass: [] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const isWild = (card) => card[0] === WILD;
export const normalizeRounds = (value) => (Number(value) === 1 ? 1 : 3);

// 手札に残ったときの点
export function pointsOf(card) {
    const rank = rankOf(card);
    if (rank === WILD) return 50;
    if (rank === 'A') return 1;
    if ('TJQK'.includes(rank)) return 10;
    return Number(rank);
}
export const handPoints = (hand) => hand.reduce((sum, card) => sum + pointsOf(card), 0);

// 手札の並び：スートの順、同じスートの中は数字の順
const sortKey = (card) => SUITS.indexOf(suitOf(card)) * 13 + RANKS.indexOf(rankOf(card));
export const sortHand = (hand) => hand.sort((a, b) => sortKey(a) - sortKey(b));

// 場の札（top）と宣言されたスート（suit）に対して、card が出せるか
export const isPlayable = (card, top, suit) => isWild(card) || suitOf(card) === suit || rankOf(card) === rankOf(top);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: normalizeRounds(options.rounds) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        if (options.stack) this.options.stack = true;
        if (options.swap) this.options.swap = true;
        this.random = createRandom(seed);
        this.rounds = this.options.rounds;
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: []
        }));
        this.phase = 'play';          // play：遊んでいる / end：終わり
        this.round = 0;               // 今の局（0 から）
        this.first = 0;               // 今の局で最初に出す席
        this.turn = null;
        this.drawPile = [];
        this.discardPile = [];        // 一番上（最後）が場の札
        this.suit = null;             // 宣言されたスート（8を出したとき）か、場の札のスート
        this.drew = false;            // 今の番で、山札から引いたか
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
        return this.players[seat].hand.filter(card => isPlayable(card, this.top, this.suit));
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const handler = { play: this.play, draw: this.draw, pass: this.pass }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (command.type === 'play') {
            if (!isWild(command.card)) recorded.suit = null;
            if (command.more?.length) recorded.more = [...command.more];
            if (this.options.swap && rankOf(command.card) === EXCHANGE && Number.isInteger(command.target)) recorded.target = command.target;
        }
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', card, suit, more?, target? }：card を場に出す。8なら、suit に次のスートを宣言する
    // more：重ねて出す同じ数字の札（最後の札が場の札になる）。target：7で手札を交換する相手
    play(seat, { card, suit, more, target }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const me = this.players[seat];
        if (typeof card !== 'string' || !me.hand.includes(card)) return this.fail('その札は持っていません');
        if (!isPlayable(card, this.top, this.suit)) return this.fail('その札は出せません');
        if (isWild(card) && !SUITS.includes(suit)) return this.fail('次のスートを選んでください');
        const extra = more ?? [];
        if (!Array.isArray(extra) || (extra.length > 0 && !this.options.stack)) return this.fail('重ねては出せません');
        const cards = [card, ...extra];
        if (new Set(cards).size !== cards.length || !cards.every(c => me.hand.includes(c) && rankOf(c) === rankOf(card))) return this.fail('重ねて出せるのは、同じ数字の札だけです');
        const rest = me.hand.length - cards.length;
        const effect = !this.options.swap || rest === 0 ? null : rankOf(card) === EXCHANGE ? 'exchange' : rankOf(card) === ROTATE ? 'rotate' : null;
        if (effect === 'exchange' && (!Number.isInteger(target) || target === seat || !this.players[target])) return this.fail('手札を交換する相手を選んでください');

        cards.forEach(c => me.hand.splice(me.hand.indexOf(c), 1));
        this.discardPile.push(...cards);
        const top = cards.at(-1);
        this.suit = isWild(top) ? suit : suitOf(top);
        this.drew = false;
        const out = me.hand.length === 0;
        this.log(isWild(card) ? `${me.name}が8を${cards.length > 1 ? `${cards.length}枚` : ''}出して、${SUIT_NAMES[suit]}にした` : `${me.name}が${cards.map(cardText).join('・')}を出した`);
        this.emit({ type: 'play', seat, card: top, ...(cards.length > 1 && { cards }), suit: this.suit, out });
        if (effect === 'exchange') this.exchange(seat, target);
        if (effect === 'rotate') this.rotate(seat);
        if (out) this.endRound(seat, false);
        else this.nextTurn(seat);
        return true;
    }

    // 手札を交換する。持っていないと分かるスートは、手札に付いていく
    exchange(seat, target) {
        const [a, b] = [this.players[seat], this.players[target]];
        [a.hand, b.hand] = [b.hand, a.hand];
        [this.lacks[seat], this.lacks[target]] = [this.lacks[target], this.lacks[seat]];
        this.log(`${a.name}が${b.name}と手札を交換した`);
        this.emit({ type: 'exchange', seat, target });
    }

    // 全員が、手札を次の席へ回す
    rotate(seat) {
        const count = this.players.length;
        const hands = this.players.map(p => p.hand);
        const lacks = this.lacks;
        this.players.forEach((p, i) => { p.hand = hands[(i + count - 1) % count]; });
        this.lacks = this.players.map((_, i) => lacks[(i + count - 1) % count]);
        this.log('全員が手札を次の人へ回した');
        this.emit({ type: 'rotate', seat });
    }

    // { type: 'draw' }：山札から1枚引く（1番に1回。出せる札があっても、温存して引ける）
    draw(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.drew) return this.fail('山札から引くのは、1回だけです');
        if (!this.drawable()) return this.fail('山札がありません');

        if (this.drawPile.length === 0) this.reshuffle();
        const me = this.players[seat];
        // 引く前に出せる札がなかったなら、場のスートの札を持っていなかったと分かる（あったのに引いたときは、何も分からない）
        const hadPlayable = this.playable(seat).length > 0;
        const card = this.drawPile.pop();
        me.hand.push(card);
        sortHand(me.hand);
        this.lacks[seat] = hadPlayable ? [] : [this.suit];
        this.drew = true;
        const playable = isPlayable(card, this.top, this.suit);
        this.log(`${me.name}が山札から1枚引いた`);
        this.emit({ type: 'draw', seat, card, playable });
        // 引いた札も、もともとの手札も出せなければ、番が移る。出せる札があれば、出すかパスする
        if (this.playable(seat).length === 0) this.nextTurn(seat);
        return true;
    }

    // { type: 'pass' }：山札から引いたあと、札を出さずに番を移す
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.drew) return this.fail('山札から引いてからでないと、パスできません');
        // 引いた札を持ち続けるので、持っていないスートはもう言えない
        this.lacks[seat] = [];
        this.log(`${this.players[seat].name}は出さずにパス`);
        this.emit({ type: 'pass', seat });
        this.nextTurn(seat);
        return true;
    }

    // ---- 進行 ----

    // 局を始める：配って、場に1枚めくる
    startRound() {
        const count = this.players.length;
        const size = count === 2 ? 7 : 5;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => { p.hand = sortHand(deck.splice(0, size)); });
        // 8がめくれたら、山札の底へ戻して、めくり直す
        let starter = deck.pop();
        while (isWild(starter)) {
            deck.unshift(starter);
            starter = deck.pop();
        }
        this.drawPile = deck;
        this.discardPile = [starter];
        this.suit = suitOf(starter);
        this.drew = false;
        this.lacks = this.players.map(() => []);
        this.turn = (this.first + this.round) % count;
        this.log(this.rounds > 1 ? `第${this.round + 1}局を始めます` : '始めます');
        this.emit({ type: 'deal', round: this.round });
        this.settle();
    }

    // 次の席へ。出せる札も引ける札もない人は、自動でパスにする
    nextTurn(seat) {
        this.turn = (seat + 1) % this.players.length;
        this.drew = false;
        this.settle();
    }

    // 今の席が動けるまで、動けない席を飛ばす。全員が動けなくなったら、その局を終える
    settle() {
        const count = this.players.length;
        for (let guard = 0; guard < count; guard++) {
            if (this.playable(this.turn).length > 0 || this.drawable()) return;
            this.log(`${this.players[this.turn].name}は出せる札も引く札もなく、パス`);
            this.emit({ type: 'skip', seat: this.turn });
            this.turn = (this.turn + 1) % count;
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
            ...(this.options.stack && { stack: true }),
            ...(this.options.swap && { swap: true }),
            phase: this.phase,
            round: this.round,
            rounds: this.rounds,
            turn: this.turn,
            top: this.top,
            suit: this.suit,
            drawCount: this.drawPile.length,
            discardCount: this.discardPile.length,
            drew: this.drew,
            totals: [...this.totals],
            history: this.history.map(h => ({ winner: h.winner, blocked: h.blocked, points: [...h.points] })),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, total: this.totals[p.id] }))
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
