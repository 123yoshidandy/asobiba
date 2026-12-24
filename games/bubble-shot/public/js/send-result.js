// 終わった1局を、入口のページの「記録」に送る（勝ち負けのない遊びは null で、回数だけ）。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    const outcome = state.mode === 'level' ? (state.over === 'win' ? 'win' : 'loss') : null;
    return recordResult({ game: 'bubble-shot', id: `bubble-shot-${state.seed}`, outcome });
}
