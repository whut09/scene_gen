import assert from "node:assert/strict";
import test from "node:test";
import { createFixtureProject } from "../../../tests/fixtures/project";
import { evaluateDraft } from "./draft-rules";

test("ellipsis in a preserved headline does not count as truncated narration", async () => {
  const title = "女子用AI意外救下前夫一命……";
  const text = title + "。医生核对检查结果后安排手术，患者一周后出院。";
  const base = createFixtureProject();
  const project = createFixtureProject({
    meta: { ...base.meta, title },
    sources: [{ ...base.sources[0], title }],
    narration: text,
    narrationSegments: [{ sceneIndex: 0, text }],
  });
  let result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some(issue => issue.code === "narration_truncated_fragment" || issue.code === "value_revealed_too_late"), false);
  project.narrationSegments![0].text += "后续……。";
  result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some(issue => issue.code === "narration_truncated_fragment"), true);
  project.narrationSegments![0].text = "医生核对检查结果后安排手术。";
  project.narration = project.narrationSegments![0].text;
  result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some(issue => issue.code === "title_not_spoken_first"), true);
});

test("news titles keep GitHub as source wording and still reject title rewrites", async () => {
  const title = "比Jev更爆火！逆向灭霸 REA 一天登顶GitHub";
  const base = createFixtureProject();
  const project = createFixtureProject({
    meta: { ...base.meta, title },
    sources: [{ ...base.sources[0], kind: "webpage", contentType: "news", title, url: "https://www.36kr.com/p/4020977643671686" }],
    scenes: [{ type: "title", duration: 10, kicker: "逆向工程", headline: title, subhead: "智能体调用逆向工具", sources: ["核心事实"] }],
    narration: title + "。智能体调用逆向工具。",
    narrationSegments: [{ sceneIndex: 0, text: title + "。智能体调用逆向工具。" }],
  });
  assert.equal((await evaluateDraft(project, 40, "")).issues.some(issue => issue.code === "source_title_not_preserved"), false);
  project.meta.title = title.replace("GitHub", "开源项目");
  assert.equal((await evaluateDraft(project, 40, "")).issues.some(issue => issue.code === "source_title_not_preserved"), true);
});

test("news title gate uses the captured source title if mutable title fields are rewritten together", async () => {
  const originalTitle = "百度发布全新人工智能模型，支持多项实用功能";
  const rewrittenTitle = "百度推出新模型，功能全面升级";
  const base = createFixtureProject();
  const project = createFixtureProject({
    meta: { ...base.meta, title: rewrittenTitle },
    sources: [{ ...base.sources[0], kind: "webpage", contentType: "news", title: rewrittenTitle, originalTitle, url: "https://example.com/news" }],
    scenes: [{ type: "title", duration: 10, kicker: "模型发布", headline: rewrittenTitle, subhead: "模型新增多项功能", sources: ["模型更新"] }],
    narration: rewrittenTitle + "。模型新增多项功能。",
    narrationSegments: [{ sceneIndex: 0, text: rewrittenTitle + "。模型新增多项功能。" }],
  });

  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "source_title_not_preserved"), true);
});

test("source titles about performance drift and content removal reveal the result", async () => {
  for (const title of ["字节 Seed 团队发现 DeepSeek“抽风”原因，长上下文可能性能漂移", "别让AI糟蹋了四大名著 微信下架2.6万余条AI魔改视频"]) {
    const project = createFixtureProject({ meta: { ...createFixtureProject().meta, title }, narration: title + "。新闻日期：2026年10月9日。下文说明具体范围和来源。" });
    const result = await evaluateDraft(project, 40, "");
    assert.equal(result.issues.some(issue => issue.code === "value_revealed_too_late" || issue.code === "hook_value_missing"), false);
  }
});

