/**
 * インカの黄金のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（山札の並びはシードから決まる）
 *
 * ルール
 * - 3〜6人。探検を5回行い、持ち帰った宝の多い人の勝ち（同じなら引き分けで、どちらも勝ち）
 * - 山札は、宝の札15枚（1〜15）と、災いの札15枚（5種類が3枚ずつ）。探検のたびに、混ぜ直す
 * - 探検の最初の1枚は、全員で入ってすぐにめくる。そのあとは、札をめくる前に、残っている全員が同時に「進む」か「戻る」を決める
 * - 宝の札：残っている人で等しく分けて、手元（まだ自分のものではない）に置く。余りは道に残る
 * - 戻る人：道の余りを戻る人どうしで分け（余りは道に残る）、手元の宝と合わせて持ち帰る
 * - 災いの札：同じ種類が2枚出たら探検は終わり。残っていた人は、手元の宝を失う
 * - 全員が戻るか、同じ災いが2枚出たら、次の探検。災いで終わったときは、その2枚目の札を以後の探検から抜く
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
export const ROUNDS = 5;
export const TREASURES = Array.from({ length: 15 }, (_, i) => i + 1);
export const HAZARDS = ['rock', 'water', 'snake', 'bat', 'fire'];
export const HAZARD_NAMES = { rock: '落石', water: '鉄砲水', snake: '大蛇', bat: 'こうもりの群れ', fire: '噴き出す炎' };
export const HAZARD_COPIES = 3;
const MAX_LOGS = 200;
const MAX_EVENTS = 40; // 大きくなりすぎないように（オンラインでは毎回送る）
export const COMMAND_FIELDS = { choose: ['go'] };

// 札は { type: 'treasure', value } か { type: 'hazard', kind }
export const fullDeck = () => [
    ...TREASURES.map(value => ({ type: 'treasure', value })),
    ...HAZARDS.flatMap(kind => Array.from({ length: HAZARD_COPIES }, () => ({ type: 'hazard', kind })))
];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            saved: 0,          // 持ち帰った宝
            held: 0,           // 今の探検で手元にある宝
            inside: false      // 今の探検で、まだ遺跡の中にいるか
        }));
        this.removed = [];                        // 以後の探検から抜いた災いの札（kind の一覧）
        this.round = 0;
        this.rounds = ROUNDS;
        this.phase = 'choose';                    // choose：進むか戻るかを決める / end：終わり
        this.deck = [];                           // 末尾が一番上
        this.path = [];                           // この探検でめくった札
        this.pool = 0;                            // 道に残っている余り
        this.choices = this.players.map(() => null); // true：進む / false：戻る（そろうまで、ほかの人には見せない）
        this.history = [];                        // 探検ごとの精算の内訳
        this.tally = null;                        // 今の探検の内訳
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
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
        if (this.phase !== 'choose') return [];
        return this.players.filter(p => p.inside && this.choices[p.id] === null).map(p => p.id);
    }

    // playerId のプレイヤーの操作を受け付ける。断る操作は状態を変えない
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || command.type !== 'choose') return this.fail('今はその操作はできません');
        if (typeof command.go !== 'boolean') return this.fail('操作が正しくありません');
        if (!this.players[playerId].inside) return this.fail('もう遺跡の外に出ています');
        if (this.choices[playerId] !== null) return this.fail('もう決めています');
        this.commands.push({ playerId, command: { type: 'choose', go: command.go } });
        this.choices[playerId] = command.go;
        this.emit({ type: 'chosen', seat: playerId });
        if (this.actors().length === 0) this.resolve();
        return true;
    }

    // ---- 進行 ----

    startRound() {
        this.round++;
        const rest = fullDeck();
        this.removed.forEach(kind => rest.splice(rest.findIndex(c => c.kind === kind), 1));
        this.deck = shuffle(rest, this.random);
        this.path = [];
        this.pool = 0;
        this.players.forEach(p => { p.inside = true; p.held = 0; });
        this.choices = this.players.map(() => null);
        this.tally = this.players.map(p => ({ seat: p.id, split: 0, path: 0, banked: 0, lost: 0, left: null }));
        this.log(`${this.round}回目の探検を始めます`);
        this.emit({ type: 'round', round: this.round });
        this.reveal();
    }

    // 全員の選択が出そろった。戻る人を帰してから、残った人がいれば次の札をめくる
    resolve() {
        const choices = this.players.map(p => (p.inside ? this.choices[p.id] : null));
        this.choices = this.players.map(() => null);
        const leaving = this.players.filter(p => p.inside && choices[p.id] === false);
        let share = 0;
        if (leaving.length > 0) {
            share = Math.floor(this.pool / leaving.length);
            this.pool -= share * leaving.length;
            leaving.forEach(p => {
                const row = this.tally[p.id];
                row.path = share;
                row.banked = p.held + share;
                row.left = this.path.length;
                p.saved += row.banked;
                p.held = 0;
                p.inside = false;
            });
        }
        this.emit({ type: 'decide', choices, share, leaving: leaving.map(p => p.id) });
        if (leaving.length > 0) {
            this.log(`${leaving.map(p => p.name).join('・')}が戻りました（${leaving.map(p => `${p.name} ${this.tally[p.id].banked}`).join('、')}を持ち帰る）`);
        }
        if (this.players.every(p => !p.inside)) this.endRound(null);
        else this.reveal();
    }

    reveal() {
        const card = this.deck.pop();
        const inside = this.players.filter(p => p.inside);
        // 山札がなくなることは、ふつうは起きない。起きたら、残っている人は全員戻る
        if (!card) {
            inside.forEach(p => {
                this.tally[p.id].banked = p.held;
                this.tally[p.id].left = this.path.length;
                p.saved += p.held;
                p.held = 0;
                p.inside = false;
            });
            return this.endRound(null);
        }
        this.path.push(card);
        if (card.type === 'treasure') {
            const share = Math.floor(card.value / inside.length);
            const rest = card.value - share * inside.length;
            inside.forEach(p => { p.held += share; this.tally[p.id].split += share; });
            this.pool += rest;
            this.emit({ type: 'reveal', card: { ...card }, share, rest });
            this.log(`宝${card.value}：${inside.length}人で${share}ずつ、道に${rest}`);
            return;
        }
        this.emit({ type: 'reveal', card: { ...card } });
        this.log(`${HAZARD_NAMES[card.kind]}が現れました`);
        if (this.path.filter(c => c.kind === card.kind).length >= 2) this.bust(card.kind);
    }

    bust(kind) {
        const lost = this.players.filter(p => p.inside);
        lost.forEach(p => {
            const row = this.tally[p.id];
            row.lost = p.held;
            row.left = this.path.length;
            p.held = 0;
            p.inside = false;
        });
        this.emit({ type: 'bust', kind, seats: lost.map(p => p.id), lost: lost.map(p => this.tally[p.id].lost) });
        this.removed.push(kind); // 抜くのは次の探検から（起きた場面の枚数の表示は、抜く前のまま）
        this.log(`${HAZARD_NAMES[kind]}が2枚目。${lost.map(p => `${p.name}は${this.tally[p.id].lost}`).join('、')}を失いました`);
        this.endRound(kind);
    }

    endRound(hazard) {
        const entry = { round: this.round, hazard, cards: this.path.length, players: this.tally.map(row => ({ ...row })) };
        this.history.push(entry);
        this.emit({ type: 'roundEnd', round: this.round, entry: structuredClone(entry) });
        if (this.round < ROUNDS) this.startRound();
        else this.endGame();
    }

    results() {
        return this.players.map(p => ({ seat: p.id, score: p.saved }));
    }

    endGame() {
        this.phase = 'end';
        this.players.forEach(p => { p.inside = false; });
        const best = Math.max(...this.players.map(p => p.saved));
        this.winners = this.players.filter(p => p.saved === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners] });
        this.log(`${this.winners.map(id => this.players[id].name).join('・')}の勝ちです`);
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // 全員に見せてよい状態。山札の並びと、決めた中身は入れない
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            rounds: this.rounds,
            path: this.path.map(c => ({ ...c })),
            pool: this.pool,
            deckLeft: this.deck.length,
            removed: [...this.removed],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, saved: p.saved, held: p.held, inside: p.inside,
                chosen: this.choices[p.id] !== null
            }))
        };
    }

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

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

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
