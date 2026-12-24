/**
 * 棋譜を SGF（FF[4]）で書き出す
 * 座標は左上が aa。1文字目が列、2文字目が行。パスは B[]・W[]
 * 置き碁は AB[..] で置き石を書き、HA に数を入れる。結果は RE（B+3.5・W+R・0 は持碁）
 */

import { COLOR_NAME } from './rules.js';

const letter = (i) => String.fromCharCode(97 + i);
const point = (sq, size) => `${letter(sq % size)}${letter(Math.floor(sq / size))}`;
const escape = (text) => String(text).replace(/[\]\\]/g, ch => `\\${ch}`);

// blackSeat：黒の席（game.blackSeat。記録の playerId と勝った席は、参加者の順）
export function resultCode(result, blackSeat = 0) {
    if (!result) return '';
    if (result.winner === null) return '0';
    const side = result.winner === blackSeat ? 'B' : 'W';
    if (result.reason === 'resign') return `${side}+R`;
    if (result.reason === 'timeout') return `${side}+T`;
    // 石取りは点がないので、勝った側だけを書く
    return result.score ? `${side}+${Math.abs(result.score.diff)}` : `${side}+`;
}

// game：Game（または同じ項目を持つもの）。date：'2026-11-25' の形（省略したら書かない）
export function toSgf(game, { date } = {}) {
    const { size, komi, handicap } = game.options;
    const blackSeat = game.blackSeat ?? 0;
    const props = [
        'GM[1]', 'FF[4]', 'CA[UTF-8]', 'AP[go-web:1]', `SZ[${size}]`, `KM[${komi}]`, 'RU[Japanese]',
        `PB[${escape(game.players[blackSeat].name)}]`, `PW[${escape(game.players[1 - blackSeat].name)}]`
    ];
    if (date) props.push(`DT[${date}]`);
    // SGF には端つながりの盤がないので、注記に残す
    if (game.options.torus) props.push('C[端がつながる碁（上下・左右の端が隣）]');
    if (handicap >= 2) props.push(`HA[${handicap}]`, `AB${game.handicapStones.map(sq => `[${point(sq, size)}]`).join('')}`);
    const re = resultCode(game.result, blackSeat);
    if (re) props.push(`RE[${re}]`);
    const moves = [];
    for (const { playerId, command } of game.commands) {
        const side = playerId === blackSeat ? 'B' : 'W';
        if (command.type === 'move') moves.push(`;${side}[${point(command.sq, size)}]`);
        else if (command.type === 'pass') moves.push(`;${side}[]`);
    }
    return `(;${props.join('')}\n${moves.join('')})\n`;
}

// 保存するファイルの名前（例：go-19路-黒あなた-白CPU.sgf）
export function sgfFileName(game) {
    const blackFirst = game.blackSeat ? [game.players[1], game.players[0]] : game.players;
    const names = blackFirst.map((p, i) => `${COLOR_NAME[i + 1]}${p.name}`).join('-');
    return `go-${game.options.size}路-${names}.sgf`.replace(/[\\/:*?"<>|\s]/g, '_');
}
