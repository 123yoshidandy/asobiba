/**
 * その席から見てよい情報だけのビュー
 * 役目は本人の分（裏切り者には仲間も）。任務に出した札は、終局まで本人のものしか入れない。投票は全員がそろうまで本人の分だけ
 */

import { TEAM_SIZES, failsNeeded } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    const over = game.phase === 'end';
    const spy = mine ? game.spy[seat] : false;
    const n = game.players.length;
    return {
        you: mine ? seat : null,
        version: game.commands.length,
        phase: game.phase,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        spy,
        spies: over || spy ? game.players.filter(p => game.spy[p.id]).map(p => p.id) : [],
        leader: game.leader,
        mission: game.mission,
        sizes: TEAM_SIZES[n],
        needs: TEAM_SIZES[n].map((_, i) => failsNeeded(n, i)),
        rejects: game.rejects,
        team: [...game.team],
        votes: game.votes.map((v, i) => (mine && i === seat ? v : null)),
        voted: game.votes.map(v => v !== null),
        spoke: [...game.spoke],
        talk: [...game.talk],
        myCard: mine && game.plays[seat] !== undefined ? game.plays[seat] : null,
        played: game.team.map(s => (game.plays[s] !== undefined ? s : null)).filter(s => s !== null),
        results: structuredClone(game.results),
        proposals: structuredClone(game.proposals),
        cards: over ? structuredClone(game.cards) : [],
        reason: over ? game.reason : null,
        spiesWin: over ? game.spiesWin : null,
        winners: [...game.winners],
        ...game.logView(since)
    };
}
