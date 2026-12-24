/**
 * オンライン対戦用の「ゲームの定義」（netplay-kit の README の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 * ①サーバーがゲームを進める型：操作をサーバーで applyCommand し、操作の記録だけを保存して replay で再現する（農園の山もシードで再現できる）
 * 判断は 1 度に 1 人だけ。役割は総督から順に選び、役割の中の判断は選んだ人から順に回る
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuToAct, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';


const int = v => (Number.isInteger(v) ? v : null);
const str = v => (typeof v === 'string' ? v : null);

// 端末から届いた操作は、種類ごとに決まった項目だけを取り出す
function sanitize(command) {
    if (!command || typeof command !== 'object') return null;
    const { type } = command;
    switch (type) {
        case 'role': return { type, role: int(command.role) };
        case 'hacienda': return { type };
        case 'settle': return { type, take: command.take === null ? null : command.take === 'quarry' ? 'quarry' : int(command.take) };
        case 'mayor': return {
            type,
            island: Array.isArray(command.island) ? command.island.map(v => v === true) : null,
            city: Array.isArray(command.city) ? command.city.map(int) : null
        };
        case 'build': return { type, building: command.building === null ? null : str(command.building) };
        case 'privilege': case 'sell': return { type, good: command.good === null ? null : str(command.good) };
        case 'ship': return command.pass === true ? { type, pass: true } : { type, good: str(command.good), ship: command.ship === 'wharf' ? 'wharf' : int(command.ship) };
        case 'store': return { type, warehouse: Array.isArray(command.warehouse) ? command.warehouse.map(str) : null, single: command.single === null ? null : str(command.single) };
        default: return null;
    }
}

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    settings: {
        defaults: () => ({ length: 'normal', cpuLevel: 'normal' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            // 旧い id（hard など）は読み替える
            return { length: next.length === 'short' ? 'short' : 'normal', cpuLevel: normalizeLevel(next.cpuLevel) };
        }
    },

    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), cpuLevel: settings.cpuLevel, ...(settings.length === 'short' ? { short: true } : {}) }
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
    joinMark: game => Math.max(0, game.eventSeq - 60),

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
        needsStep: game => isCpuToAct(game),
        step: game => runCpuStep(game, () => normalizeLevel(game.options.cpuLevel)),
        progress: game => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
