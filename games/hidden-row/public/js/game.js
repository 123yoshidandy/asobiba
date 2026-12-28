/**
 * アルゴのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * ルール
 * - 2〜4人。黒と白の 0〜11 の札（24枚）。2・3人は4枚ずつ、4人は3枚ずつ配る
 * - 自分の札は、数の小さい順に左から伏せて並べる。同じ数は、黒が左
 * - 番の人は山から1枚引く（数は本人だけが見る。色は全員に見える）。相手の伏せた札1枚の数を言い当てる
 *   - 当たり：その札は表になる。続けて当てるか、止めるかを選ぶ。止めると、引いた札を伏せて列に入れる
 *   - はずれ：引いた札を表にして列に入れる。山がないときは、自分の伏せた札から1枚を選んで表にする
 * - 全部表になった人は負け（脱落）。最後に残った人の勝ち
 *
 * 札の番号 id は 0〜23（数は id >> 1、色は id & 1。0 が黒、1 が白）。id の小さい順が、並べる順
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const VALUES = 12;
export const TILE_COUNT = VALUES * 2;
export const BLACK = 0;
export const WHITE = 1;
// オンライン対戦の持ち時間（ミリ秒。1回の操作ごと）
export const TURN_MS = 45000;
const MAX_LOGS = 300;

export const valueOf = (id) => id >> 1;
export const colorOf = (id) => id & 1;
export const colorName = (color) => (color === BLACK ? '黒' : '白');
export const tileId = (color, value) => value * 2 + color;
export const handSize = (players) => (players === 4 ? 3 : 4);

export const COMMAND_FIELDS = { guess: ['target', 'index', 'value', 'at'], stop: ['at'], reveal: ['index', 'at'], timeout: ['seats', 'at'] };
export const PLAYER_COMMANDS = ['guess', 'stop', 'reveal'];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, turnMs, startAt, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            turnMs: Number.isFinite(options.turnMs) && options.turnMs > 0 ? Math.floor(options.turnMs) : null,
            startAt: Number.isFinite(options.startAt) ? options.startAt : null
        };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        const random = createRandom(seed);
        this.deck = shuffle(Array.from({ length: TILE_COUNT }, (_, i) => i), random);
        // 札：{ id, open（表か）, not（はずれと分かった数） }。列は id の小さい順
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            row: this.deck.splice(0, handSize(players.length)).sort((a, b) => a - b).map(tile => ({ id: tile, open: false, not: [] }))
        }));
        this.turn = Math.floor(random() * this.players.length);
        this.turns = 0;
        this.drawn = null;      // 番の人が引いた札の id
        this.phase = 'guess';   // guess：当てる / decide：当たったあと / penalty：山がなくて自分の札を表にする / end
        this.outOrder = [];     // 脱落した順の席
        this.winners = [];
        this.last = null;       // 直前の出来事：{ seq, kind: 'hit'|'miss'|'stop'|'reveal', seat, target, index, color, value, added }（added は miss・stop で seat の列に入れた場所）
        this.seq = 0;
        this.clock = this.options.startAt;
        this.deadline = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[this.turn].name}から始めます`);
        this.drawn = this.deck.pop() ?? null;
        this.arm();
    }

    isOver() {
        return this.phase === 'end';
    }

    // ---- 見える範囲 ----

    alive(seat) {
        return this.players[seat].row.some(t => !t.open);
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    waitingHumans() {
        return this.actors().filter(id => !this.players[id].isCPU);
    }

    // seat から見える情報だけ（CPU とヒントは、これだけで決める）。seat が null なら、だれの伏せ札も見えない
    observe(seat) {
        return {
            seat,
            turn: this.turn,
            phase: this.phase,
            deckCount: this.deck.length,
            drawn: this.drawn === null ? null : { color: colorOf(this.drawn), id: seat === this.turn ? this.drawn : null },
            players: this.players.map(p => ({
                id: p.id,
                alive: this.alive(p.id),
                row: p.row.map(t => ({ color: colorOf(t.id), id: t.open || p.id === seat ? t.id : null, open: t.open, not: [...t.not] }))
            }))
        };
    }

    // ---- 操作 ----

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (command.type === 'timeout' ? playerId !== null : !this.players[playerId]) return this.fail('参加していません');
        if (command.type !== 'timeout' && playerId !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key] ?? null; });
        if (!Number.isFinite(recorded.at)) recorded.at = null;
        const before = this.clock;
        this.clock = recorded.at;
        if (!this[`do${command.type[0].toUpperCase()}${command.type.slice(1)}`](recorded)) {
            this.clock = before;
            return false;
        }
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    doGuess({ target, index, value }) {
        if (this.phase !== 'guess' && this.phase !== 'decide') return this.fail('今は当てられません');
        const rival = Number.isInteger(target) ? this.players[target] : null;
        if (!rival || target === this.turn) return this.fail('相手を選んでください');
        const tile = Number.isInteger(index) ? rival.row[index] : null;
        if (!tile || tile.open) return this.fail('伏せた札を選んでください');
        if (!Number.isInteger(value) || value < 0 || value >= VALUES) return this.fail('数は 0〜11 です');
        const me = this.players[this.turn];
        const color = colorOf(tile.id);
        const said = `${me.name}：${rival.name}の左から${index + 1}番目（${colorName(color)}）を「${value}」`;
        if (valueOf(tile.id) === value) {
            tile.open = true;
            this.log(`${said} → 当たり`);
            this.record({ kind: 'hit', target, index, color, value });
            if (!this.alive(target)) this.eliminate(target);
            if (this.phase !== 'end') {
                this.phase = 'decide';
                this.arm();
            }
            return true;
        }
        tile.not.push(value);
        this.log(`${said} → はずれ`);
        this.miss({ target, index, color, value });
        return true;
    }

    // はずれ：引いた札を表にして入れる。山がなければ、自分の札を選んで表にする
    miss(info) {
        this.record({ kind: 'miss', ...info });
        if (this.drawn !== null) {
            this.last.added = this.insert(true);   // 画面で、増えた札に印を付ける
            this.endTurn();
        } else {
            this.phase = 'penalty';
            this.arm();
        }
    }

    doStop() {
        if (this.phase !== 'decide') return this.fail('今は止められません');
        this.log(`${this.players[this.turn].name}は止める`);
        const added = this.drawn !== null ? this.insert(false) : null;
        this.record({ kind: 'stop', added });
        this.endTurn();
        return true;
    }

    doReveal({ index }) {
        if (this.phase !== 'penalty') return this.fail('今は表にできません');
        const tile = Number.isInteger(index) ? this.players[this.turn].row[index] : null;
        if (!tile || tile.open) return this.fail('伏せた札を選んでください');
        tile.open = true;
        this.log(`${this.players[this.turn].name}は ${colorName(colorOf(tile.id))}の ${valueOf(tile.id)} を表にする`);
        this.record({ kind: 'reveal', index, color: colorOf(tile.id), value: valueOf(tile.id) });
        if (!this.alive(this.turn)) this.eliminate(this.turn);
        if (this.phase !== 'end') this.endTurn();
        return true;
    }

    // 時間切れ：当てる番ははずれと同じ、続けるかは止める、表にする番は左の伏せ札
    doTimeout({ seats }) {
        if (!Array.isArray(seats) || seats.length !== 1 || seats[0] !== this.turn) return this.fail('操作を待っている人ではありません');
        this.log(`${this.players[this.turn].name}は時間切れ`);
        if (this.phase === 'decide') return this.doStop();
        if (this.phase === 'guess') {
            this.miss({ target: null, index: null, color: null, value: null });
            return true;
        }
        return this.doReveal({ index: this.players[this.turn].row.findIndex(t => !t.open) });
    }

    // 引いた札を、数の順の場所に入れる。戻り値は、入れた場所（左から0）
    insert(open) {
        const row = this.players[this.turn].row;
        const at = row.findIndex(t => t.id > this.drawn);
        const place = at < 0 ? row.length : at;
        row.splice(place, 0, { id: this.drawn, open, not: [] });
        if (open) this.log(`${this.players[this.turn].name}は引いた札（${colorName(colorOf(this.drawn))}の ${valueOf(this.drawn)}）を表にして入れる`);
        this.drawn = null;
        return place;
    }

    record(event) {
        this.last = { seq: ++this.seq, seat: this.turn, target: null, index: null, color: null, value: null, ...event };
    }

    eliminate(seat) {
        this.outOrder.push(seat);
        this.log(`${this.players[seat].name}は全部表になった`);
        const left = this.players.filter(p => this.alive(p.id));
        if (left.length === 1) {
            this.winners = [left[0].id];
            this.phase = 'end';
            this.deadline = null;
            this.log(`ゲーム終了：${left[0].name}の勝ち`);
        }
    }

    endTurn() {
        do this.turn = (this.turn + 1) % this.players.length; while (!this.alive(this.turn));
        this.turns++;
        this.phase = 'guess';
        this.drawn = this.deck.pop() ?? null;
        this.arm();
    }

    arm() {
        const ms = this.options.turnMs;
        this.deadline = this.phase !== 'end' && ms && this.clock !== null && this.clock !== undefined ? this.clock + ms : null;
    }

    // ---- 道具 ----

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
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}
