/**
 * ラブレター（2019 年の改訂版）のゲーム本体
 * DOM に依存しない。操作は applyCommand(seat, command) の 1 か所から受け付け、受け付けた操作だけを commands に記録する
 * Game.replay(players, options, commands) で、同じ状態を作り直せる（山札もシード付きの乱数で切る）
 *
 * 操作：
 *   { type: 'play', card, target, guess }  手札から card（値）を出す。target：選ぶ人（選べる人がいなければ null）、guess：兵士で言い当てる値
 *   { type: 'keep', card, bottom }        宰相：残す 1 枚と、山札の下に戻す順（bottom の最後が一番下）
 *   { type: 'redraw', redraw }            追加の役：大司教に当てられた人が、引き直すかを決める
 * 追加の役（options.premium。5〜8人の32枚）では、2人を選ぶカードは target2 も持つ。guess はいつも「数」
 *
 * 隠された情報：手札・山札・伏せて除外したカード。誰が何を知っているかを knowledge[見た人][持ち主] に持ち、
 * ビューでは自分の知っていることだけを渡す（イベントの secret も、関係者にだけ渡す）
 */

import { createRandom, createSeed, shuffle } from './random.js';
import {
    fullDeck, TOKENS_TO_WIN, PREMIUM_TOKENS, usesPremium, numberOf, choosesPlayer, targetCount, needsNumber, guessNumbers,
    TARGETS_ANY, GUARD, PRIEST, BARON, HANDMAID, PRINCE, CHANCELLOR, KING, COUNTESS, PRINCESS, SPY,
    BISHOP, DOWAGER, CONSTABLE, COUNT, SYCOPHANT, BARONESS, CARDINAL, JESTER, ASSASSIN
} from './cards.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
const STANDARD_MAX = 6;
const EVENT_KEEP = 300;

