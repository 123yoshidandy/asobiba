// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    const outcome = state.winner === 0 ? 'win' : state.mode === 'timed' && state.winner === -1 ? 'draw' : 'loss';
    return recordResult({ game: 'loop-land', id: `loop-land-${state.seed}`, outcome });
}
