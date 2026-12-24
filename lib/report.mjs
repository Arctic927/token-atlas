// Only extract short descriptions from user messages and visible assistant updates.
// Never consume tool outputs, private reasoning, or review prompts.
const sensitive = /password|passwd|private[_ -]?key|secret|bearer\s|authorization|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|[^\s@]+@[\w.-]+\.[a-z]{2,}|(?:sk|ghp|gho|github_pat|xox[bp])[-_][\w-]{8,}|[\w+/=-]{32,}|\b\d{10,}\b|(?:\d{1,3}\.){3}\d{1,3}|手机号|身份证|密码|口令|密钥|验证码|凭据|私钥|令牌|cookie|(?:密文|暗号|token|key)\s*[=：:]/i;
const progress = /已(?:经|按|把|将)?(?:完成|修改|更新|创建|添加|接入|实现|生成|改|修|测|做|用|把|将|处理|导|打|建|保|验|合|同步|部署|补|调整|换|写|重新|成功)|完成了|修复|解决了|实现了|补充了|改成|改为|改了|改动|换成|调整了|通过了|测试通过|移除|加入|新增|重构|优化了|修正|导出了|打包|制作了|生成了|验证了|finished|completed|fixed|added|implemented|updated/i;
const englishResult = /^(?:(?:I|We)(?: have|['’]ve)? )?(?:added|adjusted|built|changed|completed|configured|created|designed|deployed|exported|finished|fixed|implemented|improved|installed|migrated|optimized|organized|rebuilt|redesigned|refactored|removed|repaired|resolved|restored|rewrote|set up|updated|upgraded|wrote)\s/i;
const learning = /原理|原因|之所以|关键在|关键是|取决于|本质|意味着|区别|差别|更适合|用于|可以通过|指的是|特点是|因为|因此|通常|需要先|不能直接|只有.+才|决定了|相当于|优点|缺点|用来|由.+组成|分别是|导致|机制是|适用于|表示的是|[a-z]{2,}\s*是(?:一|指|用|把)/i;
const issue = /未能|未完成|没有完成|尚未|仍然无法|还没|还需|暂时无法|未通过|(?<!0 个)失败|无法|报错|阻塞|没能|还不能|不支持|出错|并未/;
const generic = /^(?:没问题|好的|当然|是的|明白|收到|我会|我将|接下来我|如果你|你可以|你现在|你只需|你要|请你|建议你|我建议|我可以|要不要|需要你|现在你|直接打开|点[击开]|下载|查看完整|打开文件|这次我会|这是一个很好的|这一步我会|只需|继续执行|继续推进|继续工作|你说得对|本次回复|The user|As an? |You are|I will|I’ll|I can )|(?:后台运行|右上角|本次对话|执行权限|需要授权|本轮对话|思考过程|自动审批|最终答复|当前会话|请确认|沙箱权限|我接下来|下一步我|AGENTS\.md|SKILL\.md|<\w+>|::[a-z]|[═┌╔╗┃]|\.codex[\\/]|命令如下|路径如下)/i;
const question = /为什么|什么是|是什么意思|原理|区别|怎么|如何|是否|讲解|解释|学习|了解|[?？]/;
const wrapper = /^(?:response annotations|files mentioned|selected text|image attachment|distinguish instructions|my request|current date|environment context|thread context|session context|user request|system prompt|content of|你打开的是|已[经]*打开了|我同意|.{2,20}已经做好了$|查到了|开发执行方|老师[，您]|尊敬的|我在.{0,8}领导|我觉得|我看了|以后你可以|目前有几处细节|你说的这|现[在阶段]*继续|我体验了|已经完成这轮|我现在无法再|首先是|当前时间)/i;
const clean = s => s.replace(/\[([^\]]{0,250})\]\((?:[^()\n]|\([^)\n]*\)){1,800}\)/g,'$1')
  .replace(/[*_]{2}|[\x60~#]/g,'').replace(/^\s*(?:[-•>]+|\d+[.)、])\s*/, '')
  .replace(/^[\s，、：:。|]+|[\s，、：:。|；;]+$/g,'').replace(/\s+/g,' ')
  .replace(/^(?:结论|简单来说|简而言之|一句话总结|总结|核心结论|说明|重点|简短回答|最终结果|结果|本次修改|处理结果|主要改动|知识点|具体来说)[：:，]\s*/, '')
  .replace(/^我(?=已|把|将|完成|修改|修复|做了|添加)/,'').trim();

// A short action can describe the work better than a long verification log.
// Keep title handling here independent of project labels and the active locale.
const verbs = '完成|制作|重制|开发|实现|生成|修复|优化|调整|修改|添加|部署|创建|整理|更新|改进|接入|排查|重建|升级|配置|搭建|设计|清理|迁移|编写|测试|检查|集成|新增|重构|绘制|处理|改写|导出|安装|完善|对比|查找|分析|研究|探索|讨论|学习|了解|修正|解决|撰写|重做|梳理|总结|归档|移除|删除|翻译|剪辑|拍摄|渲染|复现|调查|调研|逆向';
const verbPhrase = '(?:重新)?(?:' + verbs + ')(?:并(?:' + verbs + '))?';
const action = new RegExp('^' + verbPhrase);
const finishedAction = new RegExp('^(?:已(?:经)?' + verbPhrase + '|' + verbPhrase + '了)');
// "The layout is finished" and "Finished the layout" describe the same work.
// Only invert explicit completion statements with a concrete deliverable.
function completedSubject(line) {
  const match = line.match(/^(.{2,27}?)(?:已经|已)(制作|设计|开发|修复|优化|部署|配置|整理)?完成[。！]?$/);
  if (!match || /[你我他，：:？?]|无法|未能|没有|不能|尚未|是否|如果|预计|计划|需要|任务|全部|所有|以上|操作|本次|当前/.test(match[1])) return line;
  return (match[2] || '完成') + '了' + match[1];
}
const vagueChange = /^(?:已(?:经)?)?(?:修改|调整|更新|处理|改动)了?(?:原有|原来|当前|现有|之前|原先)|^(?:已(?:经)?)?(?:完成|修改|更新|处理|修复)了?(?:相关|全部|所有|本次|项目|这些)?(?:工作|内容|任务|调整|修改|改动|文件|问题|代码|需求|功能|项目|版本)$/;
const vagueEnglish = /^(?:changed|updated|completed|finished|fixed) (?:the |an? )?(?:existing |original |old |requested |related |project )?(?:project|files?|code|tasks?|changes?|issues?|work|updates?)\.?$/i;
function omitTitles(text) {
  return text.replace(/\s+(?:called|named|for)\s+(?:"[^"\n]{1,80}"|“[^”\n]{1,80}”)/gi,'')
    .replace(/[「“]([^」”\n]{1,16})[」”](?=按钮|菜单|选项|开关|功能|筛选器|模式)/g,'$1')
    .replace(/(?:(?:名为|标题为|题为|名叫|代号为)\s*)?(?:《[^》\n]{1,80}》|「[^」\n]{1,80}」|“[^”\n]{1,80}”)(?:\s*的)?/g, '')
    .replace(/\s+/g, ' ').trim();
}

function linesOf(source) {
  if (typeof source !== 'string') return [];
  const text = source.slice(0,8000).split(/^\s*(?:\x60{3}|~~~).*$/m).filter((_,i)=>i%2===0).join('\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ');
  const lines = [];
  for (const raw of text.split('\n').slice(0,70)) {
    if (raw.length > 1000 || sensitive.test(raw) || /^\s*[\[<{|!]|sandbox_mode|approval_policy|××|入职以来|入职.{1,6}以来|手机号|身份证号/i.test(raw)) continue;
    for (const part of clean(raw).split(/[。！；]|(?<=\.)\s+/)) {
      let line = clean(part);
      if (line.length > 108) {
        const cut = line.slice(0,105).lastIndexOf('，');
        if (cut < 25) continue;
        line = line.slice(0,cut);
      }
      if (line.length < 6 || (line.length < 10 && !finishedAction.test(completedSubject(line))) || generic.test(line) || wrapper.test(line) || sensitive.test(line) ||
          /https?:|[a-z]:[\\/]|[\\/]{2}|[\\/][\w.-]+[\\/]|[{}<>|]|^\d+$|\.{3}|[a-z]:\d+:\d+|\.ps1\b|^\s*[$#]|→.*→/i.test(line)) continue;
      if (!/[\u3400-\u9fff]{2}|[a-z]{4}\s+[a-z]{3}/i.test(line)) continue;
      lines.push(line);
    }
  }
  return lines;
}

export function requestNote(text) {
  if (typeof text !== 'string' || /^\s*(?:<|# AGENTS|You are|You have|Your task|Please review|Review the|The user)/i.test(text)) return null;
  const line = linesOf(text.split(/# My request:\s*/i).at(-1)).find(t =>
    !/^(?:附件|我的要求|接下来|继续$|你说的|接着来|现在开始|把这几项|还需要你|我不知道)/i.test(t));
  if (!line) return null;
  return { kind: question.test(line) ? '提问' : '任务', text:line.replace(/^(?:我希望你|我想让你|我想要你|帮我|请你|麻烦你|请帮我)\s*/, '') };
}

export function resultNotes(text, asked = false) {
  const candidates = [];
  for (const [i,source] of linesOf(text).entries()) {
    const line = completedSubject(source);
    if (/[？?]|^(?:我想|请|如果要|你希望|你需要|为了|下一步|建议|如果想)/.test(line)) continue;
    const kind = issue.test(line) ? '问题' : (progress.test(line) || englishResult.test(line) || finishedAction.test(line)) && !/可以改|就能|如果|需[要先]|要做|应该|打算|计划|建议|准备|等.+后|有待/.test(line) ? '进展' :
      learning.test(line) || asked ? '要点' : '记录';
    const score = (kind === '进展' ? 8 : kind === '要点' ? 7 : kind === '问题' ? 5 : 0)
      + (line.length >= 17 && line.length < 85 ? 3 : 0) + (i===0?4:i<4?2:0)
      + (/[A-Za-z]{2,}/.test(line)?1:0) - (/^(?:它|这|目前|另外|以及|所以|也|还有|但|不过|同时|其中|然后)/.test(line)?3:0);
    const detail = (vagueChange.test(line) || vagueEnglish.test(line) ? -4 : finishedAction.test(line) ? 3 : 0)
      - (/这[些四两]|前[三两二]项|已打开|文件已备份|文件路径|以下路径|继续推进|尚未修改|已重新打开|备份已完成|已完成并写回|当前仍是|已经做好了|第一步是|在这些地方|模板实例/.test(line)?6:0);
    if (score+detail >= 6) candidates.push({ kind, text:line, score:score+detail });
  }
  candidates.sort((a,b)=>b.score-a.score);
  const first = candidates[0];
  const second = candidates.find(c => c.kind !== first.kind && c.kind !== '记录' && c.score >= 8) ||
    candidates.find(c => c !== first && c.score >= 8);
  return [first,second].filter(Boolean);
}

function similar(a,b) {
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const pairs = new Set();
  for (let i=1;i<a.length;i++) pairs.add(a.slice(i-1,i+1));
  let count=0;
  for (let i=1;i<b.length;i++) if (pairs.has(b.slice(i-1,i+1))) count++;
  return count > Math.min(a.length,b.length)*.68;
}

export function selectNotes(notes, limit=4) {
  const ranked = [...notes].sort((a,b) => b.priority-a.priority || b.at-a.at);
  const picked = [];
  for (const entry of ranked) {
    if (picked.some(item=>similar(item.text,entry.text))) continue;
    if (picked.length && ['记录','任务','提问'].includes(entry.kind) && picked[0].priority > 9) continue;
    picked.push(entry);
    if (picked.length === limit) break;
  }
  return picked;
}

// Keep technical terms like 3D and UE5, but omit counts and implementation details.
const measurements = /(?:约|共计|总计|共|全部|合计)?\s*(?:\d+(?:\.\d+)?|[零一二两三四五六七八九十百千]+)\s*(?:分钟|小时|毫秒|秒钟?|个|项|次|段|处|张|组|份|套|轮|台|款|幅|条|首|页|批|层|帧|关卡|种|场|部|位|盏|fps|[kmg]i?b|%|％|px)(?:的)?/gi;
const detailOnly = /测试通过|验证通过|通过了?.*(?:测试|检查|验证)|平均帧率|实测|运行日志|打包日志|零错误|已备份|警告|断言|耗时|累计|剩余|^\d|[=<>]|[\\/][A-Za-z0-9_.-]+|[\w]+_[\w]+|(?:\d+\s*[×x]\s*\d+)|\d+[%％]|第[一二三四五六七八九十\d]+(?:次|轮|项|步)/i;

function activityClause(raw) {
  const text = raw.replace(/[（(][^（）()]*[）)]/g, '')
    .replace(/(?:这|本|上一|新一)(?:一)?(?:轮|次|批|版)(?:的)?/g,'')
    .replace(/\d{3,4}p\b|\d+K(?=视频|画面)/gi,'高清')
    .replace(measurements, '')
    .replace(/^(?:今天|目前|现在|刚才|已经|我已|我们|另外|同时|还|并且|我|已)+/,'')
    .replace(/^(完成|制作|生成|实现|修复|优化|调整|修改|部署|创建|整理|添加|更新|重制|改进|重新制作|配置|重建|接入|开发|升级|学习|了解)(?!并|已)(?:(?:好|完)?了)?/,'$1了')
    .replace(/^((?:修改|调整|更新|处理)了?)(?:原有|原来|当前|现有|之前|原先)的?/,'$1')
    .replace(/^(完成了|制作了|生成了|实现了)(?:完整(?!性|度)|整套|全新|全部)的?/,'$1')
    .replace(/([和与及])(?:整套的?|完整的|全新的)/g,'$1')
    .replace(/^(?:了|新的|关于|一下)|[。！？?!]+$/g,'')
    .replace(/你指定的|你选定的|你提供的|给你|按照你的要求/g,'')
    .replace(/\s+/g, ' ').trim();
  if (text.length < 5 || text.length > 34 || detailOnly.test(raw) || sensitive.test(text) || vagueChange.test(text) ||
      /^完成了?(?:优化|制作|清理|升级|修改|整理|部署|开发|设计|筛选)$|^(?:新增|添加)的|^(?:调整|更新|修复|修改|移除)了?(?:它们|这[个种道])/.test(text) ||
      /(?<![A-Za-z0-9])\d+(?![A-Za-z0-9])|[零一二两三四五六七八九十]+(?:遍|款|次|分钟|小时|天|版|秒|轮|阶段)|完整通关测试|编译通过|打包通过|检查通过|测试断言|通过验证|[你我]|了(?:并|这|好|上述|已|完成)|^(?:完成|修复|部署|整理)(?:已|完成)|写回主工程|逐项迭代|^.{0,3}了.{0,1}$/.test(text) ||
      /^(?:这|那|它|你|其中|但是|然后|还有|并|因为|所以|如果|可以|还需|已经|完成了(?:这些|这部分|上述)|[\d.]+$)|[：:，,、和与及在的把到从将于]$/.test(text)) return '';
  return text;
}

function questionSummary(raw) {
  if (!/(?:如何|怎么|学[会习]|为什么|什么|哪些|技巧|原理|区别|解释|[？?])/.test(raw)) return '';
  const subject = raw.replace(/^(?:我想知道|我想了解|我想问一下|我想问|请问|请|能不能|可以|讲解一下|解释一下|帮我理解|帮我了解)\s*/,'')
    .replace(/[？?。]+$/,'').replace(/^怎么(?:样|才能)?/,'如何')
    .replace(/^(?:我想|我需要|我想请教|请教一下)/,'')
    .replace(measurements,'')
    .replace(/^什么是(.+)$/,'$1的含义').replace(/^(.+?)是什么意思$/,'$1的含义');
  if (!subject || subject.length > 28 || sensitive.test(subject) || detailOnly.test(subject) ||
      /[，。！？,]|[你我]|[0-9]+(?:个|次|张|组|份|项|分钟|小时|秒)/.test(subject)) return '';
  return '询问了' + subject;
}

function learningSummary(text) {
  const technique = text.match(/^(?:可以|可)?(?:通过|使用|利用|用)(.{2,12}?)(?:来|可以|能够|能)(.{2,14})$/);
  if (technique) return '了解了如何用' + technique[1] + technique[2];
  const relation = text.match(/^(.{2,14}?)(?:取决于|受制于)(.{2,13})$/);
  if (relation) return '了解了' + relation[2] + '对' + relation[1] + '的影响';
  const concept = text.match(/^(.{2,12}?)(指的是|是指|用于|是一种|是一个|的作用是|的原理是)/);
  if (concept && !/若|主要|还是|只能|已经|想要|用来|适合|应该|^(?:这|它|进行|方便|让)/.test(concept[1])) {
    const subject = concept[2] === '的原理是' ? '原理' : /用于|作用/.test(concept[2]) ? '用途' : '含义';
    return '了解了' + concept[1] + '的' + subject;
  }
  if (/^(学习|了解|研究|探索|讨论|询问|咨询|查阅)/.test(text)) return text;
  if (/的(区别|差异|技巧|方法|原理|用法|流程|影响)$/.test(text)) return '了解了' + text;
  if (/^(如何|怎样|为什么|怎么)/.test(text)) return '了解了' + text;
  return '';
}

// Only use short completed actions from public assistant replies. Keep English
// requests, instructions, measurements and diagnostic output out of summaries.
function englishActivity(raw) {
  if (!englishResult.test(raw) || sensitive.test(raw) || detailOnly.test(raw)) return '';
  const text = raw.replace(/^(?:I|We)(?: have|['’]ve)? /i,'').replace(/\.$/,'').trim();
  if (text.length > 72 || !/^[a-z]+(?:[ -][a-z]+)+$/i.test(text) ||
      /\b(?:not|never|failed|pending|but|if|would|might|unless|credentials?|passphrases?|pin|tokens?|keys?|login|username|emails?|address|phone|code is|you|your)\b/i.test(text) ||
      /\b(?:and|or|for|to|the|with|a|an|on|in|from|by|of|at|as|into)$/i.test(text)) return '';
  return text[0].toUpperCase() + text.slice(1) + '.';
}

export function usageSummary(notes, topics=[]) {
  const candidates = [];
  for (const {kind,text,priority=0} of notes) {
    const description = omitTitles(text);
    if (kind === '提问') {
      const answer = questionSummary(description);
      if (answer) candidates.push({text:answer,score:20});
      continue;
    }
    for (const [position,raw] of description.split(/[。，；！？\n]|,\s/).entries()) {
      const score = Math.min(priority,18) / 6 - position;
      if (kind === '进展') {
        const result = englishActivity(raw);
        if (result) {
          if (!vagueEnglish.test(result)) candidates.push({text:result,score:22+score});
          continue;
        }
      }
      const clause = activityClause(kind === '进展' ? completedSubject(raw.trim()) : raw);
      if (!clause) continue;
      const learned = learningSummary(clause);
      if (learned) candidates.push({text:learned,score:19+score});
      if (kind === '要点' || kind === '问题' || /尚未|未能|没能|未完成|没有|未通过|失败|无法|还没|不支持|计划|准备|将要/.test(clause)) continue;
      if (action.test(clause)) {
        const task = kind === '任务';
        const value = task ? '讨论了如何' + clause.replace(/^(.{2,4}?)了/,'$1') : clause;
        const specificity = vagueChange.test(raw) || /^(检查|测试|验证)/.test(clause) ? -5 : 0;
        candidates.push({text:value,score:score + specificity + (task ? 9 : kind === '进展' ? 22 : 15)});
      }
    }
  }
  const best = candidates.sort((a,b)=>b.score-a.score)[0];
  if (best) return best.text.endsWith('.') ? best.text : best.text + '。';
  if (!topics.length) return '';
  const subject = topics[0];
  if (notes.some(n=>n.kind==='提问') && subject !== '项目协作') return '咨询了' + subject + '方面的问题。';
  return '主要用于' + subject + '。';
}

// Keep both the work and the learning topic when the detail has two clauses.
export function previewOf(summary) {
  if (englishResult.test(summary)) {
    const short = summary.replace(/\.$/,'').replace(/^(\w+) (?:the|an?) /i,'$1 ');
    const core = short.split(/ (?:for|using|with|by) /i,1)[0];
    return core.length >= 16 ? core : short;
  }
  const parts = summary.split(/[，。；！？]/).map(part => part.trim()).filter(Boolean);
  const phrases = parts.slice(0,2).map(part => {
    const text = part.replace(/^主要用于/,'').replace(/^(?:询问了|咨询了)(?:关于|如何)?/,'')
      .replace(/^(学习|了解)了(?:如何|怎样)?/,'$1')
      .replace(/^(?:完成了|做了|用[^，]{1,10}制作了)/,'')
      .replace(/(相关的知识|方面的问题|的方法|的技巧)$/,'')
      .replace(/阴影渲染对/g,'阴影对').trim();
    const match = text.match(/^(修复|调整|整理|更新|升级|优化|制作|重建|配置|部署|排查|迁移|安装|开发|清理|设计|测试|分析|验证)了(.+)$/);
    if (match && !/[让把给，]|如何|能否/.test(match[2])) return match[2].trim() + match[1];
    return text.replace(/^(.{2}(?:并.{2})?)了/,'$1');
  }).filter(Boolean);
  return [...new Set(phrases)].join('与');
}

// Keep the index small even for conversations with hundreds of turns.
export function reportEvent(record, event, day, count) {
  if (!day || record.review || record.child) return;
  const p = event.payload;
  const at = Date.parse(event.timestamp);
  const add = (entry, priority) => {
    const list = (record.reports ||= {})[day] ||= [];
    list.push({kind:entry.kind,text:entry.text,priority,at});
    if (list.length > 12) record.reports[day] = selectNotes(list,8);
  };
  if (p.type === 'task_started') {
    delete record.request;
    record.turnUsage = 0;
    return;
  }
  if (p.role === 'user' || p.type === 'user_message') {
    const value = p.type === 'user_message' ? p.message : p.content?.find?.(c => c.type === 'input_text')?.text;
    const note = requestNote(value);
    if (note) record.request = {...note,day};
    return;
  }
  if (count) {
    record.turnUsage = (record.turnUsage || 0) + count;
    if (record.request?.day === day && !record.request.used) {
      add(record.request,3);
      record.request.used = true;
    }
    return;
  }
  if (p.phase === 'commentary') {
    const text = p.content?.find?.(c => c.type === 'output_text')?.text;
    const note = resultNotes(text).find(n => n.kind !== '记录' && n.text.length > 18 &&
      !/我[再先在]|现在|接下来|下一步|正在|准备|计划|后续|[，。]我|[，。]再|会继续|需要你/.test(n.text));
    if (note) add({kind:note.kind === '要点' ? '要点' : '过程',text:note.text},Math.min(8,note.score/2));
    return;
  }
  const source = p.type === 'task_complete' ? p.last_agent_message :
    p.phase === 'final_answer' ? p.message || p.content?.find?.(c => c.type === 'output_text')?.text : null;
  if (!source) return;
  const notes = resultNotes(source, record.request?.kind === '提问');
  for (const n of notes) {
    const priority = n.score + Math.min(5, Math.log10(Math.max(1,record.turnUsage || 0))/1.6);
    add(n, priority);
  }
  if (p.type === 'task_complete') { delete record.request; record.turnUsage = 0; }
}
