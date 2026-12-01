import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * 测试用的 resolve 钩子：把相对 `./x.js` 改写到真实存在的 `./x.ts`。
 *
 * 为什么需要：源码按 TypeScript 惯例写 `.js` 后缀（`zhike build` 自带的 TS 诊断
 * 只接受这种写法，写 `.ts` 会被直接拒绝），但 Node 原生加载 `.ts` 时不做这个重写。
 * 多数测试用 esbuild 打包源码，所以不受影响；少数直接把 `.ts` 交给 Node 的测试
 * 一旦碰到跨模块 import 就会 ERR_MODULE_NOT_FOUND —— 这个钩子把那一类失败补上。
 *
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
