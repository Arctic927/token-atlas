import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../web/locale.js',import.meta.url),'utf8');
const preference = 'token-atlas:language';

function session({language,exportLanguage,blocked} = {}) {
  let stored = language;
  const localStorage = {
    getItem(key) {
      assert.equal(key,preference);
      if (blocked) throw new Error('storage disabled');
      return stored;
    },
    setItem(key,value) {
      assert.equal(key,preference);
      if (blocked) throw new Error('storage disabled');
      stored = value;
    }
  };
  const history = {state:null,replaceState(value) { this.state = value; }};
  return {
    get stored() { return stored; },
    open() {
      const root = {dataset:{exportLanguage}};
      const picker = {previousElementSibling:{}};
      const label = {dataset:{zh:'每日用量'},textContent:'Daily usage'};
      const document = {
        documentElement:root,
        getElementById:id => id === 'language' ? picker : null,
        querySelectorAll:q => q === '[data-zh]' ? [label] : []
      };
      const window = {};
      let reloads = 0;
      const location = {reload:() => reloads++};
      runInNewContext(source,{window,document,history,localStorage,location});
      return {root,picker,label,locale:window.AtlasLocale,switchTo(lang) {
        picker.value = lang;
        picker.onchange();
        assert.equal(reloads,1);
      }};
    }
  };
}

test('fresh installs use English, remember Chinese and restore the calendar on language changes',() => {
  const tab = session();
  const first = tab.open();
  assert.equal(first.root.lang,'en');
  assert.equal(first.picker.value,'en');
  assert.equal(first.label.textContent,'Daily usage');
  assert.match(first.locale.message('没有读取权限，请检查本机会话目录的权限。'),/Access denied/);
  const data = {weeks:8,end:'2026-05-17',selected:'2026-04-24',expanded:true};
  first.locale.bindCalendar(()=>data,()=>assert.fail());
  first.switchTo('zh-CN');
  assert.equal(tab.stored,'zh-CN');
  const cn = tab.open();
  assert.equal(cn.root.lang,'zh-CN');
  assert.equal(cn.label.textContent,'每日用量');
  let view;
  cn.locale.bindCalendar(()=>data,value=>{view=value;});
  assert.deepEqual({...view},data);
  assert.equal(session({language:tab.stored}).open().locale.zh,true);
  cn.switchTo('en');
  assert.equal(tab.stored,'en');
  assert.equal(tab.open().locale.locale,'en-US');
});

test('language switches preserve valid ranges for other calendars without including session details',() => {
  const tab = session();
  const range = {weeks:12,end:'2026-05-17',selected:'2026-04-24'};
  const first = tab.open();
  first.locale.bindCalendar(()=>({...range,memory:{
    overview:range,claude:{...range,weeks:8},codex:{...range,weeks:0},qwen:{...range,selected:'2025-04-23'}
  }}),()=>assert.fail());
  first.switchTo('zh-CN');
  const cn = tab.open();
  let view;
  cn.locale.bindCalendar(()=>{},value=>{view=value;});
  assert.deepEqual(JSON.parse(JSON.stringify(view.memory)),{overview:range,claude:{...range,weeks:8}});
});

test('offline snapshots start in the exported language without changing app preferences',() => {
  const tab = session({language:'zh-CN',exportLanguage:'en'});
  const first = tab.open();
  assert.equal(first.root.lang,'en');
  first.switchTo('zh-CN');
  assert.equal(tab.open().root.lang,'zh-CN');
  tab.open().switchTo('en');
  assert.equal(tab.stored,'zh-CN');
});

test('language switching works in the current tab with unavailable local storage',() => {
  const tab = session({blocked:true});
  tab.open().switchTo('zh-CN');
  assert.equal(tab.open().locale.zh,true);
  assert.equal(tab.stored,undefined);
});

