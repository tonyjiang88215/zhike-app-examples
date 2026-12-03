import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * 测试用的 resolve 钩子：把相对 `./x.js` 改写到真实存在的 `./x.ts`。
 * 只在 `npm test` 时通过 --import 生效，不影响构建产物。
 */
export function resolve(specifier, context, nextResolve) {
  const relative = specifier.startsWith('./') || specifier.startsWith('../');
  if (relative && specifier.endsWith('.js') && context.parentURL) {
    try {
      if (!existsSync(fileURLToPath(new URL(specifier, context.parentURL)))) {
        const candidate = new URL(`${specifier.slice(0, -3)}.ts`, context.parentURL);
        if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
      }
    } catch {
      // 解析失败时交回默认实现，保留原生错误信息。
    }
  }
  return nextResolve(specifier, context);
}
