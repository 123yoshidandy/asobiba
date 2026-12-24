/**
 * 潜水艦さがしのゲームの進行（DOM に依存しない）
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる
 *
 * 1人用：動かない潜水艦（場所はシードから決まる）を、少ない手数で爆雷を命中させて見つける
 * 2人対戦：探す側と潜る側。潜る側は場所を決め、探す側が1手打つたびに1〜2マス直進して方角だけを知らせる。
 *         役を入れ替えて2回遊び、少ない手数で見つけたほうの勝ち
 */

import { createSeed, createRandom } from './random.js';
import { answerOf, answerText, destinations, isCell, cellName, DIR_NAMES, QUERY_TYPES } from './rules.js';

export const SOLO_SIZES = { easy: 6, normal: 7, strong: 8 };
export const VERSUS_SIZE = 7;
export const VERSUS_LIMIT = 20;   // 1回に探せる手数
const MAX_LOGS = 200;
export const COMMAND_FIELDS = { place: ['cell'], sonar: ['cell'], bearing: ['cell', 'axis'], charge: ['cell'], move: ['cell'] };

export default class Game {
    // players: 1人（1人用）か2人（対戦）。options: { seed, difficulty（1人用の海の広さ）, first（先に探す席） }
    constructor(players, options = {}) {
        if (players.length !== 1 && players.length !== 2) throw new Error('人数は1人か2人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        const solo = players.length === 1;
        const difficulty = Object.hasOwn(SOLO_SIZES, options.difficulty) ? options.difficulty : 'normal';
        this.options = { seed, difficulty, first: options.first === 1 && !solo ? 1 : 0 };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.solo = solo;
        this.size = solo ? SOLO_SIZES[difficulty] : VERSUS_SIZE;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.results = [];   // 終わった回 [{ searcher, turns, found, history, track }]
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.startRound(0);
        if (solo) {
            this.sub = Math.floor(createRandom(seed)() * this.size * this.size);
            this.track = [this.sub];
            this.phase = 'search';
        }
    }

    startRound(round) {
        this.round = round;
        this.searcher = this.solo ? 0 : (this.options.first + round) % 2;
        this.sub = null;
        this.track = [];
        this.history = [];
        this.turns = 0;
        this.phase = 'place';
    }

    get subSeat() {
        return this.solo ? null : 1 - this.searcher;
    }

    // この回に探せる手数。2回目は、1回目に見つけた手数まで（それ以上は勝ちも引き分けもない）
    get limit() {
        if (this.solo) return null;
        const first = this.results[0];
        return this.round === 1 && first?.found ? first.turns : VERSUS_LIMIT;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        if (this.phase === 'search') return [this.searcher];
        return this.phase === 'place' || this.phase === 'move' ? [this.subSeat] : [];
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (!this.actors().includes(playerId)) return this.fail('あなたの番ではありません');
        if (!isCell(this.size, command.cell)) return this.fail('升目が正しくありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        let ok;
        if (command.type === 'place') ok = this.place(command.cell);
        else if (command.type === 'move') ok = this.move(command.cell);
        else ok = this.query(command);
        if (ok) this.commands.push({ playerId, command: recorded });
        return ok;
    }

    place(cell) {
        if (this.phase !== 'place') return this.fail('今は潜る場所を決められません');
        this.sub = cell;
        this.track = [cell];
        this.phase = 'search';
        this.log(`第${this.round + 1}回：${this.players[this.subSeat].name}が潜り、${this.players[this.searcher].name}が探します`);
        return true;
    }

    query({ type, cell, axis }) {
        if (this.phase !== 'search' || !QUERY_TYPES.includes(type)) return this.fail('今は調べられません');
        if (type === 'bearing' && axis !== 'x' && axis !== 'y') return this.fail('方位の向きが正しくありません');
        const query = type === 'bearing' ? { kind: type, cell, axis } : { kind: type, cell };
        const entry = { ...query, answer: answerOf(this.size, query, this.sub) };
        this.history.push(entry);
        this.turns++;
        const label = { sonar: 'ソナー', bearing: axis === 'x' ? '方位（左右）' : '方位（上下）', charge: '爆雷' }[type];
        this.log(`${this.turns}手目：${cellName(this.size, cell)}に${label} → ${answerText(entry)}`);
        if (entry.answer === 'hit') this.endRound(true);
        else if (!this.solo) {
            if (this.turns >= this.limit) this.endRound(false);
            else this.phase = 'move';
        }
        return true;
    }

    move(cell) {
        if (this.phase !== 'move') return this.fail('今は動けません');
        const found = destinations(this.size, this.sub).find(d => d.cell === cell);
        if (!found) return this.fail('まっすぐ1〜2マス先へ進みます');
        this.sub = cell;
        this.track.push(cell);
        this.history.push({ kind: 'move', dir: found.dir });
        this.log(`潜水艦が${DIR_NAMES[found.dir]}へ動いた`);
        this.phase = 'search';
        return true;
    }

    endRound(found) {
        if (this.solo) {
            this.results.push({ searcher: 0, turns: this.turns, found, history: this.history.slice(), track: this.track.slice() });
            this.phase = 'end';
            this.winners = [0];
            this.log(`${this.turns}手で見つけました`);
            return;
        }
        this.results.push({ searcher: this.searcher, turns: this.turns, found, history: this.history.slice(), track: this.track.slice() });
        this.log(found ? `${this.players[this.searcher].name}は${this.turns}手で見つけた` : `${this.players[this.searcher].name}は見つけられなかった`);
        if (this.round === 0) return this.startRound(1);
        this.phase = 'end';
        const [a, b] = this.results.map(r => (r.found ? r.turns : Infinity));
        this.winners = a === b ? [0, 1] : [this.results[a < b ? 0 : 1].searcher];
        this.log(a === b ? '引き分けです' : `${this.players[this.winners[0]].name}の勝ちです`);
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
