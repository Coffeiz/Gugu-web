/** 新运行读取当前模型。恢复运行时使用已经绑定的模型，null 表示宿主提供的模型。 */
export async function resolveModelSelection<Id extends string | number>(
  bound: Id | null | undefined,
  readCurrent: () => Id | null | Promise<Id | null>,
): Promise<Id | null> {
  return bound === undefined ? readCurrent() : bound
}
