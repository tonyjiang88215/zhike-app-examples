import { mkdir, writeFile } from 'node:fs/promises';
import { buildFixture } from '../tests/helpers/bundle.mjs';
const fixture=await buildFixture();
try {
  await mkdir('dist',{recursive:true});
  for(const artifact of fixture.bundle.artifacts) await writeFile(`dist/${artifact.kind}.${artifact.kind==='manifest'?'json':'mjs'}`,artifact.bytes);
  await writeFile('dist/README.txt','本目录使用临时离线身份验证 Toolchain，不能上传为正式 App。正式构建请在明确目标后使用开发者平台绑定并执行标准工具链。\n');
  console.log(`离线验证 Bundle：${fixture.bundle.size} bytes；实际 SDK Client/Server/Manifest 已构建并加载。`);
} finally {await fixture.dispose();}
