/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 型は「サーバーがゲームを進める」：打ったときの角度と強さだけを送り、サーバーが同じ決定的な物理で最後まで計算して、
 * 軌道を出来事（shot の path）に入れて全員に配る。端末は、サーバーの軌道を再生する（端末で物理は計算しない）
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ミニゴルフには隠れた情報がない。ただし、記録の再現はサーバーだけが行うので、ビューにシードは入れない
 * 1〜4人（ロビーは2人から）で、足りない席は CPU で埋められる。ロビーの設定：CPU の強さ
 */

import Game, { COMMAND_FIELDS, MIN_PLAYERS, MAX_PLAYERS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { normalizeHoles } from '../../public/js/courses.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: Math.max(2, MIN_PLAYERS),
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    // 観戦：隠す情報はないので、席のないビュー（seat: null）を送る
    maxSpectators: 8,

    settings: {
        defaults: () => ({ level: 'normal', holes: 9 }),
        validate: (patch, current) => ({
            level: typeof patch?.level === 'string' ? normalizeLevel(patch.level) : normalizeLevel(current.level),
            // 設定がない古い部屋は、9ホール
            holes: normalizeHoles(patch?.holes ?? current.holes)
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings }) => {
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), holes: settings?.holes });
        game.level = normalizeLevel(settings?.level);
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), level: game.level }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { level: normalizeLevel(saved.level) }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.eventSeq,
    joinMark: (game) => Math.max(0, game.eventSeq - 3),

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

    // CPU の番なら進める（1打ずつ）
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, PROFILES[game.level ?? 'normal']),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）。切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
