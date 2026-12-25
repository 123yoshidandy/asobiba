/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 投げた結果（倒れたピン）は、サーバーが同じ物理（public/js/physics.js）で決めて、投げ方・立っていたピン・倒れたピンを
 * ビューの出来事で全員に送る。画面は、その投げ方から動きを再生し、最後はサーバーの結果に合わせる
 * ボウリングには隠れた情報がない。ただし、先の倒れ方が分かってしまうので、ビューにシードは入れない
 * 1〜4人で、足りない席は CPU で埋められる（オンラインは2人から）。ロビーの設定：遊び方（ふつう・1投勝負・キャンドルピン）と CPU の強さ
 * 結果（勝ち負け）は、game.winners（得点がいちばん高い席。同点は全員）から取り出される
 */

import Game, { COMMAND_FIELDS, MIN_PLAYERS, MAX_PLAYERS, normalizeMode } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: Math.max(2, MIN_PLAYERS),
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    // 観戦：隠す情報はないので、席のないビュー（seat: null）を送る
    maxSpectators: 8,

    settings: {
        defaults: () => ({ level: 'normal', mode: 'standard' }),
        validate: (patch, current) => ({
            level: typeof patch?.level === 'string' ? normalizeLevel(patch.level) : normalizeLevel(current.level),
            mode: normalizeMode(patch?.mode ?? current.mode)
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings }) => {
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), mode: settings?.mode });
        game.level = normalizeLevel(settings?.level);
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), level: game.level }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { level: normalizeLevel(saved.level) }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.eventSeq,
    joinMark: (game) => Math.max(0, game.eventSeq - 20),

    actions: {
        command({ game, seat, message, reject }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    // CPU の番なら 1 投する
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, PROFILES[game.level ?? 'normal']),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）。切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
