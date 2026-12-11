/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * web-games の npm run dev:online（手元のテスト用サーバー）と、配備するサーバーが、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ヘビとはしごには伏せる情報がないので、全員に同じビューを送る（先のサイコロの目が分かってしまうので、ビューにシードは入れない）
 * 2〜4人で、足りない席は CPU で埋められる。ロビーの設定：盤・ゴールの決まり・目えらび券の枚数・CPU の強さ
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { normalizeBoard, normalizeGoalRule, normalizeTickets, DEFAULT_TICKETS } from '../../public/js/boards.js';

// ロビーの設定の券の枚数は、画面の選択肢と同じ文字列（'0'・'1'・'2'）で持つ
const ticketsSetting = (value) => String(normalizeTickets(typeof value === 'string' ? Number(value) : value));

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    settings: {
        defaults: () => ({ board: 'classic', goalRule: 'exact', tickets: String(DEFAULT_TICKETS), level: 'normal' }),
        validate: (patch, current) => ({
            board: normalizeBoard(typeof patch?.board === 'string' ? patch.board : current.board),
            goalRule: normalizeGoalRule(typeof patch?.goalRule === 'string' ? patch.goalRule : current.goalRule),
            tickets: ticketsSetting(typeof patch?.tickets === 'string' ? patch.tickets : current.tickets),
            level: normalizeLevel(typeof patch?.level === 'string' ? patch.level : current.level)
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings }) => {
        const game = new Game(players, {
            seed: Math.floor(random() * 2 ** 32),
            board: settings?.board,
            goalRule: settings?.goalRule,
            tickets: settings?.tickets === undefined ? undefined : Number(settings.tickets)
        });
        game.level = normalizeLevel(settings?.level);
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), level: game.level }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { level: normalizeLevel(saved.level) }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - 50),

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

    // 手番は1人ずつなので、手番の人が CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[game.level ?? 'normal']),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || ctx.game.isOver()) return ctx.ignore();
        ctx.game.players[seat].isCPU = true;
    }
};
