/**
 * オンライン対戦用の「ゲームの定義」（netplay-kit の README の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 * ①サーバーがゲームを進める型：操作をサーバーで applyCommand し、操作の記録だけを保存して replay で再現する（山札もシードで再現できる）
 * 隠された情報があるので、各人のビューには、その人の手札と知っていることだけを入れる（観戦者には誰の手札も入れない）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { usesPremium } from '../../public/js/cards.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

// 端末から届いた操作は、決まった項目だけを取り出す
function sanitize(command) {
    if (!command || typeof command !== 'object') return null;
    if (command.type === 'keep') return { type: 'keep', card: command.card, bottom: command.bottom };
    if (command.type === 'redraw') return { type: 'redraw', redraw: command.redraw };
    return { type: command.type, card: command.card, target: command.target ?? null, guess: command.guess ?? null, ...(command.target2 === undefined ? {} : { target2: command.target2 }) };
}

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    settings: {
        defaults: () => ({ cpuLevel: 'normal', premium: false }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            // 旧い id（hard など）は読み替える
            // 追加の役（5・6人で選ぶ。7人からは必ず使う）。この設定がない部屋は持たない
            const premium = typeof next.premium === 'boolean' ? next.premium : current?.premium;
            return { cpuLevel: normalizeLevel(next.cpuLevel), ...(premium === undefined ? {} : { premium }) };
        }
    },

    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), cpuLevel: settings.cpuLevel, ...(usesPremium(players.length, settings.premium) ? { premium: true } : {}) }
    ),
    persist: game => ({
        players: game.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
        options: game.options,
        commands: game.commands
    }),
    restore: saved => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since }) => createGameView(game, seat, { since }),
    spectatorView: (game, { since }) => createGameView(game, null, { since }),
    mark: game => game.eventSeq,
    joinMark: game => Math.max(0, game.eventSeq - 120),

    actions: {
        command: {
            handle({ game, seat, message, reject }) {
                // 断るときは、状態を変える前に reject する（applyCommand は断るとき状態を変えない）
                if (!game.applyCommand(seat, sanitize(message.command))) reject(game.lastError);
            }
        }
    },

    isOver: game => game.isOver(),

    cpu: {
        needsStep: game => isCpuTurn(game),
        step: game => runCpuStep(game, () => normalizeLevel(game.options.cpuLevel), { online: true }),
        progress: game => game.commands.length
    },

    // 抜けた人の番を CPU が代わりに打つ仕組み（代行）は、オンライン対戦を入れるときに足す
    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
