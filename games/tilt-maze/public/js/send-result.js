// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    // ゴールするまで終わらないので、終わりはいつもクリア
    const outcome = 'win';
    return recordResult({ game: 'tilt-maze', id: `tilt-maze-${state.seed}`, outcome });
}