export default class Game {
    // players: [{ name, isCPU }] / options: { seed, cpuLevel }（cpuLevel などは記録と一緒に残すだけ）
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は ${MIN_PLAYERS}〜${MAX_PLAYERS} 人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { ...options, seed };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: p.name, isCPU: !!p.isCPU, tokens: 0 }));
        this.premium = usesPremium(players.length, this.options.premium);
        if (!this.premium && players.length > STANDARD_MAX) throw new Error('7人からは追加の役が必要です');
        if (this.premium) this.options.premium = true;
        this.tokensToWin = this.premium ? PREMIUM_TOKENS : TOKENS_TO_WIN[players.length];
        this.round = 0;
        this.winner = null;
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.startRound(Math.floor(this.random() * players.length));
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ seat, command }, i) => {
            if (!game.applyCommand(seat, command)) throw new Error(`記録の ${i} 番目の操作を再現できません：${game.lastError}`);
        });
        return game;
    }

    get n() {
        return this.players.length;
    }

    isOver() {
        return this.phase === 'end';
    }

    addEvent(event) {
        this.eventSeq++;
        this.events.push({ seq: this.eventSeq, round: this.round, ...event });
        if (this.events.length > EVENT_KEEP) this.events.splice(0, this.events.length - EVENT_KEEP);
    }

    // ---------- ラウンド ----------

    startRound(starter) {
        this.round++;
        this.deck = shuffle(fullDeck(this.premium), this.random);
        this.jester = null;      // 吟遊詩人 { by, target }
        this.forced = null;      // 取り巻きが指した人（次のカードだけ）
        this.redrawSeat = null;  // 大司教に当てられて、引き直すか決める人
        // 1 枚を伏せて除外する。2 人なら、さらに 3 枚を表にして除外する
        this.setAside = this.deck.pop();
        this.faceUp = this.n === 2 ? [this.deck.pop(), this.deck.pop(), this.deck.pop()] : [];
        this.hands = this.players.map(() => []);
        this.discards = this.players.map(() => []);
        this.out = this.players.map(() => false);
        this.protected = this.players.map(() => false);
        this.knowledge = this.players.map(() => this.players.map(() => null));
        this.addEvent({ type: 'round', starter, faceUp: [...this.faceUp] });
        for (let i = 0; i < this.n; i++) {
            const seat = (starter + i) % this.n;
            this.hands[seat].push(this.deck.pop());
        }
        this.current = starter;
        this.startTurn();
    }

    startTurn() {
        this.protected[this.current] = false;
        const card = this.deck.pop();
        this.hands[this.current].push(card);
        this.phase = 'play';
        this.addEvent({ type: 'draw', seat: this.current, secret: { to: [this.current], card } });
    }

    num(card) {
        return numberOf(card, this.premium);
    }

    // 次に操作する席（大司教に当てられた人が決めている間は、その人）
    actor() {
        return this.phase === 'redraw' ? this.redrawSeat : this.current;
    }

    alive() {
        return this.players.filter(p => !this.out[p.id]).map(p => p.id);
    }

    nextAlive(seat) {
        for (let i = 1; i <= this.n; i++) {
            const s = (seat + i) % this.n;
            if (!this.out[s]) return s;
        }
        return seat;
    }

    endTurn() {
        if (this.alive().length <= 1 || this.deck.length === 0) {
            this.endRound();
            return;
        }
        // 追加の役：衛兵長で印がそろったら、ラウンドの途中でも勝ち
        if (this.premium && this.checkWin(true)) return;
        this.current = this.nextAlive(this.current);
        this.startTurn();
    }

    // 勝つのに要る数に届いた人が 1 人（同じ数で並ばない）なら、終局にして true
    checkWin(midRound = false) {
        const reached = this.players.filter(p => p.tokens >= this.tokensToWin);
        if (reached.length === 0) return false;
        const top = Math.max(...reached.map(p => p.tokens));
        const leaders = reached.filter(p => p.tokens === top);
        if (leaders.length !== 1) return false;
        this.winner = leaders[0].id;
        this.phase = 'end';
        // ラウンドの途中で印がそろったときも、結果の窓を出せるように知らせる
        if (midRound) {
            this.addEvent({
                type: 'roundEnd', midRound: true, winners: [this.winner], spy: null, setAside: null, sums: {}, byElimination: false,
                reveal: Object.fromEntries(this.alive().map(s => [s, this.hands[s][0]])), tokens: this.players.map(p => p.tokens)
            });
        }
        this.addEvent({ type: 'end', winner: this.winner });
        return true;
    }

    // 終わりに比べる数。追加の役：伯爵を捨てた数だけ足し、大司教は姫に負ける
    showdownScores(seats) {
        const score = s => this.num(this.hands[s][0] ?? 0) + (this.premium ? this.discards[s].filter(c => c === COUNT).length : 0);
        const scores = Object.fromEntries(seats.map(s => [s, score(s)]));
        const princess = seats.find(s => this.hands[s][0] === PRINCESS);
        if (this.premium && princess !== undefined) {
            seats.filter(s => this.hands[s][0] === BISHOP).forEach(s => { scores[s] = Math.min(scores[s], scores[princess] - 0.5); });
        }
        return scores;
    }

    // ラウンドの終わり：残った 1 人、または手札の一番大きい人（同じなら捨て札の合計。それも同じなら全員）が好意の印をもらう
    endRound() {
        const alive = this.alive();
        const sumOf = s => this.discards[s].reduce((a, c) => a + this.num(c), 0);
        let winners = alive;
        if (alive.length > 1) {
            const scores = this.showdownScores(alive);
            const best = Math.max(...alive.map(s => scores[s]));
            winners = alive.filter(s => scores[s] === best);
            if (winners.length > 1) {
                const bestSum = Math.max(...winners.map(sumOf));
                winners = winners.filter(s => sumOf(s) === bestSum);
            }
        }
        winners.forEach(s => { this.players[s].tokens++; });
        // スパイ：残っている人のうち、スパイを出したか捨てたのが 1 人だけなら、その人に 1 つ
        const spies = alive.filter(s => this.discards[s].includes(SPY));
        const spy = spies.length === 1 ? spies[0] : null;
        if (spy !== null) this.players[spy].tokens++;
        // 吟遊詩人：指した人が勝っていれば、出した人にも 1 つ
        const jester = this.jester && winners.includes(this.jester.target) ? this.jester.by : null;
        if (jester !== null) this.players[jester].tokens++;
        const reveal = Object.fromEntries(alive.map(s => [s, this.hands[s][0]]));
        // 同じ数のときに比べる、出したカードの合計（結果の窓に出す）
        const sums = Object.fromEntries(alive.map(s => [s, sumOf(s)]));
        this.addEvent({
            type: 'roundEnd', winners, spy, reveal, sums, setAside: this.setAside,
            tokens: this.players.map(p => p.tokens), byElimination: alive.length === 1,
            ...(this.premium ? { jester, scores: this.showdownScores(alive) } : {})
        });
        // 勝つのに要る数に届いた人が 1 人なら、その人の勝ち（同時に届いて同じ数なら、もう 1 ラウンド）
        if (this.checkWin()) return;
        const starter = winners.length === 1 ? winners[0] : winners[Math.floor(this.random() * winners.length)];
        this.startRound(starter);
    }

    // ---------- 操作 ----------

    // card を出すときに選べる人（選べる人がいなければ空。そのときは効果なしで出す）
    targetsFor(seat, card) {
        if (!choosesPlayer(card)) return [];
        const others = this.alive().filter(s => s !== seat && !this.protected[s]);
        const list = TARGETS_ANY.includes(card) ? [...others, seat].sort((a, b) => a - b) : others;
        if (list.length < targetCount(card)[0]) return [];
        if (this.forced === null) return list;
        // 取り巻き：指された人を選べないカードは、効果なし。2人まで選ぶカードは、指された人を必ず含める
        if (!list.includes(this.forced)) return [];
        return targetCount(card)[1] > 1 ? list : [this.forced];
    }

    // 大臣と、将軍か魔術師を一緒に持っていたら、大臣を出さなければならない
    mustPlayCountess(seat) {
        const hand = this.hands[seat];
        return hand.includes(COUNTESS) && (hand.includes(KING) || hand.includes(PRINCE));
    }

    validate(seat, command) {
        if (!command || typeof command !== 'object') return '操作の形が正しくありません';
        if (this.phase === 'end') return 'ゲームは終わっています';
        if (seat !== this.actor()) return '手番ではありません';
        const hand = this.hands[seat];
        if (command.type === 'redraw') {
            if (this.phase !== 'redraw') return '今は選べません';
            return typeof command.redraw === 'boolean' ? null : '引き直すかを選んでください';
        }
        if (command.type === 'keep') {
            if (this.phase !== 'chancellor') return '今は選べません';
            if (!hand.includes(command.card)) return '持っていないカードです';
            const rest = [...hand];
            rest.splice(rest.indexOf(command.card), 1);
            const bottom = command.bottom;
            if (!Array.isArray(bottom) || bottom.length !== rest.length || !bottom.every(Number.isInteger) || [...bottom].sort().join() !== [...rest].sort().join()) return '戻すカードが正しくありません';
            return null;
        }
        if (command.type !== 'play') return '知らない操作です';
        if (this.phase !== 'play') return '今は出せません';
        const { card } = command;
        if (!hand.includes(card)) return '持っていないカードです';
        if (card !== COUNTESS && this.mustPlayCountess(seat)) return '大臣を出さなければなりません';
        const targets = this.targetsFor(seat, card);
        const target = command.target ?? null;
        const target2 = command.target2 ?? null;
        const [min, max] = targetCount(card);
        if (targets.length === 0) {
            if (target !== null || target2 !== null) return '選べる人がいません';
        } else {
            if (!targets.includes(target)) return 'その人は選べません';
            if (target2 !== null && (max < 2 || target2 === target || !targets.includes(target2))) return 'その人は選べません';
            if (min === 2 && target2 === null) return '2人選んでください';
            if (this.forced !== null && target !== this.forced && target2 !== this.forced) return '指された人を選んでください';
        }
        if (needsNumber(card) && target !== null) {
            if (!guessNumbers(card, this.premium).includes(command.guess)) return card === GUARD ? '兵士以外のカードを言い当ててください' : '数を言ってください';
        }
        return null;
    }

    applyCommand(seat, command) {
        this.lastError = this.validate(seat, command);
        if (this.lastError) return false;
        if (command.type === 'keep') {
            const clean = { type: 'keep', card: command.card, bottom: [...command.bottom] };
            this.commands.push({ seat, command: clean });
            this.keep(seat, clean);
            return true;
        }
        if (command.type === 'redraw') {
            const clean = { type: 'redraw', redraw: command.redraw };
            this.commands.push({ seat, command: clean });
            this.redraw(seat, clean);
            return true;
        }
        const target = command.target ?? null;
        const target2 = command.target2 ?? null;
        const clean = { type: 'play', card: command.card, target, guess: needsNumber(command.card) && target !== null ? command.guess : null, ...(target2 === null ? {} : { target2 }) };
        this.commands.push({ seat, command: clean });
        this.play(seat, clean);
        return true;
    }

    // 手札の card を捨て札にする（出したとき・魔術師で捨てたとき・脱落したとき）
    discardFrom(seat, card) {
        const hand = this.hands[seat];
        hand.splice(hand.indexOf(card), 1);
        this.discards[seat].push(card);
        // その人の手札を知っていた人は、出したカードがそれなら、残りが分からなくなる
        this.players.forEach(o => { if (this.knowledge[o.id][seat] === card) this.knowledge[o.id][seat] = null; });
    }

    knockOut(seat, reason) {
        this.out[seat] = true;
        // 衛兵長：捨ててあった人が脱落すると、好意の印を1つもらう
        if (this.premium && this.discards[seat].includes(CONSTABLE)) {
            this.players[seat].tokens++;
            this.addEvent({ type: 'constable', seat });
        }
        const cards = [...this.hands[seat]];
        cards.forEach(c => this.discardFrom(seat, c));
        this.addEvent({ type: 'out', seat, cards, reason });
    }

    // 山札から 1 枚引く。尽きていたら、伏せて除外したカード（どちらもなければ null）
    drawCard(seat) {
        const fromSetAside = this.deck.length === 0;
        const card = fromSetAside ? this.setAside : this.deck.pop();
        if (fromSetAside) this.setAside = null;
        if (card !== null && card !== undefined) this.hands[seat].push(card);
        return { card, fromSetAside };
    }

    // seat の手札を捨てて、知っていた人の記憶を消す。姫なら脱落。そうでなければ引き直して、引いた内容を返す
    discardAndDraw(seat) {
        const discarded = this.hands[seat][0];
        this.discardFrom(seat, discarded);
        this.players.forEach(o => { if (o.id !== seat) this.knowledge[o.id][seat] = null; });
        if (discarded === PRINCESS) return { discarded, out: true };
        return { discarded, ...this.drawCard(seat) };
    }

    // 2人の手札を入れ替える。知っていた内容は札と一緒に移り、入れ替えた2人は渡した札を知っている
    swapHands(a, b) {
        const [x] = this.hands[a];
        const [y] = this.hands[b];
        this.hands[a] = [y];
        this.hands[b] = [x];
        this.players.forEach(o => {
            const k = this.knowledge[o.id];
            [k[a], k[b]] = [k[b], k[a]];
        });
        this.knowledge[a][b] = x;
        this.knowledge[b][a] = y;
        this.knowledge[a][a] = null;
        this.knowledge[b][b] = null;
        return [x, y];
    }

    play(seat, { card, target, guess, target2 = null }) {
        this.discardFrom(seat, card);
        this.addEvent({ type: 'play', seat, card, target, guess, ...(target2 === null ? {} : { target2 }) });
        this.forced = null; // 取り巻きの指定は、次の1枚だけ
        const mine = () => this.hands[seat][0];
        const theirs = () => this.hands[target][0];
        if (target === null && choosesPlayer(card)) {
            this.addEvent({ type: 'noEffect', seat, card });
        } else if (card === GUARD && this.premium && theirs() === ASSASSIN) {
            // 刺客：指した人が脱落し、刺客は捨てて引き直す
            this.addEvent({ type: 'assassin', seat: target, by: seat });
            this.knockOut(seat, 'assassin');
            const r = this.discardAndDraw(target);
            this.addEvent({ type: 'redrawn', seat: target, discarded: r.discarded, fromSetAside: r.fromSetAside, secret: { to: [target], card: r.card } });
        } else if (card === GUARD) {
            const hit = this.num(theirs()) === guess;
            this.addEvent({ type: 'guard', seat, target, guess, hit });
            if (hit) this.knockOut(target, 'guard');
        } else if (card === PRIEST) {
            this.knowledge[seat][target] = theirs();
            this.addEvent({ type: 'priest', seat, target, secret: { to: [seat], card: theirs() } });
        } else if (card === BARON || card === DOWAGER) {
            const a = mine();
            const b = theirs();
            const diff = (this.num(a) - this.num(b)) * (card === BARON ? 1 : -1);
            const loser = diff < 0 ? seat : diff > 0 ? target : null;
            this.knowledge[seat][target] = b;
            this.knowledge[target][seat] = a;
            this.addEvent({ type: card === BARON ? 'baron' : 'dowager', seat, target, loser, secret: { to: [seat, target], cards: { [seat]: a, [target]: b } } });
            if (loser !== null) this.knockOut(loser, card === BARON ? 'baron' : 'dowager');
        } else if (card === HANDMAID) {
            this.protected[seat] = true;
        } else if (card === PRINCE) {
            const discarded = theirs();
            this.discardFrom(target, discarded);
            this.players.forEach(o => { if (o.id !== target) this.knowledge[o.id][target] = null; });
            if (discarded === PRINCESS) {
                this.addEvent({ type: 'prince', seat, target, discarded });
                this.knockOut(target, 'princess');
            } else {
                // 山札が尽きていたら、伏せて除外したカードを引く
                const { card: drawn, fromSetAside } = this.drawCard(target);
                this.addEvent({ type: 'prince', seat, target, discarded, fromSetAside, secret: { to: [target], card: drawn } });
            }
        } else if (card === CHANCELLOR) {
            const k = Math.min(2, this.deck.length);
            if (k > 0) {
                const drawn = [];
                for (let i = 0; i < k; i++) drawn.push(this.deck.pop());
                this.hands[seat].push(...drawn);
                this.players.forEach(o => { if (o.id !== seat) this.knowledge[o.id][seat] = null; });
                this.phase = 'chancellor';
                this.addEvent({ type: 'chancellor', seat, count: k, secret: { to: [seat], cards: drawn } });
                return;
            }
        } else if (card === KING) {
            const [gave, got] = this.swapHands(seat, target);
            this.addEvent({ type: 'king', seat, target, secret: { to: [seat, target], gave, got } });
        } else if (card === PRINCESS) {
            this.knockOut(seat, 'princess');
        } else if (card === SYCOPHANT) {
            this.forced = target;
            this.addEvent({ type: 'sycophant', seat, target });
        } else if (card === JESTER) {
            this.jester = { by: seat, target };
            this.addEvent({ type: 'jester', seat, target });
        } else if (card === BARONESS) {
            const seen = [target, target2].filter(s => s !== null);
            seen.forEach(s => { this.knowledge[seat][s] = this.hands[s][0]; });
            this.addEvent({ type: 'baroness', seat, targets: seen, secret: { to: [seat], cards: Object.fromEntries(seen.map(s => [s, this.hands[s][0]])) } });
        } else if (card === CARDINAL) {
            this.swapHands(target, target2);
            const look = [target, target2].find(s => s !== seat);
            this.knowledge[seat][look] = this.hands[look][0];
            this.addEvent({ type: 'cardinal', seat, targets: [target, target2], look, secret: { to: [seat], card: this.hands[look][0] } });
        } else if (card === BISHOP) {
            const hit = this.num(theirs()) === guess;
            this.addEvent({ type: 'bishop', seat, target, guess, hit });
            if (hit) {
                this.players[seat].tokens++;
                this.knowledge[seat][target] = theirs();
                if (this.checkWin(true)) return;
                this.phase = 'redraw';
                this.redrawSeat = target;
                return;
            }
        }
        this.endTurn();
    }

    redraw(seat, { redraw }) {
        this.phase = 'play';
        this.redrawSeat = null;
        if (redraw) {
            const r = this.discardAndDraw(seat);
            this.addEvent({ type: 'redrawn', seat, discarded: r.discarded, fromSetAside: r.fromSetAside, secret: { to: [seat], card: r.card } });
            if (r.out) this.knockOut(seat, 'princess');
        } else {
            this.addEvent({ type: 'kept', seat });
        }
        this.endTurn();
    }

    keep(seat, { card, bottom }) {
        this.hands[seat] = [card];
        // bottom の最後が一番下になるように戻す
        bottom.forEach(c => this.deck.unshift(c));
        this.addEvent({ type: 'keep', seat, count: bottom.length });
        this.endTurn();
    }
}
