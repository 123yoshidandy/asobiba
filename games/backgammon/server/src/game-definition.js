/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する（ダイスもシードから決まる）
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）を送る。バックギャモンには隠す情報がない
 * 2人で遊ぶ。CPU の強さ・何点先取か・キューブを使うか・短い対局（駒8個）・ナルディ・エイシー・ドゥーシー・プラコトを部屋の設定に持つ
 */

import Game, { PLAYERS, COMMAND_FIELDS, MATCH_LENGTHS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    settings: {
        defaults: () => ({ level: 'normal', matchLength: 3, cube: true, short: false, nardi: false, acey: false, plakoto: false }),
        validate: (patch, current) => {
            // ナルディ・エイシー・ドゥーシー・プラコトは、後から選んだものだけにする
            const picked = ['nardi', 'acey', 'plakoto'].find(key => patch?.[key] === true);
            const on = (key) => (picked ? picked === key : typeof patch?.[key] === 'boolean' ? patch[key] : current[key] === true);
            const nardi = on('nardi');
            const acey = !nardi && on('acey');
            const plakoto = !nardi && !acey && on('plakoto');
            return {
                level: patch?.level != null ? normalizeLevel(patch.level) : current.level,
                matchLength: MATCH_LENGTHS.includes(patch?.matchLength) ? patch.matchLength : current.matchLength,
                cube: typeof patch?.cube === 'boolean' ? patch.cube : current.cube,
                // 前からある部屋には値がないので、ふつうの15個
                short: typeof patch?.short === 'boolean' ? patch.short : current.short === true,
                // ナルディ・エイシー・ドゥーシーではキューブを使わない（Game が外す。選んだキューブは残す）
                nardi,
                acey,
                plakoto
            };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings }) => {
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), matchLength: settings?.matchLength, cube: settings?.cube, short: settings?.short, nardi: settings?.nardi, acey: settings?.acey, plakoto: settings?.plakoto });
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

    // CPU の番なら進める（ゲームの間は、全員が CPU のときだけ CPU が次のゲームへ進める）
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        // 持ち時間の残りが少ないときは「やさしい」（clock-kit.js が player.cpuLevel に入れる）
        step: (game) => runCpuStep(game, game.actors()[0], PROFILES[game.players[game.actors()[0]]?.cpuLevel ?? normalizeLevel(game.level)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
