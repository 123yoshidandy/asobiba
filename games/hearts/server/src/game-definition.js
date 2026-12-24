/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札と渡す札は送らない
 */

import Game, { PLAYERS, COMMAND_FIELDS, PASS_COUNTS, MOON_RULES } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// 対戦の形：solo（個人戦）・team（向かい合う2人が味方）。設定のない前からの部屋は個人戦
const TEAMS = ['solo', 'team'];
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ team: 'solo', pass: '3', moon: 'add', jack: 'off' }),
        validate: (patch, current) => ({
            team: TEAMS.includes(patch?.team) ? patch.team : current?.team ?? 'solo',
            pass: PASS_COUNTS.map(String).includes(patch?.pass) ? patch.pass : current?.pass ?? '3',
            moon: MOON_RULES.includes(patch?.moon) ? patch.moon : current?.moon ?? 'add',
            jack: ['off', 'on'].includes(patch?.jack) ? patch.jack : current?.jack ?? 'off'
        })
    }
});

export default level.remember({
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    // ロビーで対戦の形と CPU の強さを選ぶ
    settings: level,

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => new Game(players, {
        seed: Math.floor(random() * 2 ** 32),
        team: settings?.team === 'team',
        ...(PASS_COUNTS.map(String).includes(settings?.pass) ? { passCount: Number(settings.pass) } : {}),
        ...(settings?.moon === 'subtract' ? { moon: 'subtract' } : {}),
        ...(settings?.jack === 'on' ? { jack: true } : {})
    }),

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

    // 渡すときはまだ選んでいない人、出すときは手番の人のうち、CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[game.cpuLevel]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
});
