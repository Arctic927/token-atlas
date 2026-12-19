// Translate the vocabulary produced by the parsers, including earlier caches
// and offline snapshots. Project titles and conversation excerpts stay local
// and retain their original language.
const projectNamesEN = new Map([
  ['日常对话','General chats'], ['共享会话','Shared chats'], ['未命名项目','Untitled project']
]);
const projectTopicsEN = new Map([
  ['视频制作','video production'], ['三维建模与渲染','3D modeling and rendering'],
  ['图片与插画','images and illustration'], ['界面设计','interface design'],
  ['游戏开发','game development'], ['调试与修复','debugging and fixes'],
  ['测试与验证','testing and verification'], ['环境配置','environment setup'],
  ['文档与写作','documentation and writing'], ['数据分析','data analysis'],
  ['资料调研','research'], ['代码优化','code optimization'], ['功能开发','feature development'],
  ['项目协作','general project work'], ['操作审核','action review'],
  ['写作与润色','writing and editing'], ['命令行操作','command-line tasks'],
  ['模型使用','model usage'], ['日常问答','general questions'],
  // Shorter labels used when importing local session files in the browser.
  ['三维渲染','3D rendering'], ['图片制作','image creation'], ['问题排查','troubleshooting'],
  ['测试验证','testing'], ['文档写作','documentation']
]);

function projectSubjectEN(value) {
  if (projectTopicsEN.has(value)) return projectTopicsEN.get(value);
  // Guest previews may join two labels with 与, also present inside labels.
  for (const [key,first] of projectTopicsEN) {
    if (!value.startsWith(key + '与')) continue;
    const second = projectTopicsEN.get(value.slice(key.length + 1));
    if (second) return first + ' and ' + second;
  }
  return '';
}

function localizeProject(project, zh) {
  const item = {...project};
  if (zh) return item;
  const title = value => value[0].toUpperCase() + value.slice(1);
  if (typeof item.name === 'string') {
    item.name = projectNamesEN.get(item.name) ||
      item.name.replace(/^工作区 (?=\d+(?:\/\d\d\/\d\d \d\d:\d\d:\d\d)?$)/, 'Workspace ');
  }
  if (Array.isArray(item.topics)) {
    item.topics = item.topics.map(t => projectTopicsEN.has(t) ? title(projectTopicsEN.get(t)) : t);
  }
  if (typeof item.summary !== 'string') return item;
  const topic = item.summary.match(/^主要用于(.+)。$/)?.[1];
  const question = item.summary.match(/^咨询了(.+)方面的问题。$/)?.[1];
  if (topic || question) {
    const label = projectSubjectEN(topic || question);
    if (label) {
      item.summary = (question ? 'Asked about ' + label : title(label)) + '.';
      if (item.preview === (topic || question)) item.preview = title(label);
    }
  } else if (/^询问了[A-Za-z][^\u3400-\u9fff]+。$/.test(item.summary)) {
    // Older versions wrapped short English questions in Chinese punctuation.
    item.summary = item.summary.slice(3,-1) + '?';
  }
  return item;
}
