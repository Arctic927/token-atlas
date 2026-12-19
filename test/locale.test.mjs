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
