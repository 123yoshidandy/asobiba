// packages/clock 1.0.6 からコピーしたファイル。ここでは直さず、packages/clock で直してから同期する
/**
 * 持ち時間を、盤のゲームに足すための共通の部品（進行・コントローラー・オンラインの定義）
 * DOM に依存しない。元は packages/clock。各ゲームの public/js/ へ写して使う（scripts/sync.mjs）
 *
 * ゲーム側は、Game・LocalGameController・オンラインの定義を、それぞれ withClock* で包むだけでよい
 * 持ち時間がないときは、元のクラス・定義と同じ動きをする（記録やビューに項目を足さない）
 * 時間切れは、時計が進んでいた席の負け
 */

import { normalizeClock, createClockSides, limitOf, spend } from './clock.js';

// 残りがこれより少ない CPU は「やさしい」で指す（読みを軽くして、時間切れを避ける）
export const CPU_HURRY_MS = 5000;

// 持ち時間の選び方（タイトル画面とロビー。書いた順に並べる）
// 切れ負けとフィッシャー（1手ごとに加算）。チェス・五目並べと同じ
export const FISCHER_PRESETS = {
    none: { label: 'なし', clock: null },
    '3m': { label: '3分', clock: { main: 180000 } },
    '5m': { label: '5分', clock: { main: 300000 } },
    '10m': { label: '10分', clock: { main: 600000 } },
    '3m+2s': { label: '3分+2秒', clock: { main: 180000, increment: 2000 } },
    '5m+5s': { label: '5分+5秒', clock: { main: 300000, increment: 5000 } }
};
// 切れ負けと秒読み。将棋と同じ
export const BYOYOMI_PRESETS = {
    none: { label: 'なし', clock: null },
    '3m': { label: '3分', clock: { main: 180000 } },
    '5m': { label: '5分', clock: { main: 300000 } },
    '10m': { label: '10分', clock: { main: 600000 } },
    '3m+10s': { label: '3分+10秒', clock: { main: 180000, byoyomi: 10000, periods: 1 } },
    '10m+30s': { label: '10分+30秒', clock: { main: 600000, byoyomi: 30000, periods: 1 } }
};

const presetClock = (presets, key) => (Object.hasOwn(presets, key) ? presets[key].clock : null);

// ビューに持ち時間を足す（時計がなければ何も足さない）。startedAt は手番が始まった時刻
export function addClockView(game, view, paused = false) {
    if (!game.clockConfig) return view;
    view.clock = {
        config: { ...game.clockConfig },
        sides: game.clock.map(side => ({ ...side })),
        running: game.clockSeat(),
        startedAt: game.turnStartedAt ?? null
    };
    view.clockPaused = paused;
    view.timedOut = game.timedOut ?? null;
    return view;
}

/**
 * ゲームの進行に持ち時間を足す
 * - options.clock：持ち時間の設定（clock.js）。記録には、手ごとにかかった時間（ms）を残す
 * - 時間切れは記録の { type: 'timeout' }（端末からは送れない）
 * - 時刻は timeNow()、手番が始まった時刻は turnStartedAt（どちらもコントローラーとサーバーが入れる）
 *
 * setup：時計を動かさない段階（駒を並べる時間など）があるゲームは、その段階かどうかを返す
 * timeoutFields：時間切れで終えるときに、ゲームの画面が読む項目を足す（勝ちの線を空にする、など）
 * finish：勝敗を phase・winner でなく別の形（state.result など）で持つゲームは、ここで勝ちの席を入れる
 */
