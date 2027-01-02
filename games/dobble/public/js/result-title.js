// 対戦の結果の見出し
export function resultTitle(winners, viewer, players) {
    if (winners.includes(viewer)) {
        if (winners.length === 1) return 'あなたの勝ち';
        return winners.length === players.length ? '引き分け' : '同点で1位';
    }
    if (winners.length > 1) return `${winners.map(seat => players[seat].name).join('・')}の勝ち（同点）`;
    return `${players[winners[0]].name}の勝ち`;
}
