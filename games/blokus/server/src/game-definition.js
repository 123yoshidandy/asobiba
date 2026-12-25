/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 部屋の設定の盤 board（'standard'・'duo'＝14×14 の2人用・'trigon'＝三角の盤。既定 'standard'）。'duo' は2人のときだけ始められる
 * ブロックスには隠す情報がない（盤と各色の残りのピースは全員に見える）。ビューはシードと CPU 用の値だけを除く
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const BOARDS = ['standard', 'duo', 'trigon'];
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ board: 'standard' }),
        validate: (patch, current) => ({ board: BOARDS.includes(patch?.board) ? patch.board : current?.board ?? 'standard' })
    }
});

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    maxPlayersFor: (settings) => (settings.board === 'duo' ? 2 : MAX_PLAYERS),   // 部屋に入れる人数は、盤に合わせる
    allowCpu: true,

    // ロビーで盤と CPU の強さを選ぶ
    settings: level,
    canStart: (lobby) => (lobby.settings?.board === 'duo' && lobby.players.filter(p => !p.left).length !== 2
        ? '14×14 の盤は2人です（席を2つにしてください）' : null),

    // シードと先手（青）は、共通部品の乱数から作る（テストでは乱数を固定できる）。得点法は上級
    // 部屋の CPU の強さは、ロビーで選ぶ
    create: ({ players, settings, random }) => new Game(
        level.players(players, settings),
        { seed: Math.floor(random() * 2 ** 32), ...(settings?.board && settings.board !== 'standard' ? { board: settings.board } : {}) }
    ),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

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

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};