export function withClock(Base, { setup = () => false, timeoutFields = () => ({}), endEvent = () => ({}), finish = null } = {}) {
    return class ClockedGame extends Base {
        constructor(players, options = {}) {
            const { clock, ...rest } = options ?? {};
            super(players, rest);
            this.setClock(clock);
        }

        // 持ち時間を使う（作った直後に1回だけ。時計なしなら何もしない）
        setClock(value) {
            const config = normalizeClock(value);
            if (!config) return;
            this.clockConfig = config;
            this.clock = createClockSides(config);
            this.turnStartedAt = null;
            this.timedOut = null;
            Object.defineProperty(this, 'timeNow', { value: () => Date.now(), writable: true, configurable: true });
            this.players.forEach((player, seat) => this.lightenCpu(player, seat));
        }

        // 残りが少ない CPU は「やさしい」にする。保存には、選んだ強さを残す（persist）
        lightenCpu(player, seat) {
            let level = player.cpuLevel;
            Object.defineProperty(player, 'cpuLevel', {
                enumerable: true,
                configurable: true,
                get: () => (player.isCPU && this.clockSeat() === seat && this.clockLimit() - this.elapsed() < CPU_HURRY_MS ? 'easy' : level),
                set: (value) => { level = value; }
            });
            Object.defineProperty(player, 'chosenLevel', { configurable: true, get: () => level });
        }

        // 時計が進んでいる席（時計なし・終わったあと・手番が1人に決まらない間は null）
        clockSeat() {
            if (!this.clockConfig || this.isOver() || setup(this)) return null;
            const actors = this.actors?.();
            if (!actors) return this.current;
            return actors.length === 1 ? actors[0] : null;
        }

        // 手番を始めてから、時間切れになるまでの時間（時計が進んでいなければ null）
        clockLimit() {
            const seat = this.clockSeat();
            return seat === null ? null : limitOf(this.clockConfig, this.clock[seat]);
        }

        // 手番を始めてからの時間
        elapsed() {
            return this.clockConfig && this.turnStartedAt !== null ? Math.max(0, this.timeNow() - this.turnStartedAt) : 0;
        }

        // 手番を始めて elapsed ミリ秒たったら、時間切れか
        isFlagged(elapsed = this.elapsed()) {
            const limit = this.clockLimit();
            return limit !== null && elapsed >= limit;
        }

        applyCommand(playerId, command, elapsed) {
            if (!this.clockConfig) return super.applyCommand(playerId, command);
            const seat = this.clockSeat();
            const ms = Math.max(0, Math.round(elapsed ?? this.elapsed()) || 0);
            if (seat !== null && ms >= this.clockLimit()) {
                this.lastError = '時間切れです';
                return false;
            }
            const count = this.commands.length;
            const ok = super.applyCommand(playerId, command);
            if (ok && this.commands.length > count) {
                this.commands.at(-1).ms = ms;
                if (seat !== null) {
                    // 加算は、手番が相手に移った（対局が終わった）ときだけ
                    this.clock[seat] = spend(this.clockConfig, this.clock[seat], ms, { increment: this.clockSeat() !== seat }).side;
                }
                if (this.turnStartedAt !== null) this.turnStartedAt = this.timeNow();
            }
            return ok;
        }

        // 時間切れで終える。seat は時計が進んでいる席
        timeout(seat, elapsed) {
            this.lastError = null;
            const ms = Math.max(0, Math.round(elapsed) || 0);
            if (seat === null || seat !== this.clockSeat() || ms < this.clockLimit()) {
                this.lastError = '時間切れにできません';
                return false;
            }
            this.clock[seat] = { main: 0, periods: 0 };
            this.commands.push({ playerId: seat, command: { type: 'timeout' }, ms });
            const winner = 1 - seat;
            this.timedOut = seat;
            if (finish) finish(this, winner);
            else {
                this.phase = 'end';
                this.winner = winner;
                for (const key of ['winReason', 'endReason', 'reason']) {
                    if (key in this) this[key] = 'timeout';
                }
            }
            Object.assign(this, timeoutFields(this, winner));
            this.log?.(`終わり：${this.players[winner].name}の勝ち（${this.players[seat].name}の時間切れ）`);
            const event = { type: 'end', winner, reason: 'timeout', ...endEvent(this, winner) };
            if (this.pushEvent) this.pushEvent(event);
            else this.emit?.(event);   // エンジンを持つゲームは emit
            return true;
        }

        persist() {
            const data = super.persist();
            if (!this.clockConfig) return data;
            data.options = { ...data.options, clock: { ...this.clockConfig } };
            data.players = data.players.map((p, i) => ('cpuLevel' in p ? { ...p, cpuLevel: this.players[i].chosenLevel } : p));
            return data;
        }

        // 記録から再現する。ms（かかった時間）のない記録は 0 として読む
        static replay(players, options, commands) {
            const game = new this(players, options);
            commands.forEach(({ playerId, command, ms = 0 }, index) => {
                const ok = command?.type === 'timeout' ? Boolean(game.clockConfig) && game.timeout(playerId, ms) : game.applyCommand(playerId, command, game.clockConfig ? ms : undefined);
                if (!ok) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            });
            return game;
        }
    };
}

