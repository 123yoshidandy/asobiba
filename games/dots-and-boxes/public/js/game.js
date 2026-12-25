/**
 * ドット&ボックスの進行（2〜4人）
 * ルールの中身は rules.js。ここでは、席と最初の手番、操作の受け付けと記録、出来事の記録を受け持つ
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（最初の手番はシードから決まる）
 */

import { createSeed, createRandom } from './random.js';
import { createState, legalActions, applyAction, actionKey, edgeReason, completes, SIZES, PLAYER_COUNTS } from './rules.js';
import { withClock } from './clock-kit.js';

export { PLAYER_COUNTS, SIZES };
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { line: ['e'] };
export const DEFAULT_SIZE = 4;
const MAX_EVENTS = 80;

// 盤の大きさの選択肢（画面の「小・中・大」）
export const SIZE_LABELS = { 3: '小', 4: '中', 5: '大' };

class Game {
    // players: [{ name, isCPU }]（2〜4人）、options: { seed, size, misere（逆ルール。既定は入れない）, shape（'triangle'＝三角の盤、'hex'＝六角の盤。四角の盤のときは入れない） }
    constructor(players, options = {}) {
        if (!PLAYER_COUNTS.includes(players.length)) throw new Error('2人から4人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        const size = options.size ?? DEFAULT_SIZE;
        if (!SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
        if (options.misere !== undefined && typeof options.misere !== 'boolean') throw new Error('ルールが正しくありません');
        const misere = options.misere === true;
        if (options.shape !== undefined && options.shape !== 'triangle' && options.shape !== 'hex') throw new Error('盤の形が正しくありません');
        const shape = options.shape ?? 'square';
        this.options = { seed, size, ...(misere ? { misere } : {}), ...(shape !== 'square' ? { shape } : {}) };
        const random = createRandom(seed);
        this.first = Math.floor(random() * players.length);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.state = createState({ size, players: players.length, first: this.first, misere, shape });
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    get misere() {
        return this.options.misere === true;
    }

    get current() {
        return this.state.result ? null : this.state.current;
    }

    isOver() {
        return !!this.state.result;
    }

    get winners() {
        return this.state.result ? this.state.result.winners : null;
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    legalActions() {
        return legalActions(this.state);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (playerId !== this.current) return this.fail('あなたの手番ではありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(k => { if (command[k] !== undefined && command[k] !== null) recorded[k] = command[k]; });
        const reason = edgeReason(this.state, recorded.e);
        if (reason) return this.fail(reason.code === 'drawn' ? 'その線はもう引かれています' : 'その線は引けません');
        const taken = completes(this.state, recorded.e);
        this.state = applyAction(this.state, { type: 'line', e: recorded.e });
        this.commands.push({ playerId, command: recorded });
        this.emit({ type: 'line', seat: playerId, e: recorded.e, taken });
        if (this.state.result) this.emit({ type: 'end', winners: [...this.state.result.winners] });
        return true;
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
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

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
const ClockedGame = withClock(Game, {
    finish: (game, winner) => {
        game.state = { ...game.state, result: { winners: [winner], scores: [...game.state.scores] } };
    },
    endEvent: (game, winner) => ({ winners: [winner] })
});

// 時計は2人分なので、3人・4人の対局では持ち時間を使わない
export default class TimedGame extends ClockedGame {
    setClock(value) {
        if (this.players.length === 2) super.setClock(value);
    }
}

export { actionKey };
