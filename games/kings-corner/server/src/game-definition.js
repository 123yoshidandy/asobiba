/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * web-games の npm run dev:online（手元のテスト用サーバー）と、配備したサーバーが、この定義を使う
 *
 * 部屋には参加者・設定・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札・山札の中身・シードは送らない
 * 2〜4人。足りない席は CPU が入り、CPU の強さと続ける回数は部屋の設定で決める
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, ROUNDS, DEFAULT_ROUNDS, normalizeRounds } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    // 部屋の設定：CPU の強さ（やさしい・ふつう・つよい）と、続ける回数（1・3・5回）
    settings: {
        defaults: () => ({ level: 'normal', rounds: DEFAULT_ROUNDS }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
            if (!ROUNDS.includes(Number(next.rounds))) throw new Error('回数が正しくありません');
            // 知らない値や旧い id（hard など）は読み替える
            return { level: normalizeLevel(next.level), rounds: normalizeRounds(next.rounds) };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), rounds: settings?.rounds, cpuLevel: normalizeLevel(settings?.level) }
    ),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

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

    // 勝ち負けの記録：合計の得点が一番高い人が勝ち（同点なら全員）
    result: (game) => (game.winners.length === 0 ? null : { winners: [...game.winners] }),

    // 番の人が CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.cpuLevel)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || ctx.game.isOver()) return ctx.ignore();
        ctx.game.players[seat].isCPU = true;
    }
};