const FLAG_SLACK_MS = 5;    // 時間切れのタイマーを、ちょうどの時刻より少しあとにする

/**
 * ローカル対局のコントローラーに持ち時間を足す
 * 元のコントローラーは、操作のたびに listeners.onUpdate を呼び、game・save・afterChange・cancelCpu・scheduleCpu を持つ
 * 「続きから」と待ったでは、その手番の時計は0から数え直す。時間切れで終わった対局は、待ったを使えない。CPU 戦では、アプリが隠れている間（pause〜resume）時計を止める
 */
export function withClockController(Base, { now = () => Date.now() } = {}) {
    const Clocked = class ClockedController extends Base {
        constructor(setup, listeners = {}) {
            let self = null;
            super(setup, { ...listeners, onUpdate: () => { self?.syncClock(); listeners.onUpdate?.(); } });
            self = this;
            this.wallNow = now;
            this.pausedAt = null;
            this.flagTimer = null;
            this.clockStopped = false;
            this.clockPausing = false;
            this.syncClock();
        }

        // 時計の今の時刻（止めている間は、止めた時刻のまま）
        clockNow() {
            return this.pausedAt ?? this.wallNow?.() ?? Date.now();
        }

        // ゲームに時刻を渡し、時間切れの時刻にタイマーを置き直す
        syncClock() {
            const game = this.game;
            if (!game.clockConfig) return;
            game.timeNow = () => this.clockNow();
            if (game.turnStartedAt === null) game.turnStartedAt = this.clockNow();
            clearTimeout(this.flagTimer);
            this.flagTimer = null;
            const limit = game.clockLimit();
            if (limit === null || this.pausedAt !== null || this.clockStopped) return;
            this.flagTimer = setTimeout(() => this.flag(), Math.max(0, limit - game.elapsed()) + FLAG_SLACK_MS);
        }

        // 時間を使い切っていたら、時間切れで終える
        flag() {
            const seat = this.game.clockSeat?.() ?? null;
            if (seat === null || this.clockStopped) return false;
            const elapsed = this.game.elapsed();
            if (!this.game.isFlagged(elapsed)) {
                this.syncClock();
                return false;
            }
            this.cancelCpu?.();
            this.game.timeout(seat, elapsed);
            this.afterChange();
            return true;
        }

        send(command, ...args) {
            if (this.game.clockConfig && this.game.isFlagged()) {
                this.flag();
                return false;
            }
            return super.send(command, ...args);
        }

        getView() {
            const view = addClockView(this.game, super.getView(), this.pausedAt !== null);
            if ('canUndo' in view && this.timeExpired()) view.canUndo = false;
            return view;
        }

        // 時間切れで終わった対局か（待ったで時間切れだけを取り消すと、持ち時間が戻ってしまう）
        timeExpired() {
            return this.game.timedOut !== null && this.game.timedOut !== undefined;
        }

        // アプリが隠れたら、CPU 戦の時計を止める（2人で遊ぶときと、時計なし・終わったあとは止めない）
        // 自分の pause() の中で stop() を呼ぶコントローラーもあるので、その間の stop() では時計を終わらせない
        pause() {
            this.clockPausing = true;
            try {
                super.pause?.();
            } finally {
                this.clockPausing = false;
            }
            if (this.pausedAt !== null || !this.game.players.some(p => p.isCPU) || (this.game.clockSeat?.() ?? null) === null) return;
            this.pausedAt = this.wallNow();
            clearTimeout(this.flagTimer);
            this.flagTimer = null;
            this.listeners.onUpdate?.();
        }

        resume() {
            super.resume?.();
            if (this.pausedAt === null) return;
            this.game.turnStartedAt += this.wallNow() - this.pausedAt;
            this.pausedAt = null;
            this.listeners.onUpdate?.();
        }

        stop() {
            if (!this.clockPausing) {
                this.clockStopped = true;
                clearTimeout(this.flagTimer);
                this.flagTimer = null;
            }
            super.stop();
        }
    };
    if (typeof Base.prototype.undo === 'function') {
        Clocked.prototype.undo = function (...args) {
            return this.timeExpired() ? false : Base.prototype.undo.apply(this, args);
        };
    }
    return Clocked;
}

