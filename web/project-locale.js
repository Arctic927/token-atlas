// Format copies only. Live views, cached days and offline snapshots can switch
// languages without replacing the source text or sending it to a translator.
const localizeProject = (() => {
  const names = new Map([
    ['日常对话','General chats'], ['共享会话','Shared chats'], ['未命名项目','Untitled project'],
    ['游戏策划','Game Design'], ['游戏设计','Game Design'], ['游戏开发','Game Development'],
    ['工作区','Workspace'], ['个人项目','Personal Projects'], ['新建文件夹','New Folder'],
    ['学习笔记','Study Notes'], ['学习','Study'], ['笔记','Notes'], ['工作','Work'],
    ['测试项目','Test Project'], ['测试','Tests'], ['新项目','New Project'], ['项目','Projects'],
    ['网站','Website'], ['前端','Frontend'], ['后端','Backend'], ['工具','Tools'],
    ['桌面应用','Desktop App'], ['移动应用','Mobile App'], ['小程序','Mini App']
  ]);
  const topics = new Map([
    ['视频制作','video production'], ['三维建模与渲染','3D modeling and rendering'],
    ['图片与插画','images and illustration'], ['界面设计','interface design'],
    ['游戏开发','game development'], ['调试与修复','debugging and fixes'],
    ['测试与验证','testing and verification'], ['环境配置','environment setup'],
    ['文档与写作','documentation and writing'], ['数据分析','data analysis'],
    ['资料调研','research'], ['代码优化','code optimization'], ['功能开发','feature development'],
    ['项目协作','general project work'], ['操作审核','action review'],
    ['写作与润色','writing and editing'], ['命令行操作','command-line tasks'],
    ['模型使用','model usage'], ['日常问答','general questions'],
    ['三维渲染','3D rendering'], ['图片制作','image creation'], ['问题排查','troubleshooting'],
    ['测试验证','testing'], ['文档写作','documentation']
  ]);
  const cjk = /[\p{Script=Han}\u3000-\u303f\uff01-\uff60]/u;
  const capitalize = s => s.charAt(0).toUpperCase() + s.slice(1);
  const title = s => s.replace(/\b[a-z]/g, letter => letter.toUpperCase()).replace(/ And /g,' and ');
  function topicEN(s) {
    if (topics.has(s)) return topics.get(s);
    for (const [key,first] of topics) {
      if (!s.startsWith(key + '与')) continue;
      const second = topics.get(s.slice(key.length + 1));
      if (second) return first + ' and ' + second;
    }
    return '';
  }

  // Use whole terms, longest first. A partial match should not turn a
  // specialized term into a different, more specific claim.
  const terms = new Map(Object.entries({
    日期筛选:'date filters',日期选择器:'date picker',日历视图:'calendar view',日历:'calendar',
    用量统计:'usage tracking',用量概览:'usage overview',数据可视化:'data visualization',
    移动端适配:'mobile layout',移动端:'mobile UI',桌面端:'desktop UI',首页:'home page',
    仪表盘:'dashboard',登录页面:'login page',登录界面:'login screen',登录流程:'sign-in flow',
    登录:'sign-in',注册:'registration',账号:'accounts',用户界面:'user interface',界面:'interface',
    布局:'layout',导航栏:'navigation bar',侧边栏:'sidebar',按钮:'buttons',图标:'icons',主题:'theme',
    导出按钮:'export button',下载按钮:'download button',菜单:'menu',深色模式:'dark mode',
    地图编辑器:'map editor',代码编辑器:'code editor',编辑器:'editor',选项:'options',
    配色:'color scheme',网页:'web page',页面:'page',网站:'website',相册:'photo gallery',
    图表:'charts',表格:'tables',搜索功能:'search',搜索:'search',筛选:'filters',表单:'forms',
    文件上传:'file uploads',文件下载:'file downloads',文件清理:'file cleanup',多余文件:'unnecessary files',
    项目文件:'project files',下载流程:'download workflow',下载:'downloads',文件:'files',
    项目总结:'project summary',项目文档:'project documentation',项目结构:'project structure',
    工作流:'workflow',自动化脚本:'automation scripts',脚本:'scripts',接口:'API',数据库:'database',
    数据同步:'data sync',数据处理:'data processing',数据导出:'data export',数据导入:'data import',
    缓存命中率:'cache hit rate',缓存:'cache',加载速度:'load times',启动速度:'startup time',
    内存占用:'memory usage',渲染性能:'rendering performance',性能:'performance',帧率:'frame rate',
    单元测试:'unit tests',自动化测试:'automated tests',测试用例:'test cases',测试:'tests',
    错误处理:'error handling',崩溃:'crashes',权限:'permissions',依赖:'dependencies',插件:'plugin',
    开发环境:'development environment',安装包:'installer',部署流程:'deployment process',
    开发文档:'developer documentation',说明文档:'documentation',文档:'documentation',
    机器学习:'machine learning',模型训练:'model training',训练数据:'training data',数据集:'dataset',
    论文:'research paper',演示文稿:'presentation',研究报告:'research report',报告:'report',章节:'chapter',
    幻灯片:'slides',样式:'styles',批注:'comments',笔记:'notes',课件:'course materials',大纲:'outline',
    操作流程:'the workflow',章节内容:'chapter analysis',分析方法:'analysis methods',
    文件夹:'folder',翻译:'translation',封面:'cover',简历:'resume',内容:'content',
    文字:'text',文案:'copy',字幕:'subtitles',配音:'voiceover',分镜:'storyboard',短片:'short film',
    高清游戏视频:'HD gameplay video',游戏视频:'gameplay video',视频剪辑:'video editing',
    视频:'video',海报:'poster',插画:'illustrations',图片:'images',图像:'images',截图:'screenshots',
    三维模型:'3D model',角色模型:'character model',角色动画:'character animation',模型:'model',
    表情:'facial expressions',动作系统:'motion system',动画:'animation',材质:'materials',贴图:'textures',
    场景漫游路线:'scene walkthrough route',漫游路线:'walkthrough route',镜头:'camera movement',
    场景光照:'scene lighting',光照:'lighting',阴影渲染:'shadow rendering',阴影:'shadows',
    粒子效果:'particle effects',特效:'visual effects',渲染:'rendering',游戏场景:'game scene',
    仿真动作:'realistic movement',毛发:'fur',动画系统:'animation system',动作捕捉:'motion capture',
    地图设计:'map design',场景设计:'scene design',关卡设计:'level design',场景升级:'scene upgrade',
    模型预测:'model predictions',测试环境:'test environment',开发工具:'developer tools',
    场景:'scene',游戏地图:'game map',地图缩放:'map zoom',地图:'map',游戏关卡:'game level',
    关卡:'level',游戏玩法:'gameplay',游戏:'game',路线:'route',角色:'character'
  }).sort(([a],[b]) => b.length - a.length));

  function projectName(name) {
    if (!cjk.test(name)) return name;
    if (names.has(name)) return names.get(name);
    if (/^工作区 \d+(?:\/\d\d\/\d\d \d\d:\d\d:\d\d)?$/.test(name)) return name.replace('工作区','Workspace');
    const label = topicEN(name) || terms.get(name);
    if (label) return title(label);
    for (const [prefix,word] of Object.entries({云端:'Cloud',在线:'Online',本地:'Local',智能:'Smart',
      医学:'Medical',数字:'Digital',个人:'Personal',离线:'Offline',移动:'Mobile',工作:'Work'})) {
      const rest = name.slice(prefix.length);
      const term = terms.get(rest) || topicEN(rest);
      if (name.startsWith(prefix) && term) return word + ' ' + title(term);
    }
    // Unrecognized proper names get a stable alias, independent of date,
    // token ranking and the other projects present in the current view.
    const suffix = [...terms.keys()].find(term => name.endsWith(term));
    const stem = name.match(/[a-z][a-z0-9_.+-]*/ig)?.join(' ') || (suffix ? title(terms.get(suffix)) : 'Project');
    let code = 0;
    for (const ch of name) code = (Math.imul(code,31) + ch.codePointAt(0)) >>> 0;
    return stem + ' ' + code.toString(36).toUpperCase().padStart(5,'0').slice(-5);
  }

  // Older caches can contain full titles and conversational filler. Keep
  // technical names like 3D and CSS, and never recast questions as completed work.
  function concise(value, name) {
    let text = value.trim()
      .replace(/[「“]([^」”\n]{1,16})[」”](?=按钮|菜单|选项|开关|功能|筛选器|模式)/g,'$1')
      .replace(/(?:名为|题为)?(?:《[^》]*》|「[^」]*」|“[^”]*”)\s*的?\s*/g,'')
      .replace(/(?:^|(?<=，))(?:目前|已经|本次|已)+/g,'')
      .replace(/(^|[，、])((?:重新)?\p{Script=Han}{2}(?:并\p{Script=Han}{2})?)了(?=.)/gu,'$1$2')
      .replace(/^(修改|调整|优化|更新|修复)(?:原有的?|现有的?)/,'$1')
      .replace(/^(完成|制作|开发|设计)(?:整套|完整(?!性|度)的?)/,'$1')
      .replace(/(和|与)整套/g,'$1')
      .replace(/^(讨论如何|询问如何)([^，]+?)一下/,'$1$2')
      .replace(/^(讨论如何分析)第[一二三四五六七八九十\d]+章的?内容/,'$1章节内容')
      .replace(/^新增的.+(?:回应|根据|按照).*(?:批注|意见|反馈).*/, '根据批注补充内容')
      .replace(/^(了解|询问|学习)(?:进行|完成)?(?:完整|全部)的流程/,'$1操作流程')
      .replace(/^(询问|咨询)(.+)方面的问题。?$/,'$1$2')
      .replace(/^主要用于/,'').replace(/[。！]+$/,'').trim();
    if (name?.length >= 2 && !terms.has(name)) text = text.replace(name+'的','');
    return text.replace(/\s+/g,' ').trim();
  }

  const actions = {
    重新制作:'Rebuilt',重新设计:'Redesigned',重新生成:'Regenerated',重新构建:'Rebuilt',
    新增:'Added',添加:'Added',补充:'Added',接入:'Integrated',实现:'Implemented',创建:'Created',
    制作:'Created',完成:'Completed',生成:'Generated',开发:'Developed',构建:'Built',搭建:'Set up',
    编写:'Wrote',设计:'Designed',绘制:'Drew',编辑:'Edited',更新:'Updated',调整:'Adjusted',
    修改:'Updated',改进:'Improved',优化:'Optimized',升级:'Upgraded',完善:'Refined',重构:'Refactored',
    修复:'Fixed',修正:'Corrected',排查:'Investigated',清理:'Cleaned up',删除:'Removed',
    部署:'Deployed',安装:'Installed',配置:'Configured',迁移:'Migrated',导出:'Exported',
    整理:'Organized',测试:'Tested',检查:'Checked',验证:'Verified',分析:'Analyzed',
    对比:'Compared',调研:'Researched',研究:'Studied',查阅:'Reviewed',处理:'Processed',
    重制:'Remade',重建:'Rebuilt',改写:'Rewrote',撰写:'Wrote',移除:'Removed',归档:'Archived',
    翻译:'Translated',渲染:'Rendered',复现:'Reproduced',调查:'Investigated',逆向:'Reverse-engineered'
  };

  function subject(text) {
    text = text.trim();
    if (!text) return '';
    if (topicEN(text)) return topicEN(text);
    if (!cjk.test(text)) return text;
    const hits = [];
    for (const [key,term] of terms) {
      const at = text.indexOf(key);
      if (at < 0 || hits.some(h => at < h.end && at+key.length > h.at)) continue;
      hits.push({term,at,end:at+key.length});
    }
    hits.sort((a,b) => a.at-b.at);
    const last = hits.at(-1);
    if (!last) return '';
    // Preserve the object of a change and any explicitly coordinated object.
    // Never present two neighbouring modifiers as separate accomplishments.
    const other = hits.at(-2);
    if (other && other.term !== last.term && /^[、和与及]$/.test(text.slice(other.end,last.at))) {
      return other.term + ' and ' + last.term;
    }
    if (other && last.term === 'mobile layout') return 'mobile layout for the ' + other.term;
    return last.term;
  }

  function englishClause(part) {
    if (!cjk.test(part)) return part;
    if (part === '根据批注补充内容') return 'Expanded the content based on feedback';
    if (/^(整理|完成)项目总结[和与](?:多余)?(?:文件)?清理$/.test(part))
      return 'Summarized the project and cleaned up files';
    const inquiry = part.match(/^(询问|咨询|讨论|了解|学习)(.+)$/);
    if (inquiry) {
      const [,verb,body] = inquiry;
      const relation = body.match(/^(.+?)对(.+?)的影响$/);
      const cause = relation && subject(relation[1]);
      const target = relation && subject(relation[2]);
      const what = cause && target ? 'the impact of ' + cause + ' on ' + target : subject(body);
      if (!what) return '';
      const prefix = /询问|咨询/.test(verb) ? 'Asked about ' : verb === '讨论' ? 'Discussed ' : 'Learned about ';
      return prefix + what;
    }
    const design = part.match(/^完成(.+?)(设计|开发|优化|升级|修复|测试|部署)$/);
    if (design) part = design[2] + design[1];
    const verb = Object.keys(actions).find(key => part.startsWith(key));
    const object = subject(verb ? part.slice(verb.length) : part);
    if (!object) return '';
    if (!verb) return capitalize(object);
    const article = /^(?:calendar|scene|game|date|mobile|page|user|model|character|login|map|app|photo|walkthrough|database|home|search|layout|interface|dashboard|level|workflow|file|script|API|plugin|rendering|navigation|sidebar|color|installer|development|feature|chapter|project|report|video|poster)(?: |$)/i;
    return actions[verb] + (article.test(object) ? ' the ' : ' ') + object;
  }

  function englishText(item, short) {
    const reviewed = short ? item.previewEn || item.summaryEn : item.summaryEn;
    if (reviewed && !cjk.test(reviewed)) return reviewed;
    const source = item.summary || item.preview || '';
    const ask = source.match(/^询问了([a-z][^。]+)。$/i);
    if (ask && !cjk.test(ask[1])) return ask[1] + '?';
    const detail = concise(source,item.name);
    if (!cjk.test(detail)) {
      return short && item.preview && !cjk.test(item.preview) ? item.preview : detail;
    }
    const parts = detail.split(/[，；。]/).filter(Boolean).slice(0,2);
    const phrases = [...new Set(parts.map(englishClause).filter(Boolean))];
    if (phrases.length) {
      if (short) return phrases[0];
      return phrases.map(text => text + (/[.!?]$/.test(text) ? '' : '.')).join(' ');
    }
    const topic = item.topics?.map(topicEN).find(Boolean);
    const question = /^(询问|咨询)/.test(detail);
    const result = question ? 'Asked about ' + (topic || 'the project') : capitalize(topic || 'project work');
    return result + (short ? '' : '.');
  }

  return function localize(project, zh) {
    const item = {...project};
    if (zh) {
      if (item.summary) item.summary = concise(item.summary,item.name);
      if (item.preview) item.preview = concise(item.preview,item.name);
      return item;
    }
    if (item.name) item.name = projectName(item.name);
    if (Array.isArray(item.topics)) item.topics = item.topics.map(t =>
      capitalize(topicEN(t) || (cjk.test(t) ? 'project work' : t)));
    // Brief exports have no descriptions. Don't synthesize any for them.
    if (item.summary) item.summary = englishText(project,false);
    if (item.preview) item.preview = englishText(project,true);
    return item;
  };
})();
