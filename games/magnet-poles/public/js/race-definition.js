// packages/puzzle-kit 0.12.4 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * オンライン対戦（早解きレース）の定義（netplay-kit）を作る。ゲームの server/src/game-definition.js から呼ぶ
 *   import { GameError } from 'netplay-kit/server/room-service.js';
 *   import { createRaceDefinition } from '../../public/js/race-definition.js';
 *   export default createRaceDefinition({ GameError });
 * GameError を渡してもらうのは、画面の写しから netplay-kit のサーバーのファイルを import しないため
 *
 * 同じ問題の組（このゲームの種類を N 問）を全員で解き、合計の時間が短い人が勝ち。ロジックは race.js
 * - 問題はサーバーが作って配る。シードはビューにも保存にも入れない（問題は見えてよい）
 * - 解けた盤面を端末から送り（submit）、サーバーが種類の check で確かめる。時間はサーバーの時刻で数える
 * - CPU は始めるときに、シード付きの乱数で解き終わる時刻を決める。対戦中に抜けた人の席は、その時点から CPU が解く
 */

import { createRace, applyRaceCommand, raceView, scheduleCpu, finishIfDone, nextIndex, standings, endByTimeLimit, defaultRaceSettings, RACE_COUNTS, createCoop, applyCoopItems, coopView, leaveCoop } from './race.js';
import { getType, DIFFICULTY_IDS } from './puzzles/registry.js';
import { normalizeLevel } from './cpu-player.js';
import { VARIANTS, normalizeVariant, COOP } from './puzzle-set.js';

// 協力の対戦か（昔の対戦には mode がないので、早解き）
const isCoop = (game) => game.mode === 'coop';

