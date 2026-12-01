import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

// 预览复用 Desktop 已安装的官方编译器与产品主题，避免把未编译的 @apply 交给浏览器。
export async function compilePreviewStyles(output){
  const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
  const desktop=resolve(root,'front/apps/desktop'),require=createRequire(resolve(desktop,'package.json'));
  const {build}=await import(pathToFileURL(require.resolve('vite')).href);
  const {default:tailwindcss}=await import(pathToFileURL(require.resolve('@tailwindcss/vite')).href);
  const entry=resolve(output,'preview-styles.css'),raw=resolve(output,'host.raw.css');
  await writeFile(raw,await readFile(resolve(output,'host.css'),'utf8'));
  await writeFile(entry,[
    '@import "tailwindcss";',
    `@import ${JSON.stringify(resolve(root,'front/packages/theme/index.css'))};`,
    '@import "./host.raw.css";',
    `@source ${JSON.stringify(resolve(root,'front/apps/core/src'))};`,
    `@source ${JSON.stringify(resolve(root,'front/packages/ui/src'))};`,
    '@custom-variant dark (&:is(.dark *));',
  ].join('\n'));
  await build({
    root:desktop,configFile:false,logLevel:'error',plugins:[tailwindcss()],
    resolve:{alias:{tailwindcss:require.resolve('tailwindcss/index.css')}},
    build:{outDir:output,emptyOutDir:false,cssMinify:true,
      rollupOptions:{input:entry,output:{assetFileNames:asset=>asset.names?.some(name=>name.endsWith('.css'))?'host.styled.css':'assets/[name]-[hash][extname]'}}},
  });
  await writeFile(resolve(output,'host.css'),await readFile(resolve(output,'host.styled.css'),'utf8'));
}
