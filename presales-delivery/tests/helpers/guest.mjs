import {build} from 'esbuild';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
export async function guestRuntime() {
  const result=await build({stdin:{contents:`export {createGuestRuntime} from '${resolve('../../integration-app-runtime/src/client-ui/guest.js')}';export {emptyTree,applyTreePatch} from '${resolve('../../integration-app-runtime/src/client-ui/index.js')}';export {assertTurnInput} from '${resolve('../../front/apps/core/src/modules/integration/apps/conversation/turn-input.ts')}';`,resolveDir:resolve('.')},bundle:true,format:'esm',platform:'node',nodePaths:[resolve('node_modules')],write:false,define:{'process.env.NODE_ENV':'"production"'}});
  await mkdir('.preview',{recursive:true});
  const target=resolve(`.preview/test-guest-${process.pid}.mjs`);await writeFile(target,result.outputFiles[0].contents);
  return import(pathToFileURL(target).href);
}