export function createRaceDefinition({ GameError }) {
    return {
        minPlayers: 2,
        maxPlayers: 4,
        allowCpu: true,
        rematch: 'host',
        maxMessageLength: 16384, // 解けた盤面（15×15 など）を送るため

        // 協力のある種類は観戦できる（協力は同じ盤、早解きは途中の盤面を含まないビュー）
        ...(COOP ? { maxSpectators: 4, spectatorView: (game) => (isCoop(game) ? coopView(game, null) : raceView(game, -1)) } : {}),
        // 早解きは盤を見せられないので、観戦の一覧に出すのは協力の部屋だけ
        ...(COOP ? { canSpectate: (settings) => settings?.play === 'coop' } : {}),
        // 協力では、抜けた席は CPU に替わらない
        ...(COOP ? { leaveEffect: (settings) => (settings?.play === 'coop' ? 'stop' : 'cpu') } : {}),
        // CPU は協力では使わない
        ...(COOP ? { canStart: (lobby) => (lobby.settings?.play === 'coop' && lobby.players.some(p => p.isCPU && !p.left) ? '協力では CPU は使えません。CPU を外してください' : null) } : {}),

        settings: {
            defaults: defaultRaceSettings,
            validate(patch, current) {
                const next = { ...current, ...patch };
                if (!DIFFICULTY_IDS.includes(next.difficulty)) throw new GameError('難しさを選んでください');
                next.count = Number(next.count);
                if (!RACE_COUNTS.includes(next.count)) throw new GameError(`問題の数は ${RACE_COUNTS.join('・')} から選んでください`);
                if (VARIANTS && patch?.variant !== undefined && normalizeVariant(patch.variant) !== patch.variant) throw new GameError(`${VARIANTS.label}を選んでください`);
                // 昔の部屋の設定（hard など）も読めるように、今の3つに直す
                if (COOP && patch?.play !== undefined && !['race', 'coop'].includes(patch.play)) throw new GameError('遊び方を選んでください');
                return { difficulty: next.difficulty, count: next.count, cpuLevel: normalizeLevel(next.cpuLevel), ...(VARIANTS ? { variant: normalizeVariant(next.variant) } : {}), ...(COOP ? { play: next.play === 'coop' ? 'coop' : 'race' } : {}) };
            }
        },

        create: ({ players, settings, random, now }) => (COOP && settings.play === 'coop' ? createCoop : createRace)({ players, settings, random, now }),

        view: (game, seat) => (isCoop(game) ? coopView(game, seat) : raceView(game, seat)),

        actions: {
            // 早解きで端末から届く操作は submit（解けた盤面）・hint（ヒントを見た）・progress（解いている途中の盤面）だけ。代行などほかの形は断る
            // 協力は coop（入力をまとめたもの）だけ
            command(ctx) {
                const { game, seat, message } = ctx;
                const command = message.command;
                if (isCoop(game)) {
                    if (command?.type !== 'coop') return ctx.reject('受け付けない操作です');
                    const done = applyCoopItems(game, seat, command.items, ctx.now());
                    if (!done.ok) ctx.reject(done.error);
                    return;
                }
                if (!command || !['submit', 'hint', 'progress'].includes(command.type)) return ctx.reject('受け付けない操作です');
                // 断る理由を先に確かめてから変える（断るときは game を変えない）
                const copy = structuredClone(game);
                const result = applyRaceCommand(copy, seat, command, ctx.now());
                if (!result.ok) return ctx.reject(result.error);
                applyRaceCommand(game, seat, command, ctx.now());
            }
        },

        isOver: (game) => game.phase === 'end',

        // 利用者ごとの記録（netplay-kit の stats.js）に渡す、席ごとの順位
        // 協力は順位がない（終わるのは全部解けたときだけ）
        result: (game) => (isCoop(game) ? { coop: true, won: true } : { ranks: standings(game).sort((a, b) => a.seat - b.seat).map(row => row.rank) }),

        // 制限時間を過ぎたら、その時点の順位で終える（Lambda はタイマーを持たないので、届いたメッセージのたびに確かめる）
        deadline: (game) => (game.phase === 'playing' ? game.endsAt : null), // 協力の endsAt は null
        onDeadline(ctx) {
            endByTimeLimit(ctx.game);
        },

        // CPU は解き終わる時刻を始めに決めるので、ふだんは打たない
        // 決めていない CPU（時刻を決める前の席）だけ、次の問題の答えをすぐに送る（試験の道具が CPU に手を選ばせるときにも使う）
        cpu: {
            needsStep: (game) => !isCoop(game) && game.phase === 'playing' && game.players.some(p => p.isCPU && !p.left && nextIndex(p) >= 0 && p.solvedAt[nextIndex(p)] === null),
            step(game, { now }) {
                if (isCoop(game)) return false;
                const seat = game.players.findIndex(p => p.isCPU && !p.left && nextIndex(p) >= 0);
                if (seat < 0) return false;
                const player = game.players[seat];
                const index = nextIndex(player);
                const entry = game.puzzles[index];
                const { solution } = getType(entry.type).solve(entry.puzzle, 1);
                player.solvedAt[index] = Math.max(0, now - game.startAt, index ? player.solvedAt[index - 1] : 0);
                (player.boards ??= game.puzzles.map(() => null))[index] = solution;
                // 盤面も記録する（試験の道具がこの操作を端末から送り直す。CPU は問題ごとに1回なので、大きくならない）
                game.commands.push({ seat, command: { type: 'submit', index, state: solution }, at: player.solvedAt[index] });
                finishIfDone(game);
                return true;
            },
            progress: (game) => game.commands.length
        },

        // 対戦中に部屋を出た人の席は、その時点から CPU が解く（切断は戻ってくるかもしれないので待つ）
        onPlayerGone(ctx, { seat, reason }) {
            const { game } = ctx;
            if (reason !== 'left' || game.phase !== 'playing') return ctx.ignore();
            if (isCoop(game)) return leaveCoop(game, seat);
            const player = game.players[seat];
            player.isCPU = true;
            const at = Math.max(0, ctx.now() - game.startAt);
            const solved = player.solvedAt.filter(t => t !== null);
            scheduleCpu(game, seat, ctx.random, Math.max(at, ...solved));
            finishIfDone(game);
        }
    };
}
