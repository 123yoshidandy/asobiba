/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * web-games の npm run dev:online（手元のテスト用サーバー）と、配備するサーバーが、この定義を使う
 *
 * 玉を出すのはサーバー：全員が同じ玉を、同じ時刻に見る。端末が送れるのは、印・宣言と（早送りの）draw・close だけ
 * - 操作の時刻は、端末の時計ではなくサーバーの時計で付ける（始まりからのミリ秒）。端末が時刻をごまかしても効かない
 * - 玉が出る時刻・CPU の印と宣言・宣言の受け付けの終わりは、Lambda がタイマーを持てないので期限（deadline）にし、
 *   届いたメッセージ（端末が送る ping を含む）のたびに確かめる。記録の時刻は、届いた時刻ではなく起きる時刻そのものにする
 *   期限は操作より先に確かめるので、CPU の宣言より後に届いた人の宣言は、CPU のあとに扱われる（同着の間に届けば、同着）
 * - 端末から送れる draw・close は、待たずに先へ進める早送り（画面にはボタンを出さない。共通の試験が時計を進めずに打つために残す）
 * 部屋には参加者・設定・シード・操作の記録・始まりの時刻だけを保存し、操作を受けるたびに記録から再現する
 * ビューに、シードと、これから出る玉の並びは入れない
 * ロビーの設定：形・カードの枚数・印のつけ方（手で・自動）・CPU の強さ。2〜6人で、足りない席は CPU で埋められる
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, normalizeCards, normalizeLevel } from '../../public/js/game.js';
import { normalizeMode } from '../../public/js/card.js';
import { createGameView } from '../../public/js/game-view.js';
import { nextEvent, runUntil } from '../../public/js/cpu-player.js';

const elapsed = (game, now) => Math.max(0, now - game.startedAt);

const viewOptions = (game) => {
    const next = nextEvent(game);
    return { nextAt: next ? next.due : null };
};

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',
    stamps: ['👍', '😮', '😭', '🎉'],

    settings: {
        defaults: () => ({ mode: 'line', cards: 2, auto: false, level: 'normal' }),
        validate: (patch, current) => ({
            mode: normalizeMode(patch?.mode ?? current.mode),
            cards: normalizeCards(Number(patch?.cards ?? current.cards)),
            auto: (patch?.auto ?? current.auto) === true,
            level: normalizeLevel(patch?.level ?? current.level)
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings, now }) => {
        const game = new Game(players, {
            seed: Math.floor(random() * 2 ** 32),
            mode: settings?.mode,
            cards: settings?.cards,
            auto: settings?.auto
        });
        game.level = normalizeLevel(settings?.level);
        game.startedAt = now;
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), level: game.level, startedAt: game.startedAt }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), {
        level: normalizeLevel(saved.level),
        startedAt: saved.startedAt
    }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0, ...viewOptions(game) }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0, ...viewOptions(game) }),
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - 50),

    actions: {
        // 端末から送れるのは、印・宣言と、（早送りの）draw・close だけ。時刻はサーバーで付ける
        command({ game, seat, message, reject, now }) {
            const command = message?.command;
            if (!command || typeof command !== 'object') return reject('今はその操作はできません');
            const t = elapsed(game, now());
            let recorded;
            if (command.type === 'mark') recorded = { type: 'mark', card: command.card, cell: command.cell, t };
            else if (command.type === 'claim' || command.type === 'draw' || command.type === 'close') recorded = { type: command.type, t };
            else return reject('今はその操作はできません');
            if (!game.applyCommand(seat, recorded)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    // 結果（利用者ごとの記録）：宣言した人（同着は全員）が勝ち。勝者がいなければ引き分け
    result: (game) => (game.winners.length > 0 ? { winners: game.winners } : { draw: true }),

    // 次に起きること（玉が出る・CPU の印と宣言・宣言の受け付けの終わり）の時刻（サーバーの時刻）
    deadline: (game) => {
        if (game.isOver()) return null;
        const next = nextEvent(game);
        return next ? game.startedAt + next.due : null;
    },

    // 時刻が来たことを起こす（記録の時刻は、起きる時刻そのもの）
    onDeadline(ctx) {
        const { game } = ctx;
        if (!runUntil(game, elapsed(game, ctx.now()))) ctx.ignore();
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係なく、記録に残るのは操作なので、再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || ctx.game.isOver()) return ctx.ignore();
        ctx.game.players[seat].isCPU = true;
    }
};
