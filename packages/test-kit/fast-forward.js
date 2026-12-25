// 時刻で進むゲーム（球技など）を、時計を進めずに終局まで打つための包み（試験だけで使う）
//   testOnline({ definition: withFastForward(definition), suggest })
// 操作に advance（早送りする刻み）を付けると、その分だけ game.skew を進めてから、元の定義に渡す
// 本番の定義は advance を受けない（誰でも相手の時間を飛ばせてしまうため）
export function withFastForward(definition, { max = 600 } = {}) {
    // 操作を { when, handle } の形で書いた定義は、時刻で進むゲームではないので、そのまま返す
    if (typeof definition.actions?.command !== 'function') return definition;
    return {
        ...definition,
        actions: {
            ...definition.actions,
            command(ctx) {
                const { advance, ...command } = ctx.message?.command ?? {};
                if (!(Number(advance) > 0) || typeof ctx.game?.skew !== 'number') return definition.actions.command(ctx);
                ctx.game.skew += Math.min(max, Math.floor(Number(advance)));
                // ctx の項目には継いだもの（game など）があるので、写さずに message だけを差し替える
                return definition.actions.command(new Proxy(ctx, {
                    get: (target, key) => {
                        if (key === 'message') return { ...target.message, command };
                        const value = Reflect.get(target, key, target);
                        return typeof value === 'function' ? value.bind(target) : value;
                    },
                    set: (target, key, value) => Reflect.set(target, key, value, target)
                }));
            }
        }
    };
}
