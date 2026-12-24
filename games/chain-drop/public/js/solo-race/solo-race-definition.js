// packages/solo-race-kit 0.3.3 からコピーしたファイル。ここでは直さず、packages/solo-race-kit で直してから同期する
/**
 * ひとり用のゲームを「同じ配牌で競う」オンライン対戦の定義（netplay-kit）を作る。ゲームの server/src/game-definition.js から呼ぶ
 *   import { GameError } from 'netplay-kit/server/room-service.js';
 *   import { createSoloRaceDefinition } from '../../public/js/solo-race/solo-race-definition.js';
 *   import adapter from '../../public/js/race-adapter.js';
 *   export default createSoloRaceDefinition({ GameError, adapter });
 * GameError を渡してもらうのは、画面の写しから netplay-kit のサーバーのファイルを import しないため
 * ロジックは solo-race.js、adapter の形もそのファイルの先頭のコメント
 */

import {
    createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, freezePlayer, endRace, standings, soloRaceView,
    toolStep, normalizeCpuLevel, GRACE_MS, DEFAULT_MAX_LOG_CHARS, DIFF_CHUNK
} from './solo-race.js';

export function createSoloRaceDefinition({ GameError, adapter, maxPlayers = 4 }) {
    const order = adapter.order ?? 'score';
    const tick = (game, now) => { game.clock = now - game.startAt; };

    return {
        minPlayers: 2,
        maxPlayers,
        allowCpu: true,
        rematch: 'host',
        // 差分送り（adapter.diffLog）なら、1回に届くのは増えた分だけ（DIFF_CHUNK まで）。ただし、まるごと（log）で送ってもよいので、短い記録の試験は通る
        maxMessageLength: Math.min(adapter.maxLogChars ?? DEFAULT_MAX_LOG_CHARS, adapter.diffLog ? DIFF_CHUNK : Infinity) + 512,
        // 配るシードは、全員が同じ配牌を自分の端末で遊ぶためのもの（隠していない。testOnline の検査から外す）
        notRandomKeys: ['deal.seed'],

        settings: {
            defaults: () => ({ ...adapter.settings.defaults(), cpuLevel: 'normal' }),
            validate(patch, current) {
                const { cpuLevel, ...rest } = { ...current, ...patch };
                let game;
                try {
                    game = adapter.settings.validate(rest);
                } catch (error) {
                    throw new GameError(error?.message || '設定が正しくありません');
                }
                return { ...game, cpuLevel: normalizeCpuLevel(cpuLevel) };
            }
        },

        create: ({ players, settings, random, now }) => createSoloRace({ adapter, players, settings, random, now }),

        view: (game, seat) => soloRaceView(game, seat, order),

        actions: {
            // 端末から届く操作は progress（ここまでの記録）・finish（ここで確定）だけ
            command(ctx) {
                const { game, seat, message } = ctx;
                const now = ctx.now();
                const checked = checkSoloRaceCommand(adapter, game, seat, message.command, now);
                if (!checked.ok) return ctx.reject(checked.error);
                tick(game, now);
                applySoloRaceCommand(game, seat, checked);
            }
        },

        isOver: (game) => game.phase === 'end',

        // 利用者ごとの記録（netplay-kit の stats.js）に渡す、席ごとの順位
        result: (game) => ({ ranks: standings(game, order).sort((a, b) => a.seat - b.seat).map(row => row.rank) }),

        // 制限時間＋猶予を過ぎたら、その時点の結果で終える（Lambda はタイマーを持たないので、届いたメッセージのたびに確かめる）
        deadline: (game) => (game.phase === 'playing' ? game.endsAt + GRACE_MS : null),
        onDeadline(ctx) {
            tick(ctx.game, ctx.now());
            endRace(ctx.game);
        },

        leaveEffect: 'stop', // 画面の確認・通知の文に使う：CPU は引き継がない
        // 対戦中に部屋を出た人（CPU に替えた人も）は、その時点の結果で確定する（切断は戻ってくるかもしれないので待つ）
        onPlayerGone(ctx, { seat, reason }) {
            const { game } = ctx;
            if (reason !== 'left' || game.phase !== 'playing') return ctx.ignore();
            tick(game, ctx.now());
            freezePlayer(game, seat, ctx.now());
        },

        // CPU の席は始めに結果を決めるので、ふだんは打たない
        // 試験の道具（test-kit の picker・online-e2e）が人の席を CPU にした写しで手を選ぶときだけ、記録をのばした操作を作る
        cpu: {
            needsStep: (game) => game.phase === 'playing' && game.players.some(p => p.isCPU && !p.plan && !p.left && p.finishedAt === null),
            step: (game, { random }) => toolStep(adapter, game, random),
            progress: (game) => game.commands.length
        }
    };
}
