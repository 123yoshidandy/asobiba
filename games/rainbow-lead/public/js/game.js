/**
 * にじの首位とりのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * phase：play → …（残り1人で回の終わり）→ roundEnd / end
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { DECK, COLORS, RULE_TEXTS, cardName, colorOf, isLeading, score } from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND = 7;
export const OPTIONS = [
    { key: 'wins', label: '勝負', default: '1', values: [{ value: '1', label: '1回' }, { value: '3', label: '3勝先取' }] }
];

export const COMMAND_FIELDS = { play: ['palette', 'canvas'], fold: [], next: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel, wins }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, wins: options.wins === '3' ? '3' : '1' };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, wins: 0, hand: [], palette: [], out: false }));
        this.round = 0;
        this.last = null;          // 直前の手：{ seq, seat, type, palette, canvas }
        this.seq = 0;
        this.winners = [];
        this.roundWinner = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.setupRound();
    }

    setupRound() {
        this.round++;
        this.deck = shuffle([...DECK], this.random);
        for (const p of this.players) {
            p.hand = this.deck.splice(0, HAND).sort((a, b) => a - b);
            p.palette = this.deck.splice(0, 1);
            p.out = false;
        }
        this.canvas = 0;           // 決まりの色（0=赤）
        this.canvasCard = null;
        this.roundWinner = null;
        // いちばん勝っている人の次の人から
        const best = this.players.reduce((a, b) => (score(b.palette, 0) > score(a.palette, 0) ? b : a));
        this.turn = (best.id + 1) % this.players.length;
        this.phase = 'play';
        this.log(`第${this.round}回：${this.players[this.turn].name}から`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        if (this.phase === 'end') return [];
        if (this.phase === 'roundEnd') {
            const humans = this.players.filter(p => !p.isCPU).map(p => p.id);
            return humans.length ? humans : [this.turn];
        }
        return [this.turn];
    }

    // 残っている人の場（脱落した席は null）
    palettes() {
        return this.players.map(p => (p.out ? null : p.palette));
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (command.type !== 'next' && seat !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_play(seat, { palette, canvas }) {
        if (this.phase !== 'play') return this.fail('今は出せません');
        const p = this.players[seat];
        if (palette === null && canvas === null) return this.fail('札を選んでください');
        for (const card of [palette, canvas]) {
            if (card !== null && !p.hand.includes(card)) return this.fail('その札は持っていません');
        }
        if (palette === canvas) return this.fail('同じ札は2回使えません');
        const palettes = this.palettes();
        if (palette !== null) palettes[seat] = [...p.palette, palette];
        const rule = canvas === null ? this.canvas : colorOf(canvas);
        if (!isLeading(palettes, seat, rule)) return this.fail('それでは首位になれません');
        if (palette !== null) p.palette.push(palette);
        if (canvas !== null) {
            this.canvas = rule;
            this.canvasCard = canvas;
        }
        p.hand = p.hand.filter(c => c !== palette && c !== canvas);
        this.last = { seq: ++this.seq, seat, type: 'play', palette, canvas };
        this.log(`${p.name}：${palette === null ? '' : `場に${cardName(palette)}`}${palette !== null && canvas !== null ? '、' : ''}${canvas === null ? '' : `決まりを${COLORS[rule]}（${RULE_TEXTS[rule]}）に`}`);
        this.advance(seat);
        return true;
    }

    do_fold(seat) {
        if (this.phase !== 'play') return this.fail('今は降りられません');
        const p = this.players[seat];
        p.out = true;
        this.last = { seq: ++this.seq, seat, type: 'fold', palette: null, canvas: null };
        this.log(`${p.name}が脱落`);
        this.advance(seat);
        return true;
    }

    // 次の番へ。手札のない人は脱落。残り1人になったら回の終わり
    advance(seat) {
        const count = this.players.length;
        let from = seat;
        for (;;) {
            const alive = this.players.filter(p => !p.out);
            if (alive.length === 1) return this.endRound(alive[0]);
            let next = (from + 1) % count;
            while (this.players[next].out) next = (next + 1) % count;
            const p = this.players[next];
            if (p.hand.length) {
                this.turn = next;
                return undefined;
            }
            p.out = true;
            this.log(`${p.name}は手札がなくなり脱落`);
            from = next;
        }
    }

    endRound(winner) {
        winner.wins++;
        this.roundWinner = winner.id;
        this.turn = winner.id;
        this.log(`第${this.round}回は${winner.name}の勝ち`);
        if (winner.wins >= Number(this.options.wins)) {
            this.winners = [winner.id];
            this.phase = 'end';
            this.log(`ゲーム終了：${winner.name}の勝ち`);
            return;
        }
        this.phase = 'roundEnd';
    }

    do_next() {
        if (this.phase !== 'roundEnd') return this.fail('今は進めません');
        this.setupRound();
        return true;
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > 300) this.logDropped += this.logs.splice(0, this.logs.length - 300).length;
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
