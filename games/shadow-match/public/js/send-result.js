// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    const outcome = state.cpu === 'none' ? (state.correct >= 7 ? 'win' : 'loss')
        : state.score > state.cpuScore ? 'win' : state.score < state.cpuScore ? 'loss' : 'draw';
    return recordResult({ game: 'shadow-match', id: `shadow-match-${state.seed}`, outcome });
}