test("objective factual endings do not need warnings or advice", async () => {
  const title = "云服务推出新模型并开放 API 调用";
  const base = createFixtureProject();
  const project = createFixtureProject({
    meta: { ...base.meta, title },
    narrationSegments: [
      { sceneIndex: 0, text: title + "。团队公布模型能力和上线范围。" },
      { sceneIndex: 1, text: "API 已向开发者开放，控制台同步更新接入文档。" },
    ],
    narration: title + "。团队公布模型能力和上线范围。API 已向开发者开放，控制台同步更新接入文档。",
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some(issue => issue.code === "empty_summary_close"), false);
});

test("a cautionary phrase does not redeem a repetitive ending", async () => {
  const title = "云服务推出新模型并开放 API 调用";
  const base = createFixtureProject();
  const repeated = title + "。团队公布模型能力和上线范围。模型已向开发者开放，控制台同步更新接入文档。";
  const project = createFixtureProject({
    meta: { ...base.meta, title },
    narration: repeated + title + "，不能忽视这一变化。",
    narrationSegments: [
      { sceneIndex: 0, text: repeated },
      { sceneIndex: 1, text: title + "，不能忽视这一变化。" + repeated },
    ],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some(issue => issue.code === "empty_summary_close"), true);
});

test("news gate preserves a technical source title when its next sentence explains the term", async () => {
  const title = "JEV RAG：更高效的 RAG 系统解决方案？";
  const project = createFixtureProject({
    meta: { ...createFixtureProject().meta, title },
    narration: title + "。新闻日期：2026年10月8日。RAG 也就是检索增强生成，先找资料再回答，帮助开发者核对来源。",
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "news_jargon_unexplained"), false);
  project.narration = title + "。新闻日期：2026年10月8日。开发者可评估调用成本。";
  const missingExplanation = await evaluateDraft(project, 40, "");
  assert.equal(missingExplanation.issues.some((issue) => issue.code === "news_jargon_unexplained"), true);
});

test("draft gate rejects long news targets", async () => {
  const project = createFixtureProject();
  const result = await evaluateDraft(project, 75, "");
  assert.equal(result.issues.some((issue) => issue.code === "platform_duration_mismatch"), true);
});

test("draft gate rejects news narration that cannot finish within a scene", async () => {
  const project = createFixtureProject({
    meta: { ...createFixtureProject().meta, durationSeconds: 10 },
    scenes: [{ type: "title", duration: 3, kicker: "新闻", headline: "核心结果", subhead: "普通读者需要知道的变化", sources: ["事实"] }],
    narration: "这是一段超过当前画面时长的新闻旁白，需要完整讲清楚结果、影响、证据和限制，否则画面会在句子播完之前切换到下一屏。",
    narrationSegments: [{ sceneIndex: 0, text: "这是一段超过当前画面时长的新闻旁白，需要完整讲清楚结果、影响、证据和限制，否则画面会在句子播完之前切换到下一屏。" }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "narration_scene_overflow"), true);
});

test("draft gate reports a title repeated anywhere in narration", async () => {
  const project = createFixtureProject({
    narration: "开源视频生成工具发布新版本。它直接减少重复操作。开源视频生成工具发布新版本。",
    narrationSegments: [{
      sceneIndex: 0,
      text: "开源视频生成工具发布新版本。它直接减少重复操作。开源视频生成工具发布新版本。",
      audioStartSeconds: 0,
      durationSeconds: 10,
    }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "title_repeated_in_narration"), true);
});

test("draft scene coverage uses measured audio once synthesized and still rejects overruns", async () => {
  const project = createFixtureProject();
  const segment = project.narrationSegments![0];
  segment.text = "这是一段已经合成的完整中文旁白，实际语音播放时间与字数估算不同，需要使用音频时长来判断画面是否覆盖整段内容。";
  project.audio = { src: "/generated/test.wav", durationSeconds: 5, provider: "indextts" };
  segment.durationSeconds = 5;
  project.scenes[0].duration = 5;
  assert.equal((await evaluateDraft(project, 40, "")).issues.some(issue => issue.code === "narration_scene_overflow"), false);
  segment.durationSeconds = 6;
  assert.equal((await evaluateDraft(project, 40, "")).issues.some(issue => issue.code === "narration_scene_overflow"), true);
});

test("draft gate allows repository names after one complete opening title", async () => {
  const project = createFixtureProject({
    meta: {
      title: "witr",
      createdAt: "2026-08-08T00:00:00.000Z",
      width: 1080,
      height: 1920,
      fps: 30,
      durationSeconds: 10,
      sourceCount: 1,
    },
    sources: [{
      id: "source-1",
      kind: "github",
      title: "witr",
      url: "https://github.com/pranshuparmar/witr",
      source: "GitHub",
      summary: "A process investigation tool.",
      score: 100,
      tags: ["repository"],
      repo: "pranshuparmar/witr",
    }],
    narration: "开源项目推荐：witr。端口被占用时，它能追溯启动源头。witr 会串起父子进程和命令参数。",
    narrationSegments: [{
      sceneIndex: 0,
      text: "开源项目推荐：witr。端口被占用时，它能追溯启动源头。witr 会串起父子进程和命令参数。",
      audioStartSeconds: 0,
      durationSeconds: 10,
    }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "title_repeated_in_narration"), false);
});

test("draft gate rejects equivalent repository homepage titles repeated with different separators", async () => {
  const project = createFixtureProject({
    meta: { title: "diagram-design", createdAt: "2026-08-12T00:00:00.000Z", width: 1080, height: 1920, fps: 30, durationSeconds: 40, sourceCount: 1 },
    sources: [{ id: "source-1", kind: "github", title: "diagram-design", url: "https://github.com/cathrynlavery/diagram-design", source: "项目资料", summary: "让智能体生成专业技术图表", score: 100, tags: ["repository"], repo: "cathrynlavery/diagram-design", metrics: { stars: 8000 } }],
    scenes: [{ type: "title", duration: 10, kicker: "今日开源热点趋势项目推荐", headline: "今日开源热点趋势项目推荐：diagram-design｜让智能体生成专业技术图表", subhead: "用途：让智能体生成专业技术图表；适用场景：架构图", sources: ["8000 Stars"] }],
    narration: "今日开源热点趋势项目推荐：diagram-design｜让智能体生成专业技术图表。今日开源热点趋势项目推荐：diagram-design，让智能体生成专业技术图表。",
    narrationSegments: [{ sceneIndex: 0, text: "今日开源热点趋势项目推荐：diagram-design｜让智能体生成专业技术图表。今日开源热点趋势项目推荐：diagram-design，让智能体生成专业技术图表。" }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "title_repeated_in_narration"), true);
});

test("draft gate rejects cleanup-created dangling narration fragments", async () => {
  const project = createFixtureProject({
    narration: "技术说明。并为生成文件附加。实际使用还要结合检测工具，以及其他。三周内继续迭代后。",
    narrationSegments: [{
      sceneIndex: 0,
      text: "技术说明。并为生成文件附加。实际使用还要结合检测工具，以及其他。三周内继续迭代后。",
      audioStartSeconds: 0,
      durationSeconds: 10,
    }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "narration_truncated_fragment"), true);
});

test("draft gate rejects generic narration filler in every synthesis field", async () => {
  const phrases = [
    "这意味着",
    "这说明",
    "这条新闻讲的是",
    "这条新闻说的是",
    "这条新闻的核心价值",
    "这条新闻真正的信号",
    "这条新闻的重点",
    "这次真正改变的是",
    "真正改变的是",
    "这条新闻真正说了什么",
    "对普通用户来说",
    "普通读者先看",
    "能不能让创作更简单",
    "用途：用于文字和推理任务",
    "用途：用于文字生成和推理任务",
  ];
  for (const phrase of phrases) {
    const project = createFixtureProject({
      scenes: [{ type: "title", duration: 10, kicker: "新闻", headline: "产品负责人创办新公司", subhead: `${phrase}：公司开始研发长期任务智能体。`, sources: ["事实"] }],
      narration: `产品负责人创办新公司。${phrase}：公司开始研发长期任务智能体。`,
      narrationSegments: [{
        sceneIndex: 0,
        text: "产品负责人创办新公司。公司开始研发长期任务智能体。",
        ttsText: `产品负责人创办新公司。${phrase}：公司开始研发长期任务智能体。`,
      }],
    });
    const result = await evaluateDraft(project, 40, "");
    assert.equal(result.issues.some((issue) => issue.code === "generic_transition_filler"), true, phrase);
  }
});

test("draft gate preserves the source news title and rejects article wording", async () => {
  const title = "刚刚，全球最强GPT-6 Astra来了，人类进入AGI时代";
  const project = createFixtureProject({
    meta: { title: "GPT-6 Astra 发布：评测、操作与开放限制", createdAt: "2026-09-04T00:00:00.000Z", width: 1080, height: 1920, fps: 30, durationSeconds: 40, sourceCount: 1 },
    sources: [{ id: "source-1", kind: "webpage", contentType: "news", title, url: "https://www.36kr.com/p/3968652629422337", source: "核心事实", summary: "模型发布和公开演示。", score: 1, tags: [] }],
    scenes: [{ type: "title", duration: 10, kicker: "模型发布", headline: "GPT-6 Astra 发布：评测、操作与开放限制", subhead: "文章披露了评测结果。", sources: ["公开信息"] }],
    narration: "GPT-6 Astra 发布：评测、操作与开放限制。",
    narrationSegments: [{ sceneIndex: 0, text: "GPT-6 Astra 发布：评测、操作与开放限制。文章披露了评测结果。" }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "source_title_not_preserved"), true);
  assert.equal(result.issues.some((issue) => issue.code === "news_article_wording_exposed"), true);
});

test("draft gate recognizes prevention value in a long source title", async () => {
  const title = "Anthropic为Claude文本添加隐形水印 防范AI内容冒充原创";
  const project = createFixtureProject({
    meta: { title, createdAt: "2026-08-11T00:00:00.000Z", width: 1080, height: 1920, fps: 30, durationSeconds: 40, sourceCount: 1 },
    sources: [{ id: "source-1", kind: "webpage", contentType: "technical-article", title, url: "https://example.com/watermark", source: "技术资料", summary: "文本水印用于防范内容冒充原创。", score: 1, tags: [] }],
    narration: `${title}。它把可检测特征写进文本结构。`,
    narrationSegments: [{ sceneIndex: 0, text: `${title}。它把可检测特征写进文本结构。`, audioStartSeconds: 0, durationSeconds: 10 }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "value_revealed_too_late"), false);
});

test("draft gate recognizes an immediate market-exit result without generic filler", async () => {
  const title = "批量博主集体停更，AI漫剧泡沫开始破裂";
  const project = createFixtureProject({
    meta: { title, createdAt: "2026-08-19T00:00:00.000Z", width: 1080, height: 1920, fps: 30, durationSeconds: 40, sourceCount: 1 },
    sources: [{ id: "source-1", kind: "webpage", contentType: "news", title, url: "https://example.com/news", source: "核心事实", summary: "粗放生产者正在退场。", score: 1, tags: [] }],
    narration: `${title}。监管收紧、成本上涨和低质内容失去流量，粗放生产者正在退场。`,
    narrationSegments: [{ sceneIndex: 0, text: `${title}。监管收紧、成本上涨和低质内容失去流量，粗放生产者正在退场。` }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "value_revealed_too_late"), false);
  assert.equal(result.issues.some((issue) => issue.code === "generic_transition_filler"), false);
});

test("an account-suspension report is an immediate factual news hook", async () => {
  const title = "无预警，OpenAI 突然大规模封号";
  const base = createFixtureProject();
  const project = createFixtureProject({
    meta: { ...base.meta, title },
    sources: [{ ...base.sources[0], kind: "webpage", contentType: "news", title, url: "https://www.36kr.com/p/4059618356089985", summary: "用户报告账户停用。" }],
    narration: `${title}。多类套餐用户报告账户停用。`,
    narrationSegments: [{ sceneIndex: 0, text: `${title}。多类套餐用户报告账户停用。` }],
  });
  const result = await evaluateDraft(project, 40, "");
  assert.equal(result.issues.some((issue) => issue.code === "hook_value_missing" || issue.code === "value_revealed_too_late"), false);
});
test("ranking results and measured output speed reveal value in preserved news headlines", async () => {
  for (const title of ["Arena 公布新一轮 AI 大模型周榜：Claude Opus 5.5 Max 首登智能体榜首，国产多模型稳定中上游", "每秒狂喷近500个token！智谱GLM-5.3高速版悄悄亮相"]) {
    const project = createFixtureProject({ meta: { ...createFixtureProject().meta, title }, narration: title + "。数据需要结合具体测试条件阅读。" });
    const result = await evaluateDraft(project, 40, "");
    assert.equal(result.issues.some(issue => issue.code === "value_revealed_too_late" || issue.code === "hook_value_missing"), false);
  }
});

test("model distillation defenses do not require new-model API or speed details", async () => {
 const base=createFixtureProject(); const title='Anthropic 推出新防护措施，模型蒸馏攻击窃取数据量最高降低 99%';
 const project=createFixtureProject({meta:{...base.meta,title},sources:[{...base.sources[0],kind:'webpage',contentType:'news',title,url:'https://www.ithome.com/1/012/264.htm',summary:'模型防护系统降低提取量',content:'Anthropic 推出新防护措施，限制模型推理信息提取。与此前性能相比，推理词元数据量降低。'}],narration:title+'。公司称减少大规模信息提取，用户仍需核验披露指标。'});
 assert.equal((await evaluateDraft(project,60,'')).issues.some(i=>i.code==='model_access_details_missing'),false);
});

test("news pictures require actual image narration and checked descriptions", async () => {
 const base=createFixtureProject();
 const p=createFixtureProject({sources:[{...base.sources[0],kind:'webpage',contentType:'news'}],assets:[{id:'photo',kind:'image',role:'evidence',title:'任务评测表',sourceUrl:'https://example.com/photo.png',contentType:'image/png',license:'article-provided',src:'/generated/missing-fixture.png',description:'上图展示任务评测表。',screening:{status:'passed',reasons:[],detectorVersion:'test'}}],scenes:[{type:'web_screenshot_zoom',duration:15,headline:'任务评测',shots:[{id:'photo',src:'/generated/missing-fixture.png',title:'任务评测表',source:'',url:'https://example.com/photo.png',width:1200,height:900,highlight:{x:0,y:0,width:1200,height:900}}]}],narrationSegments:[{sceneIndex:0,text:'模型可以用于多个任务。'}]});
 const missing=await evaluateDraft(p,40,'');
 assert.equal(missing.issues.some(x=>x.code==='article_image_unexplained'),true);
 assert.equal(missing.issues.some(x=>x.code==='article_image_description_mismatch'),true);
 p.narrationSegments![0].text='上图展示任务评测表。不同任务的结果应分别比较。';
 const explained=await evaluateDraft(p,40,'');
 assert.equal(explained.issues.some(x=>x.code==='article_image_unexplained'||x.code==='article_image_description_mismatch'),false);
 assert.equal(explained.issues.some(x=>x.code==='visual_asset_missing'),true);
});

test("image caption with no OCR evidence cannot claim model, price or metrics", async () => {
 const base=createFixtureProject();
 const make=(ocrText:string, headline:string, shotTitle:string)=>createFixtureProject({
  sources:[{...base.sources[0],kind:'webpage',contentType:'news'}],
  assets:[{id:'photo',kind:'image',role:'evidence',title:'配图',sourceUrl:'https://example.com/photo.png',contentType:'image/png',license:'article-provided',src:'/generated/missing-fixture.png',ocrText,screening:{status:'passed',reasons:[],detectorVersion:'test'}}],
  scenes:[{type:'web_screenshot_zoom',duration:15,headline,shots:[{id:'photo',src:'/generated/missing-fixture.png',title:shotTitle,source:'',url:'https://example.com/photo.png',width:1200,height:900,highlight:{x:0,y:0,width:1200,height:900}}]}],
  narrationSegments:[{sceneIndex:0,text:'图中是某产品的模型示意与价格信息，价格降低30%。'}],
 });
 // OCR found nothing, but the caption claims a model/price: fabricating image content.
 const fabricated=await evaluateDraft(make('', '图中是 Muse Ember 1.1 的模型示意，价格降低', 'Muse Ember 1.1 模型示意与价格'),40,'');
 assert.equal(fabricated.issues.some(x=>x.code==='article_image_caption_ungrounded'),true);
 // OCR present -> the concrete caption is allowed.
 const grounded=await evaluateDraft(make('Muse Ember 1.1 price 30%', '图中是 Muse Ember 1.1 的模型示意', '模型示意与价格'),40,'');
 assert.equal(grounded.issues.some(x=>x.code==='article_image_caption_ungrounded'),false);
 // OCR empty but neutral caption (no concrete claim) -> allowed.
 const neutral=await evaluateDraft(make('', '事件趋势', '相关背景'),40,'');
 assert.equal(neutral.issues.some(x=>x.code==='article_image_caption_ungrounded'),false);
 // No ocrText field at all (not scanned) -> not this gate's concern.
 const unscanned=createFixtureProject({
  sources:[{...base.sources[0],kind:'webpage',contentType:'news'}],
  assets:[{id:'photo',kind:'image',role:'evidence',title:'配图',sourceUrl:'https://example.com/photo.png',contentType:'image/png',license:'article-provided',src:'/generated/missing-fixture.png',screening:{status:'passed',reasons:[],detectorVersion:'test'}}],
  scenes:[{type:'web_screenshot_zoom',duration:15,headline:'图中是模型示意',shots:[{id:'photo',src:'/generated/missing-fixture.png',title:'模型示意',source:'',url:'https://example.com/photo.png',width:1200,height:900,highlight:{x:0,y:0,width:1200,height:900}}]}],
  narrationSegments:[{sceneIndex:0,text:'图中是模型示意与价格信息。'}],
 });
 assert.equal((await evaluateDraft(unscanned,40,'')).issues.some(x=>x.code==='article_image_caption_ungrounded'),false);
});

