/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ビューにシードとほかの人の手札は入れない
 * 持ち込みのデッキは、部屋の設定に入れず、対戦の最初に各プレイヤーが deck の操作で送る（中身は持ち主のビューにだけ入る）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, OPTIONS, PLAYER_COMMANDS, SETTING_VALUES, CUSTOM } from '../../public/js/game.js';
import { DECK_KEYS } from '../../public/js/cards.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const pick = (value) => (SETTING_VALUES.some(v => v.value === value) ? value : null);

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    settings: {
        defaults: () => ({ cpuLevel: 'normal', ...Object.fromEntries(OPTIONS.map(o => [o.key, o.default])) }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            return {
                cpuLevel: normalizeLevel(next.cpuLevel),
                ...Object.fromEntries(OPTIONS.map(o => [o.key, pick(next[o.key]) ?? pick(current?.[o.key]) ?? o.default]))
            };
        }
    },

    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        // CPU はデッキを持ち込めないので、持ち込みの設定の席はおまかせにする
        { ...Object.fromEntries(OPTIONS.map((o, i) => [o.key, settings?.[o.key] === CUSTOM && players[i].isCPU ? 'random' : settings?.[o.key]])), seed: Math.floor(random() * 2 ** 32), pool: DECK_KEYS.length, cpuLevel: normalizeLevel(settings?.cpuLevel) }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return reject('今はその操作はできません');
            // 操作は、画面に出ていた場面の印（seen）を添えて届く。先に場面が進んでいたら、次の場面に当てずに断る
            // 印を添えない古い画面と、両者が同時に送るデッキは、そのまま受ける
            if (command.seen !== undefined && command.seen !== game.commands.length) return reject('場面が先に進みました');
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => (game.isOver() && game.winners.length > 0 ? { winners: [...game.winners] } : null),

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.cpuLevel)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    onPlayerGone: cpuTakesOver()
};
