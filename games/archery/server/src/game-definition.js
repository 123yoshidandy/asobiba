/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・操作の記録を保存し、記録から作り直す
 * 端末は照準と引いた長さだけを送り、当たった所はサーバーが1人のときと同じ関数で決める
 */

import { createMatch, shoot, cpuShoot, restoreMatch, createView, turnOf } from '../../public/js/versus.js';
import { normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: 2,
    maxPlayers: 4,
    allowCpu: true,
    maxSpectators: 8,

    settings: {
        defaults: () => ({ level: 'normal' }),
        validate: (patch, current) => ({ level: normalizeLevel(patch?.level ?? current?.level) })
    },

    create: ({ players, settings, random, firstSeat }) => createMatch({
        players, seed: Math.floor(random() * 2 ** 32), first: firstSeat ?? 0, level: settings?.level
    }),

    persist: (game) => ({
        players: game.players.map(p => ({ ...p })), seed: game.seed, first: game.first, level: game.level,
        commands: game.commands.map(c => [...c])
    }),
    restore: (saved) => restoreMatch(saved),

    view: (game, seat) => createView(game, seat),
    spectatorView: (game) => createView(game, null),

    actions: {
        command({ game, seat, message, reject, ignore }) {
            const command = message?.command;
            if (command?.type !== 'shoot') return reject('今はその操作はできません');
            if (command.n !== game.arrows.length) return ignore();
            if (!shoot(game, seat, command)) return reject('今はその操作はできません');
        }
    },

    isOver: (game) => game.phase === 'over',
    result: (game) => {
        if (game.phase !== 'over') return null;
        return game.winners.length === game.players.length ? { draw: true } : { winners: [...game.winners] };
    },

    cpu: {
        needsStep: (game) => game.phase === 'play' && game.players[turnOf(game)].isCPU,
        step: (game) => cpuShoot(game),
        progress: (game) => game.commands.length
    },

    onPlayerGone: cpuTakesOver({ isOver: (game) => game.phase === 'over' })
};
