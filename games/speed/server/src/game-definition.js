/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 早出し：2人が同じ場を見て、出せるカードを送る。サーバーは届いた順に、出せるかを確かめる
 * - 操作の時刻は、端末の時計ではなくサーバーの時計で付ける（始まりからのミリ秒）。端末が時刻をごまかしても効かない
 * - 出す操作には、端末が見ていた台札の枚数を添える。見ていた台札から変わっていて（相手が先に出した）
 *   もう出せなければ、「間に合いませんでした」で断る（カードは場札に残る）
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

const playersOf = (game) => game.players.map(player => ({ name: player.name, isCPU: player.isCPU }));
const optionsOf = (game) => ({ seed: game.seed, mode: 'online', level: game.level, joker: game.joker });
const elapsed = (game, now) => Math.max(0, now - game.startedAt);
const JOKERS = ['off', 'on'];
const pickKey = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export default {
    minPlayers: 2,
    maxPlayers: 2,
    allowCpu: true,
    rematch: 'host',
    stamps: ['👍', '😮', '😭', '🎉'],

    settings: {
        defaults: () => ({ level: 'normal', joker: 'off' }),
        validate: (patch, current) => ({
            level: patch?.level === undefined ? normalizeLevel(current.level) : normalizeLevel(patch.level),
            joker: pickKey(patch?.joker, JOKERS, pickKey(current.joker, JOKERS, 'off'))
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
                if (Number.isInteger(command.count)) play.count = command.count;
                if (!game.applyCommand(seat, play)) return reject(game.lastError ?? '今はその操作はできません');
                return;
            }
            if (command.type === 'flip') {
                if (!game.applyCommand(seat, { type: 'flip', t })) return reject(game.lastError ?? '今はその操作はできません');
                return;
            }
            // 催促：自分は出せず、相手の CPU（抜けた人の席を含む）が出せるとき、CPU の考える間を待たずに出させる
            if (command.type === 'nudge') {
                const other = 1 - seat;
                const play = game.players[other]?.isCPU && game.legalPlays(seat).length === 0 ? cpuPlay(game, other) : null;
                if (!play) return reject('今はその操作はできません');
                if (!game.applyCommand(other, { type: 'play', slot: play.slot, pile: play.pile, t })) return reject(game.lastError ?? '今はその操作はできません');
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

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（記録に残るのは操作なので、再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || ctx.game.isOver) return ctx.ignore();
        ctx.game.players[seat].isCPU = true;
    }
};
