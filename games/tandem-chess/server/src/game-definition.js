/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録から対局を再現する
 * 4席で、足りない席は CPU が入る。席は入った順で、1人目と3人目、2人目と4人目が組
 * 隠す情報はない（2面も持ち駒も全員に見える）。シードはビューに入れない
 */

import Game, { PLAYERS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const level = levelSettings(normalizeLevel);

export default {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,
    perfectInformation: true,

    settings: level,

    create: ({ players, settings, random }) => new Game(level.players(players, settings), { seed: Math.floor(random() * 2 ** 32) }),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            if (!game.applyCommand(seat, message?.command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    // 利用者ごとの記録に使う結果：勝った組の2つの席か、引き分け
    result: (game) => {
        if (!game.isOver()) return null;
        return game.winners.length ? { winners: game.winners } : { draw: true };
    },

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、ロビーで選んだ強さの CPU が続ける。切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};
