import type {DeliveryCase,Source} from './types.js';
import writingReferences from './authoring-references.json';
import {currentSources} from './record-sources.js';
/** 只作为新商机的默认标准；既存同 ID 内容由存储保留，不静默替换旧稿依据。 */
export const presalesStandard:Source={id:'presales-standard-v1',kind:'method',title:'软件项目售前方案编写标准 · 参考版 1.1',text:writingReferences.references.find(reference=>reference.kind==='standard')!.text};
export const isPresales=(state:DeliveryCase)=>state.sources.some(source=>source.id===presalesStandard.id);
export const activePresalesStandard=(state:DeliveryCase)=>currentSources(state.sources).filter(source=>source.kind==='method').at(-1)!;
