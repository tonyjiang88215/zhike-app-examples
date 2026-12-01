// 注册 ts-specifier-hook：让 Node 能把源码里的 `./x.js` 解析到实际存在的 `./x.ts`。
// 由 package.json 的 test 脚本以 --import 加载，只作用于测试进程。
import { register } from 'node:module';

register('./ts-specifier-hook.mjs', import.meta.url);
