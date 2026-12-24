// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    if (state.mode === 'two') return false; // 1台を2人で遊ぶ対戦は、誰の記録か分からないので送らない
    const outcome = state.wins[0] > state.wins[1] ? 'win' : 'loss';
    return recordResult({ game: 'paper-sumo', id: `paper-sumo-${state.seed}`, outcome });
}
