/**
 * オンライン対戦に差し込むゲームの定義
 * サーバーが正。刻みは決定的なので、届いたメッセージ（端末の ping を含む）のたびに「始まりからの時刻 → 刻み」まで進める
 * 端末が送るのは、向き（move）と爆弾（bomb）。advance（早送りの刻み）は共通の試験のためで、画面は送らない
 * ビューには、シード・こわれる壁の下の道具・操作の記録を入れない
 */

import { FPS, MIN_PLAYERS, MAX_PLAYERS, createGame, advanceTo, applyCommand, normalizeLevel } from '../../public/js/game.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const FRAME_MS = 1000 / FPS;
const COUNT_MS = 3000;
const MAX_ADVANCE = 600;

const frameAt = (game, now) => Math.max(0, Math.floor((now - game.startedAt) / FRAME_MS)) + game.skew;
const advanceToNow = (game, now) => advanceTo(game, frameAt(game, now));

function viewOf(game, seat) {
    const { seed, hidden, log, startedAt, skew, ...snap } = game;
    return { you: seat, level: game.level, phase: game.phase, winner: game.winner, startedAt, skew, snap: structuredClone(snap) };
}

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',
    messagesPerSecond: 20,

    settings: {
        defaults: () => ({ level: 'normal' }),
        validate: (patch, current) => ({ level: normalizeLevel(patch?.level ?? current.level) })
    },

    create: ({ players, random, settings, now }) => {
        const game = createGame({
            seed: Math.floor(random() * 2 ** 32),
            level: settings?.level,
            players: players.map(p => ({ name: p.name, isCPU: p.isCPU }))
        });
        game.startedAt = now + COUNT_MS;
        game.skew = 0;
        return game;
    },

    persist: (game) => structuredClone(game),
    restore: (saved) => structuredClone(saved),

    view: (game, seat) => viewOf(game, seat),
    spectatorView: (game) => viewOf(game, null),

    actions: {
        command({ game, seat, message, reject, ignore, now }) {
            const command = message?.command;
            if (!command || (command.type !== 'move' && command.type !== 'bomb')) return reject('今はその操作はできません');
            if (game.phase === 'over') return reject('試合は終わっています');
            if (command.type === 'bomb' && now() < game.startedAt) return ignore();
            const advance = Number(command.advance ?? 0);
            if (advance > 0) game.skew += Math.min(MAX_ADVANCE, Math.floor(advance));
            advanceToNow(game, now());
            // 進めている間に決着した・倒れた人の操作は、記録しないだけ（断らない）
            if (game.phase === 'over' || !game.players[seat]?.alive) return;
            applyCommand(game, { type: command.type, seat, dir: Number(command.dir) });
        }
    },

    isOver: (game) => game.phase === 'over',
    result: (game) => (game.winner === -1 ? { draw: true } : { winners: [game.winner] }),

    deadline: (game) => (game.phase === 'over' ? null : game.startedAt + (game.frame + 1 - game.skew) * FRAME_MS),

    onDeadline(ctx) {
        const before = ctx.game.frame;
        advanceToNow(ctx.game, ctx.now());
        if (ctx.game.frame === before) ctx.ignore();
    },

    onPlayerGone: cpuTakesOver({ isOver: (game) => game.phase === 'over', cpuLevel: (game) => game.level })
};
