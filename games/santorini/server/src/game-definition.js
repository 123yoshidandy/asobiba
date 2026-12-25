/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）を送る。サントリーニには隠す情報がないが、選べる操作は手番の人にだけ付ける
 * 人数は2〜4人（4人は2対2）。神の力は2人のときだけ（部屋の設定で「なし」「おまかせ（true）」「ドラフト（'draft'）」）
 */

import Game, { PLAYER_COUNTS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';


const definition = {
    minPlayers: 2,
    maxPlayers: 4,
    // 隠れた情報も先の乱数もない（乱数は先手と神を決めるだけで、どちらも全員に見える）
    perfectInformation: true,
    allowCpu: true,

    // CPU の強さと、神の力（なし・おまかせ・ドラフト）
    settings: {
        defaults: () => ({ level: 'normal', gods: false }),
        validate: (patch, current) => ({
            level: typeof patch?.level === 'string' ? normalizeLevel(patch.level) : current.level,
            gods: typeof patch?.gods === 'boolean' || patch?.gods === 'draft' ? patch.gods : current.gods
        })
    },

    canStart: (lobby) => PLAYER_COUNTS.includes(lobby.players.length) ? null : '2〜4人で始めます',

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings }) => {
        const gods = settings?.gods === true && players.length === 2 ? players.map(() => 'random') : null;
        const draft = settings?.gods === 'draft' && players.length === 2;
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), gods, ...(draft ? { draft } : {}) });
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

    // 記録に使う結果：勝った席。2対2の game.winner はチームの番号なので、そのまま席の番号として読ませない
    result: (game) => (game.winner === null ? null : { winners: game.players.map(p => p.id).filter(seat => game.isWinner(seat)) }),

    // CPU の手番なら、番の終わりまで進める
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, game.current, PROFILES[normalizeLevel(game.level)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
