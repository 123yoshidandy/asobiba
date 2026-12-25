/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 投げた向き・強さ・カール（とスイープの記録）を受け取り、サーバーが決定的な物理で結果を計算する。
 * 全員に送るビューには、石の位置と、投げの出来事（投げる前の石・投げ方・投げたあとの石）が入る。
 * 端末は、同じ物理で軌道をなぞり、最後はサーバーの結果に合わせる。
 * カーリングには隠れた情報も先の乱数もない（perfectInformation）。シードはビューに入れない
 * 2人で、足りない席は CPU で埋められる。ロビーの設定：遊び方（ふつう・ミックスダブルス）と CPU の強さ
 */

import Game, { COMMAND_FIELDS, PLAYER_COUNT, normalizeMode } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: PLAYER_COUNT,
    maxPlayers: PLAYER_COUNT,
    allowCpu: true,
    // 観戦：隠す情報はないので、席のないビュー（seat: null）を送る
    maxSpectators: 8,
    perfectInformation: true,

    // 部屋の設定：遊び方と CPU の強さ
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

    // 記録に使う結果：勝った席（引き分けは全員）
    result: (game) => ({ winners: game.state.result?.winners ?? [], totals: game.state.totals }),

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, PROFILES[game.level ?? 'normal']),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
