/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 早出し：2人が同じ場を見て、出せるカードを送る。サーバーは届いた順に、出せるかを確かめる
 * - 操作の時刻は、端末の時計ではなくサーバーの時計で付ける（始まりからのミリ秒）。端末が時刻をごまかしても効かない
 * - 出す操作には、端末が見ていた台札の枚数を添える。見ていた台札から変わっていて（相手が先に出した）
 *   もう出せなければ、「間に合いませんでした」で断る（カードは場札に残る）
 * 部屋の設定 teams が on なら、4人（2組。CPU で埋められる）。組の相手の場札も出せる（command の owner）
 *
 * 部屋には参加者・設定・シード・操作の記録・始まりの時刻だけを保存し、操作を受けるたびに記録から再現する
 * ビューに、シードと山札の並びは入れない（入れると、これから出るカードを計算できてしまう）
 *
 * めくり直し（「スピード！」）と CPU の手は、Lambda がタイマーを持てないので期限（deadline）にし、
 * 届いたメッセージ（端末が送る ping を含む）のたびに確かめる。記録の時刻は、届いた時刻ではなく起きる時刻そのものにする
 * 期限は操作より先に確かめるので、CPU の手より後に届いた人の手は、CPU のあとに扱われる
 */

import Game, { normalizeLevel } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { cpuPlay, nextEvent, runUntil } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const playersOf = (game) => game.players.map(player => ({ name: player.name, isCPU: player.isCPU }));
const optionsOf = (game) => ({ seed: game.seed, mode: 'online', level: game.level, joker: game.joker });
const elapsed = (game, now) => Math.max(0, now - game.startedAt);
const ON_OFF = ['off', 'on'];
const pickKey = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export default {
    minPlayers: 2,
    maxPlayers: 4,
    maxPlayersFor: (settings) => (settings?.teams === 'on' ? 4 : 2),
    // ビューと操作が4人の形を持つ前の画面では続けられないので、読み込み直してもらう
    protocol: 2,
    allowCpu: true,
    canStart: (lobby) => {
        const count = lobby.players.filter(player => !player.left).length;
        if (lobby.settings.teams === 'on') return count === 4 ? null : '4人そろえてください（CPU を追加できます）';
        return count === 2 ? null : '2人で遊ぶ設定です。人数を減らすか、設定を4人にしてください';
    },
    rematch: 'host',
    stamps: ['👍', '😮', '😭', '🎉'],

    settings: {
        defaults: () => ({ level: 'normal', joker: 'off', teams: 'off' }),
        validate: (patch, current) => ({
            level: patch?.level === undefined ? normalizeLevel(current.level) : normalizeLevel(patch.level),
            joker: pickKey(patch?.joker, ON_OFF, pickKey(current.joker, ON_OFF, 'off')),
            teams: pickKey(patch?.teams, ON_OFF, pickKey(current.teams, ON_OFF, 'off'))
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, random, settings, now }) => {
        const game = new Game(players, {
            seed: Math.floor(random() * 2 ** 32),
            mode: 'online',
            level: normalizeLevel(settings?.level),
            joker: settings?.joker === 'on'
        });
        game.startedAt = now;
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({
        players: playersOf(game),
        options: optionsOf(game),
        commands: game.commands,
        startedAt: game.startedAt
    }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { startedAt: saved.startedAt }),

    view: (game, seat) => createGameView(game, seat),
    spectatorView: (game) => createGameView(game, null),

    actions: {
        // 端末から送れるのは、出す・めくり直す・催促だけ。時刻はサーバーで付ける
        command({ game, seat, message, reject, now }) {
            const command = message?.command;
            if (!command || typeof command !== 'object') return reject('今はその操作はできません');
            const t = elapsed(game, now());
            if (command.type === 'play') {
                const play = { type: 'play', slot: command.slot, pile: command.pile, t };
                for (const key of ['count', 'owner', 'card']) if (Number.isInteger(command[key])) play[key] = command[key];
                if (!game.applyCommand(seat, play)) return reject(game.lastError ?? '今はその操作はできません');
                return;
            }
            if (command.type === 'flip') {
                if (!game.applyCommand(seat, { type: 'flip', t })) return reject(game.lastError ?? '今はその操作はできません');
                return;
            }
            // 催促：自分は（組の相手の札も含めて）出せず、ほかの CPU（抜けた人の席を含む）が出せるとき、CPU の考える間を待たずに出させる
            if (command.type === 'nudge') {
                const partner = game.partnerOf(seat);
                const stuck = game.legalPlays(seat).length === 0 && (partner === null || game.legalPlays(partner).length === 0);
                const [next] = (stuck ? game.players : [])
                    .filter(player => player.isCPU && player.seat !== seat)
                    .map(player => ({ seat: player.seat, play: cpuPlay(game, player.seat) }))
                    .filter(entry => entry.play)
                    .sort((a, b) => a.play.due - b.play.due);
                if (!next) return reject('今はその操作はできません');
                if (!game.applyCommand(next.seat, { type: 'play', slot: next.play.slot, pile: next.play.pile, t })) return reject(game.lastError ?? '今はその操作はできません');
                return;
            }
            return reject('今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver,

    // 次に起きること（めくり直し・CPU の手）の時刻（サーバーの時刻）
    deadline: (game) => {
        if (game.isOver) return null;
        const next = nextEvent(game);
        return next ? game.startedAt + next.due : null;
    },

    // 時刻が来たことを起こす（記録の時刻は、起きる時刻そのもの）
    onDeadline(ctx) {
        const { game } = ctx;
        if (!runUntil(game, elapsed(game, ctx.now()))) ctx.ignore();
    },

    // 対戦中に自分で部屋を出たら、2人なら負け（部屋の側で終える）、4人なら CPU が引き継ぐ
    leaveEffect: (settings) => (settings?.teams === 'on' ? 'cpu' : 'lose'),

    // 切断したまま替えられた席は、CPU が代わりに続ける（記録に残るのは操作なので、再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
