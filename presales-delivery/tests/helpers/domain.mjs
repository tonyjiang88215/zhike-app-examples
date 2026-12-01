import { build } from 'esbuild';
export async function domain(entry = 'lifecycle') {
  const result = await build({ entryPoints: [`src/domain/${entry}.ts`], bundle: true, platform: 'node', format: 'esm', write: false });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}
