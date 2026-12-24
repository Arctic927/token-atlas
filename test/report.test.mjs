import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultNotes, selectNotes, requestNote, usageSummary, previewOf } from '../lib/report.mjs';
import { addEvent, summarize, scopeOf, topicOf } from '../lib/sessions.mjs';
import { hash } from '../lib/storage.mjs';

const metadata = {id:'alpha',cwd:'D:\\project\\atlas',creator_account_id:'a',creator_user_id:'u'};
const scope=scopeOf(metadata);
const event = (p,day=1,type='event_msg',hour=13) => ({
  payload:p, type, timestamp:new Date(2026,10,day,hour).toISOString()
});
const count = (total,day=1) => event({type:'token_count',info:{total_token_usage:{total_tokens:total}}},day);
const reply = (text,phase='final_answer',day=1) => event({
  type:'message',role:'assistant',phase,content:[{type:'output_text',text}]
},day,'response_item');
function setup(extras={}) {
  const record={days:{},id:metadata.id};
  addEvent(record,event({...metadata,...extras},1,'session_meta'));
  return record;
}
const first = (record,journal={}) => summarize([record],scope,journal)['2026-11-01'][0];
const done='已完成离线日历的移动端适配，验证了日期切换和项目展开';
const key='缓存命中率取决于输入的公共前缀长度';

test('hover phrases preserve both activity and learning, separate from the detail',()=>{
  const summary='修复了地图缩放，了解了缓存对加载速度的影响。';
  assert.equal(previewOf(summary),'地图缩放修复与了解缓存对加载速度的影响');
  assert.equal(previewOf('优化了图标，调整了标题间距。'),'图标优化与标题间距调整');
  assert.equal(previewOf('了解了阴影渲染对帧率的影响。'),'了解阴影对帧率的影响');
  assert.equal(previewOf('学习了如何避免重复提交。'),'学习避免重复提交');
  assert.equal(previewOf(''), '');
  const r=setup();
  addEvent(r,count(24));addEvent(r,reply(done));
  const journal={[hash('2026-11-01/atlas')]:{through:Date.parse(reply(done).timestamp),summary,preview:'地图缩放修复与缓存速度'}};
  assert.equal(first(r,journal).summary,summary);
  assert.equal(first(r,journal).preview,'地图缩放修复与缓存速度');
});

test('deduplicate a final reply and task_complete and keep a specific learning point',()=>{
  const r=setup();
  const answer=done+'。'+key+'。';
  for(const item of [count(52),reply(answer),event({type:'task_complete',last_agent_message:answer})])addEvent(r,item);
  const p=first(r);
  assert.equal(p.tokens,52);
  const extracted=selectNotes(r.reports['2026-11-01']).map(({kind,text})=>({kind,text}));
  assert.deepEqual(extracted,[{kind:'进展',text:done},{kind:'要点',text:key}]);
  assert.equal(p.summary,'完成了离线日历的移动端适配。');
  assert.equal('report' in p,false);
});

test('an unanswered question remains a question; no tool output or private reasoning',()=>{
  const r=setup();
  addEvent(r,event({type:'user_message',message:'为什么不同模型会使用不同的分词方式？'}));
  addEvent(r,count(42));
  addEvent(r,event({type:'function_call_output',output:done},1,'response_item'));
  addEvent(r,reply(done,'analysis'));
  assert.equal(first(r).summary,'询问了为什么不同模型会使用不同的分词方式。');
  for(const params of [{parent_thread_id:'p'},{thread_source:'guardian_review'}]) {
    const sub=setup(params);
    addEvent(sub,count(24));
    addEvent(sub,reply(done));
    assert.equal(sub.reports,undefined);
    assert.doesNotMatch(first(sub).summary,/日历/);
    assert.equal(first(sub).tokens,24);
  }
});
test('redact common credentials, addresses, local paths, code fences and prompt wrappers',()=>{
  const source='已完成部署，password=privatestring\n已接入系统，账号 somebody@example.com\n已实现备份到 D:\\private\\file.txt\n\x60\x60\x60js\n已完成不应出现的内部代码说明\n\x60\x60\x60\n'+done;
  assert.deepEqual(resultNotes(source).map(n=>n.text),[done]);
  assert.equal(requestNote('<environment_context>内部信息绝对不应显示出来'),null);
  assert.deepEqual(selectNotes([]),[]);
});
test('progress on one day does not take credit for a later delivery',()=>{
  const r=setup();
  for(const item of [count(5),reply('桌面端的十二周视图已经通过测试，移动端还需要单独检查','commentary'),count(12,2),reply(done,'final_answer',2)])addEvent(r,item);
  const days=summarize([r],scope,{});
  assert.equal(r.reports['2026-11-01'][0].kind,'过程');
  assert.doesNotMatch(days['2026-11-01'][0].summary,/完成了/);
  assert.equal(days['2026-11-02'][0].summary,'完成了离线日历的移动端适配。');
  assert.equal(days['2026-11-02'][0].tokens,7);
});
test('a short reviewed summary stays one sentence even when the project gets more activity',()=>{
  const r=setup();
  addEvent(r,count(24));addEvent(r,reply(done));
  const journal={[hash('2026-11-01/atlas')]:{through:Date.parse(reply(done).timestamp),summary:'日历适配移动端。'}};
  assert.equal(first(r,journal).summary,'日历适配移动端。');
  addEvent(r,event({type:'task_complete',last_agent_message:key},1,'event_msg',15));
  assert.equal(first(r,journal).summary,'日历适配移动端。');
  assert.deepEqual(summarize([r],'wrong',journal),{});
});

