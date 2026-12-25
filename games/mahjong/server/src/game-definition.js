/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手牌と牌山は送らない
 */

import { SEVENTEEN_PLAYERS } from '../../public/js/seventeen.js';
import Game, { PLAYER_COUNT, SANMA_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// ロビーの設定（CPU の強さは levelSettings が足す）
const level = levelSettings(normalizeLevel, {
    base: {
        // count：'auto'（部屋の人数で決める）・'4'・'3'・'2'（17歩）。設定がない古い部屋は 'auto'
        // tiles：'normal'・'clear'（透ける牌）。設定がない古い部屋は 'normal'
        defaults: () => ({ length: 'east', count: 'auto', tiles: 'normal' }),
        validate: (patch, current) => ({
            length: ['east', 'south'].includes(patch?.length) ? patch.length : current.length,
            count: ['auto', '4', '3', '2'].includes(patch?.count) ? patch.count : current.count ?? 'auto',
            tiles: ['normal', 'clear'].includes(patch?.tiles) ? patch.tiles : current.tiles ?? 'normal'
        })
    }
});

export default {
    minPlayers: SEVENTEEN_PLAYERS,
    maxPlayers: PLAYER_COUNT,
    maxPlayersFor: (settings) => (['2', '3'].includes(settings.count) ? Number(settings.count) : PLAYER_COUNT),   // 部屋に入れる人数は、人数の設定に合わせる
    allowCpu: true,
    // 2人なら17歩、3人なら3人打ち、4人なら4人打ち。設定で人数を決めたときは、そろえて始める
    canStart: (lobby) => {
        const want = lobby.settings?.count;
        const have = lobby.players.filter(p => !p.left).length;
        if (want === '2' && have !== SEVENTEEN_PLAYERS) return '17歩の設定です。2人にしてください';
        const seventeen = have === SEVENTEEN_PLAYERS && !['3', '4'].includes(want);
        if (seventeen && lobby.settings?.tiles === 'clear') return '17歩では透ける牌は使えません。「ふつうの牌」にしてください';
        if (want === '3' && have !== SANMA_PLAYERS) return '3人打ちの設定です。3人にしてください';
        if (want === '4' && have !== PLAYER_COUNT) return '4人打ちの設定です。4人そろえてください（CPU も足せます）';
        return null;
    },

    // ロビーの設定：東風戦か半荘戦か
    settings: level,

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。東風戦か半荘戦かは部屋の設定から
    create: ({ players, random, settings }) => new Game(players, {
        seed: Math.floor(random() * 2 ** 32), level: level.of(settings),
        length: settings?.length === 'south' ? 'south' : 'east',
        sanma: players.length === SANMA_PLAYERS,
        seventeen: players.length === SEVENTEEN_PLAYERS,
        clear: settings?.tiles === 'clear'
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
    // 利用者ごとの記録：局ごとの game.result ではなく、終局の順位（game.final）から取る
    result: (game) => (game.final ? { ranks: game.final.reduce((ranks, entry) => { ranks[entry.seat] = entry.rank; return ranks; }, Array(game.players.length).fill(null)) } : null),

    // 鳴きの確認では複数の人が同時に答えるので、CPU の席を1つずつ進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0]),
        progress: (game) => game.commands.length
    },

    // 対局中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
