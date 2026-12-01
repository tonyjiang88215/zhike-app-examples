import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const output=await build({entryPoints:['src/app/pages/project-workbench/timeline-viewport.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {timelineViewport,viewportWindow,viewportOffset,viewportDomain,resizeViewportWindow}=await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const window={start:'2026-10-01',finish:'2026-10-31'},bounds={start:'2025-01-01',finish:'2028-12-31'};
test('像素往返保留自然日跨度及亚日位置，容器改变保留日期范围',()=>{
 const a=timelineViewport(window,bounds,1200),b=timelineViewport(window,bounds,800);
 const left=viewportOffset(a,window,.35),next=viewportWindow(a,left);
 assert.equal(next.window.start,window.start);assert.equal(next.window.finish,window.finish);assert.ok(Math.abs(next.offset-.35)<1e-6);
 assert.deepEqual(viewportWindow(b,viewportOffset(b,next.window,next.offset)).window,window);
 assert.equal(a.fixedWidth,520);assert.equal(b.fixedWidth,460);
 const narrow=timelineViewport(window,bounds,274);assert.equal(narrow.fixedWidth,160);assert.equal(narrow.plotWidth,114);
});
test('手动横滑七天后导航基于新日期，越界钳制且缩放不会累计跨度误差',()=>{
 const a=timelineViewport(window,bounds,1200),left=viewportOffset(a,window)+a.pixelsPerDay*7;
 const next=viewportWindow(a,left);assert.equal(next.window.start,'2026-10-08');assert.equal(next.window.finish,'2026-11-07');
 assert.equal(viewportWindow(a,-100).window.start,bounds.start);
 assert.equal(viewportWindow(a,1e9).window.finish,bounds.finish);
 assert.deepEqual(viewportWindow(a,viewportOffset(a,next.window,next.offset)).window,next.window);
});
test('多年世界画布按可见月窗口画周刻度；跨年双层表头与延续端点一致',()=>{
 const a=timelineViewport(window,bounds,1200),domain=viewportDomain(a,window,0,'month','2026-10-18');
 assert.ok(domain.ticks.some(t=>t.date==='2026-10-19'));assert.ok(domain.ticks.length<100);
 assert.ok(domain.bands.some(b=>b.label==='2026年10月'));
 const span=domain.interval('2026-07-01','2027-06-30');assert.equal(span.clippedStart,true);assert.equal(span.clippedFinish,true);
 assert.ok(span.left<domain.visible.left);assert.ok(span.left+span.width>domain.visible.right);
 const cross={start:'2026-12-10',finish:'2027-01-09'},d=viewportDomain(timelineViewport(cross,bounds,1200),cross,0,'month','2026-10-18');
 assert.ok(d.bands.some(b=>b.label==='2026年12月'));assert.ok(d.bands.some(b=>b.label==='2027年1月'));
 assert.equal(d.interval(null,'2027-01-01'),null);
});

// 实测浏览器会对 scrollLeft 作设备像素取整，不能因此落到前一天。
test('整日定位容忍半像素取整，保留真实亚日滚动', () => {
  const w = {start:'2026-10-01',finish:'2026-10-31'}, b = {start:'2026-06-01',finish:'2027-07-30'};
  const v = timelineViewport(w,b,1267), left=viewportOffset(v,w);
  assert.equal(viewportWindow(v,left-.2).window.start,w.start);
  assert.equal(viewportWindow(v,left+.2).offset,0);
  assert.ok(viewportWindow(v,left+v.pixelsPerDay/4).offset>.24);
});

test('缩放固定视窗中心日期，奇偶跨度切换保留半日位置', () => {
 const v=resizeViewportWindow({start:'2026-10-08',finish:'2026-11-07'},90,.25);
 assert.deepEqual(v,{window:{start:'2026-09-08',finish:'2026-12-06'},offset:.75});
 const b={start:'2025-01-01',finish:'2028-12-31'};
 const old=timelineViewport(window,b,1200),oldCenter=viewportOffset(old,window,.25)/old.pixelsPerDay+31/2;
 const resized=resizeViewportWindow(window,7,.25),view=timelineViewport(resized.window,b,1200);
 assert.equal(viewportOffset(view,resized.window,resized.offset)/view.pixelsPerDay+7/2,oldCenter);
});