test('describe the activity without counts, test logs or timings',()=>{
  const short = text => usageSummary([{kind:'进展',text}],['视频制作']);
  assert.equal(short('已制作了 3 段高清游戏视频，时长 45 秒，完成 5 项检查'),'制作了高清游戏视频。');
  assert.equal(short('已完成这一轮场景升级，通过了两次完整通关测试'),'完成了场景升级。');
  assert.equal(short('优化了 3D 游戏的场景光照，平均帧率提高到 96 FPS'),'优化了 3D 游戏的场景光照。');
  assert.doesNotMatch(short('检查到单跨宽 7.2 米、高 8.4 米'),/\d/);
});
test('turn questions and explanations into short learning summaries',()=>{
  assert.equal(usageSummary([{kind:'提问',text:'如何用遮罩调整场景光照？'}]),'询问了如何用遮罩调整场景光照。');
  assert.equal(usageSummary([{kind:'要点',text:'用遮罩可以局部调整光照'}]),'了解了如何用遮罩局部调整光照。');
  assert.equal(usageSummary([{kind:'要点',text:key}]),'了解了输入的公共前缀长度对缓存命中率的影响。');
});

test('prefer specific work over status updates, file edits and checks, including cached notes',()=>{
  const reply='已更新了原有的编辑工具。已完成全部任务。设计并实现了插图导出功能。';
  const summary=usageSummary(resultNotes(reply));
  assert.equal(summary,'设计并实现了插图导出功能。');
  assert.equal(previewOf(summary),'设计并实现插图导出功能');
  assert.equal(usageSummary([
    {kind:'进展',text:'修改了原有的编辑工具',priority:22},
    {kind:'进展',text:'检查了打包结果',priority:20},
    {kind:'进展',text:'修复了日期选择器',priority:10}
  ]),'修复了日期选择器。');
  assert.equal(usageSummary(resultNotes('已修复日期选择器。')),'修复了日期选择器。');
  assert.equal(usageSummary(resultNotes('Updated the project files. Implemented color filters.')),'Implemented color filters.');
  assert.equal(usageSummary(resultNotes('已完成全部任务。'),['文档与写作']),'主要用于文档与写作。');
});

test('drop quoted work titles while preserving the action, subject and technical terms',()=>{
  const summary = text => usageSummary(resultNotes(text));
  assert.equal(summary('完成了《北风，南岸》的完整关卡设计。'),'完成了关卡设计。');
  assert.equal(summary('制作了名为“晚霞”的衣物材质和整套纹理贴图。'),'制作了衣物材质和纹理贴图。');
  assert.equal(summary('完成了完整性检查。'),'完成了完整性检查。');
  assert.equal(summary('优化了《北风》的 3D 场景光照。'),'优化了 3D 场景光照。');
  assert.equal(summary('Added animated captions for "Snow Falls".'),'Added animated captions.');
  assert.equal(summary('已完成《北风》。'),'');
  assert.equal(summary('已完成《北风》的项目部署，密码为 abcdef。'),'');
  assert.equal(summary('添加了“导出”按钮。'),'添加了导出按钮。');
});

test('English results use short completed actions, not credentials or instructions',()=>{
  const summary = text => usageSummary(resultNotes(text));
  for (const sentence of ['Adjusted the canyon camera path.', 'Added a map view to the photo gallery.',
    'Organized the reading notes.', 'Built an hourly temperature chart.']) {
    assert.equal(summary(sentence),sentence);
    assert.ok(previewOf(sentence).length < sentence.length);
  }
  assert.equal(previewOf('Fixed the calendar date picker for older browsers.'),'Fixed calendar date picker');
  assert.equal(summary("I've fixed the calendar date picker."),'Fixed the calendar date picker.');
  for (const unsafe of ['I will fix the calendar date picker.', 'Fixed a bug in C:\\private\\work.',
    'Added a new API key.', 'Updated the passphrase for the database.', 'Deployed two packages but the release failed.',
    'Updated account owner somebody@example.com.', 'Added a password for the database.']) {
    assert.equal(summary(unsafe),'');
  }
  const record = setup();
  addEvent(record,count(48));
  addEvent(record,reply('Created a new project dashboard.'));
  assert.equal(first(record).summary,'Created a new project dashboard.');
  assert.equal(first(record).tokens,48);
  assert.equal(topicOf('How can I refactor this function?'),'代码优化');
  assert.equal(topicOf('Write a README for this repository.'),'文档与写作');
});


test('recognize completed deliverables even when the verb comes last',()=>{
  assert.equal(usageSummary(resultNotes('移动端布局已完成。')),'完成了移动端布局。');
  assert.equal(usageSummary(resultNotes('日期选择器已经修复完成。')),'修复了日期选择器。');
  for (const text of ['修改已完成。','移动端布局预计已经完成。','移动端布局尚未完成。','完成了优化。']) {
    assert.equal(usageSummary(resultNotes(text)),'',text);
  }
});