/**
 * オンライン対戦の定義に持ち時間を足す（ロビーの設定 clock。時刻はサーバーが決める）
 * - 手番が始まった時刻を記録と一緒に保存し、操作が届いた時刻との差を、その手にかかった時間にする
 * - 時間切れは、次の操作が届いたときと、期限（deadline）で確かめる
 */
export function withClockDefinition(definition, presets = FISCHER_PRESETS) {
    const base = definition.settings;
    // 持ち時間を使い切っていたら、時間切れで終える。終えたら true
    const expire = (game, time) => {
        game.timeNow = () => time;
        const seat = game.clockSeat();
        if (seat === null || !game.isFlagged()) return false;
        game.timeout(seat, game.elapsed());
        game.turnStartedAt = time;
        return true;
    };
    return {
        ...definition,
        settings: {
            ...base,
            defaults: () => ({ ...base?.defaults?.(), clock: 'none' }),
            validate: (patch, current) => ({
                ...base?.validate?.(patch, current),
                clock: Object.hasOwn(presets, patch?.clock) ? patch.clock : current?.clock ?? 'none'
            })
        },
        create: (context) => {
            const game = definition.create(context);
            game.setClock(presetClock(presets, context.settings?.clock));
            if (game.clockConfig) game.turnStartedAt = context.now ?? 0;
            return game;
        },
        persist: (game) => ({ ...definition.persist(game), ...(game.clockConfig ? { turnStartedAt: game.turnStartedAt } : {}) }),
        restore: (saved, room) => {
            const game = definition.restore(saved, room);
            if (game.clockConfig) game.turnStartedAt = saved.turnStartedAt ?? null;
            return game;
        },
        view: (game, seat, options) => addClockView(game, definition.view(game, seat, options)),
        ...(definition.spectatorView ? { spectatorView: (game, options) => addClockView(game, definition.spectatorView(game, options)) } : {}),
        actions: {
            ...definition.actions,
            command: (context) => {
                if (context.game.clockConfig && expire(context.game, context.now())) return undefined;
                return definition.actions.command(context);
            }
        },
        deadline: (game) => {
            const limit = game.clockConfig ? game.clockLimit() : null;
            return limit === null || game.turnStartedAt === null ? null : game.turnStartedAt + limit;
        },
        onDeadline: (context) => {
            if (!context.game.clockConfig || !expire(context.game, context.now())) return context.ignore();
            return undefined;
        },
        ...(definition.cpu ? {
            cpu: {
                ...definition.cpu,
                // 考えた時間も CPU の時計で使う
                step: (game, options = {}) => {
                    if (!game.clockConfig) return definition.cpu.step(game, options);
                    const started = Date.now();
                    const now = options.now ?? started;
                    if (expire(game, now)) return true;
                    game.timeNow = () => now + (Date.now() - started);
                    return definition.cpu.step(game, options);
                }
            }
        } : {})
    };
}