test('project labels switch without modifying cached notes, titles, amounts or redaction',()=>{
  const localize = runInNewContext(readFileSync(new URL('../web/project-locale.js',import.meta.url),'utf8') +
    '\nlocalizeProject');
  const original = Object.freeze({name:'日常对话',tokens:14,topics:Object.freeze(['界面设计']),
    summary:'主要用于界面设计。',preview:'界面设计'});
  const english = localize(original,false);
  assert.equal(english.name,'General chats');
  assert.equal(english.summary,'Interface design.');
  assert.equal(english.preview,'Interface design');
  assert.equal(english.topics[0],english.preview);
  assert.equal(english.tokens,original.tokens);
  assert.equal(localize(original,true).summary,'界面设计');
  const question = {name:'工作区 2',summary:'咨询了代码优化方面的问题。',preview:'代码优化'};
  assert.equal(localize(question,false).summary,'Asked about code optimization.');
  assert.equal(localize(question,false).name,'Workspace 2');
  const pair = '视频制作与三维渲染';
  assert.equal(localize({preview:pair,summary:'主要用于'+pair+'。'},false).preview,'Video production and 3D rendering');
  assert.equal(localize({summary:'询问了How does CSS work。'},false).summary,'How does CSS work?');
  const user = {name:'界面设计',summary:'修复了场景漫游路线。',preview:'场景漫游路线修复'};
  assert.equal(localize(user,false).name,'Interface Design');
  assert.equal(localize(user,false).summary,'Fixed the scene walkthrough route.');
  assert.equal(localize(user,true).summary,'修复场景漫游路线');
  assert.deepEqual({...localize({name:'Orion',tokens:18},false)},{name:'Orion',tokens:18});
});

test('English covers project names, summaries and hover phrases, including older caches',()=>{
  const localize = runInNewContext(readFileSync(new URL('../web/project-locale.js',import.meta.url),'utf8') +
    '\nlocalizeProject');
  const pair = Object.freeze({name:'云端相册',tokens:507,summary:'完成了《晨光》的完整页面设计。',preview:'《晨光》的页面设计'});
  assert.equal(localize(pair,true).summary,'完成页面设计');
  assert.equal(localize(pair,true).preview,'页面设计');
  assert.equal(localize(pair,false).name,'Cloud Photo Gallery');
  assert.equal(localize(pair,false).summary,'Designed the page.');
  assert.equal(localize({summary:'了解了阴影对性能的影响。'},false).summary,'Learned about the impact of shadows on performance.');
  const unknown = Object.freeze({name:'岚溪',tokens:1,summary:'修复了边缘偏移。',preview:'边缘偏移修复',topics:['调试与修复','自定义']});
  const en = localize(unknown,false);
  assert.equal(en.summary,'Debugging and fixes.');
  assert.equal(en.name,localize({name:unknown.name,tokens:90},false).name);
  assert.notEqual(en.name,localize({name:'岚溪二'},false).name);
  for (const row of [pair,unknown,{name:'中文 Atlas',preview:'调用',summary:'调用。'},{name:'调试',preview:'未知内容'}]) {
    assert.doesNotMatch(JSON.stringify(localize(row,false)),/[\p{Script=Han}。，“”《》]/u);
    assert.equal(localize(row,true).name,row.name);
  }
  const english = {name:'Orion',summary:'Fixed the calendar date picker.',preview:'Fixed calendar date picker'};
  assert.deepEqual({...localize(english,false)},english);
  const reviewed = {...pair,summaryEn:'Redesigned the photo viewer.',previewEn:'Photo viewer design'};
  assert.equal(localize(reviewed,false).summary,reviewed.summaryEn);
  assert.equal(localize(reviewed,false).preview,reviewed.previewEn);
  assert.equal(localize(reviewed,true).summary,'完成页面设计');
  assert.equal(localize(reviewed,false).tokens,507);
  assert.deepEqual({...localize({name:pair.name,tokens:507},false)},{name:'Cloud Photo Gallery',tokens:507});
});
