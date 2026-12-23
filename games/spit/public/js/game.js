/**
 * スピット（2人で、手札を場の2つの山へ素早く出し切るトランプ）の、手番制にしたゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'8H'）。T は10。ジョーカーは使わない。席は 0 と 1
 *
 * ルール（本来はリアルタイムのゲームを、手番を交互にする形に翻案した）
 * - 52枚を26枚ずつ分ける。各自、手前に5列の「列」を作る（左から1枚・2枚・3枚・4枚・5枚。各列の一番上だけ表）。
 *   残りの11枚は、伏せた「山札」にする
 * - 各自の山札の一番上を1枚ずつめくって、真ん中の2つの「場の山」（左は席0・右は席1がめくる）の最初の札にする
 * - 自分の番には、列の一番上の札を、場の山の一番上と「数字が1つ違い」なら、その山に出せる（A と K はつながる）。
 *   出した列は、次の札が表になる。1回の番に、続けて何枚でも出せる（番の最初は、出せる札があれば必ず1枚出す）
 * - 出し終えるとき（1枚以上出したあと）は「番を終える」。出せる札がなくなったら、自動で番が移る
 *   どこで止めるかが腕の見せどころ（相手が出せない形で止める）
 * - 番の最初に出せる札がなければ、パスする（出せる札があるときは、パスできない）
 * - 2人が続けてパス（1枚も出せない番）をしたら、行き詰まり。それぞれが自分の山札の一番上をめくって、場の山に重ねる（席0は左、席1は右）
 * - 列の札を最初に全部出した人の勝ち
 * - 行き詰まって、どちらの山札もなくなったら、そこで終わり。列と山札に残った札が少ない人の勝ち（同じなら引き分け）
 *
 * 細かい所は、次のように決めた
 * - 最初に出す人は、シードから決める。以後は交互（パスも1回の番）
 * - 一方の山札だけがなくなったときは、残っている人だけがめくる（なくなった側は何も重ねない）
 * - 本来は、1回の勝負のあとに残りの札を配り直して続ける。ここでは1回で勝敗を決める
 * - 列の下の札と山札の中身は、ビューに入れない（枚数と、列の一番上の札だけを見せる）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const SEATS = 2;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const COLUMNS = 5;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
const MAX_LOGS = 400;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目（col：列 0〜4、pile：場の山 0〜1）
export const COMMAND_FIELDS = { play: ['col', 'pile'], pass: [], endTurn: [] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);

// 数字が1つ違い（A と K も）なら、重ねられる
export function adjacent(a, b) {
    const d = Math.abs(rankIndex(a) - rankIndex(b));
    return d === 1 || d === RANKS.length - 1;
}

export const SUIT_NAMES = { S: 'スペード', H: 'ハート', C: 'クラブ', D: 'ダイヤ' };

// ログに出す札（10 は T と書かない）
export function cardText(card) {
    return `${SUIT_NAMES[suitOf(card)]}の${rankOf(card) === 'T' ? '10' : rankOf(card)}`;
}

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed }
    constructor(players, options = {}) {
        if (players.length !== SEATS) throw new Error('人数は2人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cols: [], draw: []
        }));
        this.phase = 'play';        // play：遊んでいる / end：終わり
        this.turn = null;
        this.centers = [[], []];    // 場の2つの山（一番上が最後）
        this.passes = 0;            // 続けてパスした回数
        this.played = 0;            // 今の番に出した枚数
        this.flips = 0;             // 行き詰まって、山札をめくった回数
        this.winners = [];
        this.reason = null;         // 終わった理由：'empty'（列を出し切った）/ 'count'（山札もなくなった）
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

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' && this.turn !== null ? [this.turn] : [];
    }

    // seat の列の一番上の札（なければ null）
    topOf(seat, col) {
        return this.players[seat].cols[col]?.at(-1) ?? null;
    }

    pileTop(pile) {
        return this.centers[pile].at(-1) ?? null;
    }

    // seat が今出せる手 [{ col, pile }]
    playable(seat) {
        const moves = [];
        this.players[seat].cols.forEach((stack, col) => {
            if (stack.length === 0) return;
            const card = stack.at(-1);
            this.centers.forEach((_, pile) => {
                const top = this.pileTop(pile);
                if (top && adjacent(card, top)) moves.push({ col, pile });
            });
        });
        return moves;
    }

    // seat の残りの札（列と山札）
    remaining(seat) {
        const p = this.players[seat];
        return p.cols.reduce((n, stack) => n + stack.length, 0) + p.draw.length;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const handler = { play: this.play, pass: this.pass, endTurn: this.endTurn }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', col, pile }：col 列の一番上の札を、pile の山に出す
    play(seat, { col, pile }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const me = this.players[seat];
        if (!Number.isInteger(col) || col < 0 || col >= COLUMNS || me.cols[col].length === 0) return this.fail('その列には札がありません');
        if (!Number.isInteger(pile) || pile < 0 || pile >= this.centers.length) return this.fail('その山は選べません');
        const card = me.cols[col].at(-1);
        const top = this.pileTop(pile);
        if (!adjacent(card, top)) return this.fail('数字が1つ違う札だけ出せます');

        me.cols[col].pop();
        this.centers[pile].push(card);
        this.passes = 0;
        const out = me.cols.every(stack => stack.length === 0);
        this.log(`${me.name}が${cardText(card)}を${pile === 0 ? '左' : '右'}の山に出した`);
        this.emit({ type: 'play', seat, col, pile, card, out });
        this.played++;
        if (out) this.endGame([seat], 'empty');
        // 続けて出せる札がなければ、自動で番が移る
        else if (this.playable(seat).length === 0) this.changeTurn(seat);
        return true;
    }

    // { type: 'endTurn' }：1枚以上出したあと、番を終える
    endTurn(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.played === 0) return this.fail('1枚も出していないので、番を終えられません');
        this.log(`${this.players[seat].name}が番を終えた`);
        this.emit({ type: 'turnEnd', seat });
        this.changeTurn(seat);
        return true;
    }

    changeTurn(seat) {
        this.played = 0;
        this.turn = 1 - seat;
    }

    // { type: 'pass' }：出せる札がないときのパス
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.played > 0) return this.fail('出し終えるときは、「番を終える」を押します');
        if (this.playable(seat).length > 0) return this.fail('出せる札があるときは、パスできません');
        this.passes++;
        this.log(`${this.players[seat].name}は出せる札がなく、パス`);
        this.emit({ type: 'pass', seat });
        this.changeTurn(seat);
        if (this.passes >= 2) this.flip();
        return true;
    }

    // ---- 進行 ----

    // 配る：26枚ずつ。列は左から 1〜5 枚、残りは山札。山札の一番上を、場の山の最初の札にする
    deal() {
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.cols = Array.from({ length: COLUMNS }, (_, i) => deck.splice(0, i + 1));
            p.draw = deck.splice(0, 11);
        });
        this.players.forEach((p, seat) => { this.centers[seat].push(p.draw.pop()); });
        this.turn = Math.floor(this.random() * SEATS);
        this.log('始めます');
        this.emit({ type: 'deal', cards: this.centers.map(pile => pile[0]) });
    }

    // 2人が続けてパスした：山札の一番上をめくって、場の山に重ねる。どちらもなければ終わり
    flip() {
        this.passes = 0;
        if (this.players.every(p => p.draw.length === 0)) {
            const left = this.players.map((_, seat) => this.remaining(seat));
            const best = Math.min(...left);
            this.log('行き詰まって山札もないので、残りの札で決める');
            this.endGame(this.players.filter((_, seat) => left[seat] === best).map(p => p.id), 'count');
            return;
        }
        this.flips++;
        const cards = this.players.map((p, seat) => {
            if (p.draw.length === 0) return null;
            const card = p.draw.pop();
            this.centers[seat].push(card);
            return card;
        });
        this.log('2人とも出せないので、山札をめくった');
        this.emit({ type: 'flip', cards });
    }

    endGame(winners, reason) {
        this.phase = 'end';
        this.turn = null;
        this.reason = reason;
        this.winners = [...winners];
        const left = this.players.map((_, seat) => this.remaining(seat));
        const names = this.winners.map(id => this.players[id].name).join('・');
        this.log(this.winners.length === SEATS ? '終わり。引き分け' : reason === 'empty' ? `${names}が列を出し切って、勝ち` : `終わり。${names}の勝ち`);
        this.emit({ type: 'end', winners: [...this.winners], reason, left });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    // 列の下の札と山札の中身は入れない（枚数と、列の一番上だけ）
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            passes: this.passes,
            played: this.played,
            flips: this.flips,
            reason: this.reason,
            centers: this.centers.map(pile => ({ top: pile.at(-1) ?? null, count: pile.length })),
            players: this.players.map(p => ({
                id: p.id,
                name: p.name,
                isCPU: p.isCPU,
                cols: p.cols.map(stack => ({ count: stack.length, top: stack.at(-1) ?? null })),
                drawCount: p.draw.length,
                remaining: p.cols.reduce((n, stack) => n + stack.length, 0) + p.draw.length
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
