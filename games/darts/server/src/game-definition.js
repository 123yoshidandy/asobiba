/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 投げた位置は、端末が決めた狙い（x, y）・ばらつき（spread）と、サーバーで引いた乱数のシード（seed）から、ここで決める。結果は全員に同じものを送る
 * ダーツには隠れた情報がない。ビューにはシードも操作の記録も入れない
 * 2〜4人で、足りない席は CPU で埋められる。ロビーの設定：CPU の強さ・ゲーム（01・カウントアップ・クリケット）・01 の持ち点・ダブルアウト
 */

import Game, { COMMAND_FIELDS, MAX_PLAYERS, normalizeOptions } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    // 観戦：隠す情報はないので、席のないビュー（seat: null）を送る
    maxSpectators: 8,

    settings: {
        defaults: () => ({ level: 'normal', mode: '01', start: 501, doubleOut: false }),
        validate: (patch, current) => {
            const merged = normalizeOptions({
                mode: typeof patch?.mode === 'string' ? patch.mode : current.mode,
                start: patch?.start ?? current.start,
                doubleOut: typeof patch?.doubleOut === 'boolean' ? patch.doubleOut : current.doubleOut
            });
            return {
                level: typeof patch?.level === 'string' ? normalizeLevel(patch.level) : normalizeLevel(current.level),
                ...merged
            };
        }
    },

    create: ({ players, random, settings }) => {
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), ...normalizeOptions(settings) });
        game.level = normalizeLevel(settings?.level);
        return game;
    },

    persist: (game) => ({ ...game.persist(), level: game.level }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { level: normalizeLevel(saved.level) }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.eventSeq,
    joinMark: (game) => Math.max(0, game.eventSeq - 20),

    actions: {
        command({ game, seat, message, reject, random }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            // 投げた位置を決める乱数は、サーバーで引く（端末の値は使わない）
            const thrown = command.type === 'throw' ? { ...command, seed: Math.floor(random() * 2 ** 32) } : command;
            if (!game.applyCommand(seat, thrown)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    // 記録に使う結果：勝った席（引き分けは全員、勝者なしは空）
    result: (game) => ({ winners: game.winners.slice() }),

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, PROFILES[game.level ?? 'normal']),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    onPlayerGone: cpuTakesOver()
};
