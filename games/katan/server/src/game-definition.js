/**
 * オンライン対戦に差し込むゲームの定義（部屋の処理は netplay-kit（packages/netplay-kit）の共通部品が行う）
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る（他人の手札と発展カードは枚数だけ）
 *
 * リアルタイムモードの初期配置は早い者勝ちなので、CPU は操作のたびに一気に進めず、人間が場所を選ぶくらいの間を置いて1つずつ置く
 * CPU ごとに次に置いてよい時刻（cpuDueAt）を記録と一緒に保存し、期限（deadline）で置かせる
 * Lambda はタイマーを持てないので、期限は届いたメッセージのたびに確かめる（端末は、CPU が置いている間 ping を送る）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, MODES, MAPS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, setupCpuSeats, setupCpuDelay, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// 端末から送れる操作（proxy はサーバーだけが使う）
const PLAYER_COMMANDS = [
    'build', 'roll', 'moveRobber', 'discard', 'buyDevCard', 'playDev', 'cancelDev',
    'bankTrade', 'offerTrade', 'respondTrade', 'cancelTrade', 'endTurn'
];

// CPU が持ちかけた交渉に答えていない、切断中の人の席（いなければ null）。待つと CPU の番が止まるので、断った扱いにする
// 人が持ちかけた交渉は、持ちかけた人が取り下げて進められるので、そのまま待つ
function goneResponder(game, players) {
    const byCpu = (player) => player.isCPU || player.proxy;
    const trade = game.trade;
    if (!trade || !players || !byCpu(game.players[trade.from])) return null;
    const seat = game.players.findIndex((player, id) => id !== trade.from && !byCpu(player) && !trade.responses[id] && !players[id]?.connectionId);
    return seat < 0 ? null : seat;
}

// 置いてよくなった CPU（人間が置き終わった後）に、次に置く時刻をまだ決めていなければ決める
function armSetupCpu(game, now) {
    const seats = setupCpuSeats(game).filter(seat => game.cpuDueAt?.[seat] === undefined);
    if (!seats.length) return;
    game.cpuDueAt = { ...game.cpuDueAt, ...Object.fromEntries(seats.map(seat => [seat, now + setupCpuDelay(game, seat)])) };
}

// ロビーの設定（CPU の強さは levelSettings が足す）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ mode: 'classic', length: 'normal', map: 'basic' }),
        validate: (patch, current) => ({
            ...current,
            mode: MODES.includes(patch.mode) ? patch.mode : current?.mode ?? 'classic',
            length: ['normal', 'short'].includes(patch.length) ? patch.length : current?.length ?? 'normal',
            map: MAPS.includes(patch.map) ? patch.map : current?.map ?? 'basic'
        })
    }
});

export default level.remember({
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    stamps: ['👍', '🙏', '😮', '😭', '🤝', '🎉'],
    maxSpectators: 8,

    // ホストがロビーで選ぶ設定：モード（通常 / リアルタイム）・長さ（ふつう / 短い）・盤（基本 / 航海）
    settings: level,

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, random, settings, now }) => {
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), mode: settings?.mode, short: settings?.length === 'short', map: settings?.map });
        armSetupCpu(game, now);
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({
        players: game.players.map(({ name, isCPU }) => ({ name, isCPU })),
        options: { seed: game.seed, mode: game.mode, rules: game.rules, ...(game.short ? { short: true } : {}), ...(game.sea ? { map: 'islands' } : {}) },
        commands: game.commands,
        ...(game.isRealtimeSetup() ? { cpuDueAt: game.cpuDueAt ?? {} } : {})
    }),
    restore: (saved) => {
        const game = Game.replay(saved.players, saved.options, saved.commands);
        if (saved.cpuDueAt) game.cpuDueAt = { ...saved.cpuDueAt };
        return game;
    },

    view: (game, seat) => createGameView(game, seat),
    // 観戦者は、誰の手札も発展カードの中身も見えないビュー（終局したら全員に公開される）
    spectatorView: (game) => createGameView(game, null),

    // 利用者ごとの記録：勝者は game.result.winnerId（プレイヤーの番号＝席）。終わっていなければ null
    result: (game) => (game.result ? { winners: [game.result.winnerId] } : null),

    actions: {
        command({ game, seat, message, reject, now }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う
            const command = message.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) {
                reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command)) reject(game.lastError ?? '今はその操作はできません');
            armSetupCpu(game, now());
        }
    },

    isOver: (game) => game.phase === 'end',

    cpu: {
        // リアルタイムモードの初期配置では、期限で1つずつ置く（下の deadline）
        needsStep: (game, room) => !game.isRealtimeSetup() && (goneResponder(game, room?.players) !== null || isCpuTurn(game)),
        // 切れた人の断りは、ふつうの操作として記録する（記録からやり直しても同じになる）
        step: (game, { room } = {}) => {
            const gone = goneResponder(game, room?.players);
            if (gone !== null) return game.applyCommand(gone, { type: 'respondTrade', id: game.trade.id, accept: false });
            return runCpuStep(game, undefined, game.cpuLevel);
        },
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の手番（手札を捨てる・交渉に答えるも含む）は、CPU が代わりに打つ
    // 切断は戻ってくるかもしれないので待つ。ただし、CPU が持ちかけた交渉への返事は待たない（このあと cpu.step が断りを記録する）
    onPlayerGone(ctx, { seat, reason }) {
        if (reason === 'disconnected' && ctx.game.phase !== 'end' && goneResponder(ctx.game, ctx.players) !== null) return;
        if (reason !== 'left' || ctx.game.phase === 'end' || ctx.game.players[seat].proxy) return ctx.ignore();
        const { game } = ctx;
        game.applyCommand(seat, { type: 'proxy' });
        // 持ちかけていた交渉は取り下げる（記録を再現できるように、操作として残す）
        if (game.trade?.from === seat) game.applyCommand(seat, { type: 'cancelTrade' });
        if (game.isRealtimeSetup()) {
            game.cpuDueAt = { ...game.cpuDueAt, [seat]: undefined };
            armSetupCpu(game, ctx.now());
        }
    },

    // リアルタイムモードの初期配置で、CPU が次に置く時刻（置く CPU がいなければ null）
    deadline: (game) => {
        // 抜けた人の交渉が残ったまま止まっていた部屋は、届いたメッセージで CPU を動かし直す
        if (game.trade && game.players[game.trade.from].proxy && isCpuTurn(game)) return 0;
        const seats = setupCpuSeats(game);
        return seats.length ? Math.min(...seats.map(seat => game.cpuDueAt?.[seat] ?? 0)) : null;
    },

    // 時刻が来た CPU が1つずつ置き、次に置く時刻を決める
    onDeadline(ctx) {
        const { game } = ctx;
        const now = ctx.now();
        const due = { ...game.cpuDueAt };
        setupCpuSeats(game).filter(seat => (due[seat] ?? 0) <= now).forEach(seat => {
            if (!game.isRealtimeSetup()) return;
            runCpuStep(game, seat, game.cpuLevel);
            due[seat] = now + setupCpuDelay(game, seat);
        });
        game.cpuDueAt = due;
    }
});
