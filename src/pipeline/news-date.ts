import type { VideoProject } from "./types";
import { contentTypeForItem } from "./content-type";
import { repositoryNarrationTitle, repositoryProjectTitleSummary } from "./repository-project";

export function isNewsProject(project: VideoProject) {
  const source = project.sources[0];
  return source ? contentTypeForItem(source) === "news" : false;
}

export function isTechnicalArticleProject(project: VideoProject) {
  const source = project.sources[0];
  return source ? contentTypeForItem(source) === "technical-article" : false;
}

export function projectNewsDate(project: VideoProject) {
  if (!isNewsProject(project)) return "";
  const publishedAt = project.sources[0]?.publishedAt;
  if (!publishedAt) return "";
  const chineseDate = publishedAt.match(/^(20\d{2})年(\d{1,2})月(\d{1,2})日$/);
  const date = chineseDate ? new Date(Date.UTC(Number(chineseDate[1]), Number(chineseDate[2]) - 1, Number(chineseDate[3]))) : new Date(publishedAt);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function compact(value: string) {
  return value.replace(/\s+/g, "").replace(/[：:，,。.!！?？_\-]/g, "");
}

export function projectRepositoryDate(project: VideoProject) {
  const source = project.sources[0];
  if (!source || contentTypeForItem(source) !== "repository") return "";
  const chineseDate = project.meta.createdAt.match(/^(20\d{2})年(\d{1,2})月(\d{1,2})日$/);
  const date = chineseDate
    ? new Date(Date.UTC(Number(chineseDate[1]), Number(chineseDate[2]) - 1, Number(chineseDate[3])))
    : new Date(project.meta.createdAt);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}


function removeRepeatedOpeningTitle(value: string, title: string) {
  const firstIndex = value.indexOf(title);
  if (firstIndex < 0) return value.trim();
  const prefix = value.slice(0, firstIndex + title.length);
  let suffix = value.slice(firstIndex + title.length);
  let repeatedIndex = suffix.indexOf(title);
  while (repeatedIndex >= 0) {
    suffix = suffix.slice(0, repeatedIndex) + suffix.slice(repeatedIndex + title.length);
    repeatedIndex = suffix.indexOf(title);
  }
  return `${prefix}${suffix}`
    .replace(/(?:这(?:条|则)?新闻|新闻)?(?:讲|说)的是\s*[：:]?\s*[。！？!?]?/gu, "")
    .replace(/([。！？!?])\s*([。！？!?])/g, "$1")
    .trim();
}

function normalizeDateString(value: string, technical: boolean) {
  let normalized = value
    .replace(/(20\d{2})-(\d{2})-(\d{2})[T\s]\d{2}:\d{2}:\d{2}(?:[.]\d+)?(?:Z|[+-]\d{2}:\d{2})?/g, (_, year, month, day) => `${year}年${Number(month)}月${Number(day)}日`)
    .replace(/(20\d{2})年(\d{1,2})月(\d{1,2})日\s*\d{1,2}[:：]\d{2}(?::\d{2})?/g, '$1年$2月$3日')
    .replace(/(发布于\s*20\d{2}年\d{1,2}月\d{1,2}日)(?:\s*发布于\s*20\d{2}年\d{1,2}月\d{1,2}日)+/g, '$1');
  if (technical) normalized = normalized
    .replace(/新闻日期[:：]\s*20\d{2}年\d{1,2}月\d{1,2}日[。；;，,]?/g, '')
    .replace(/(?:发布于|发表于|发布时间|更新时间)[:：]?\s*20\d{2}年\d{1,2}月\d{1,2}日[。；;，,]?/g, '')
    .replace(/于\s*20\d{2}年\d{1,2}月\d{1,2}日\s*发布/g, '');
  return normalized.replace(/\s{2,}/g, ' ').trim();
}

export function normalizeProjectDatePrecision(project: VideoProject): VideoProject {
  const technical = isTechnicalArticleProject(project);
  const visit = (value: unknown): unknown => {
    if (typeof value === 'string') return normalizeDateString(value, technical);
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(item)]));
    return value;
  };
  return visit(project) as VideoProject;
}

export function ensureTitleSpokenFirst(project: VideoProject): VideoProject {
  const segments = project.narrationSegments;
  const repository = project.sources.find((source) => source.kind === "github");
  const repositoryName = repository?.repo?.split("/").filter(Boolean).at(-1) ?? "";
  const isRepositoryOpening = Boolean(repositoryName);
  const title = (repositoryName ? repositoryNarrationTitle(repositoryName, repositoryProjectTitleSummary(project)) : project.meta.title.trim()).replace(/[\u3002\uff01\uff1f?]+$/u, "");
  if (!title || !segments?.[0]) return project;
  const first = segments[0];
  const spoken = first.ttsText ?? first.text;
  if (compact(first.text).startsWith(compact(title))) {
    const nextSegments = segments.map((segment, index) => index === 0 ? {
      ...segment,
      text: isRepositoryOpening ? segment.text : removeRepeatedOpeningTitle(segment.text, title),
      ttsText: isRepositoryOpening ? (segment.ttsText ?? segment.text) : removeRepeatedOpeningTitle(segment.ttsText ?? segment.text, title),
    } : segment);
    return { ...project, narrationSegments: nextSegments, narration: nextSegments.map((segment) => segment.text).join("\n") };
  }
  const stripRepeatedTitle = (value: string) => {
    const titleIndex = value.indexOf(title);
    if (titleIndex < 0 || titleIndex > 36) return value.trim();
    return value.slice(titleIndex + title.length).replace(/^[\u3002\uff01\uff1f?\uff1a:\uff0c,\s]+/u, "").trim();
  };
  const textBody = stripRepeatedTitle(first.text);
  const spokenBody = stripRepeatedTitle(spoken) || textBody;
  const nextSegments = segments.map((segment, index) => index === 0 ? {
    ...segment,
    text: `${title}\u3002${textBody}`,
    ttsText: segment.ttsText ?? `${title}\u3002${spokenBody}`,
  } : segment);
  return { ...project, narrationSegments: nextSegments, narration: nextSegments.map((segment) => segment.text).join("\n") };
}

const metadataDatePattern = /(?:新闻日期|推荐日期|发布日期|发布时间)\s*[:：]?\s*(?:20\d{2}|[二两零〇一三四五六七八九]{4})年[\d一二两三四五六七八九十]+月[\d一二两三四五六七八九十]+日[。；;，,]?\s*/gu;

export function hasSpokenMetadataDate(value: string) {
  return /(?:新闻日期|推荐日期|发布日期|发布时间)\s*[:：]/u.test(value) || value.replace(metadataDatePattern, "") !== value;
}

export function visualMetadataDateIssues(sceneHtml: string[]) {
  return sceneHtml.flatMap((html, sceneIndex) => {
    const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/iu)?.[1] ?? html;
    const visible = body.replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, "").replace(/<[^>]+>/gu, " ");
    return sceneIndex > 0 && /(?:新闻日期|推荐日期|发布日期|发布时间)/u.test(visible)
      ? [{ code: "metadata_date_outside_cover", sceneIndex, message: "新闻日期和项目推荐日期只允许在第 1 屏显示。" }]
      : [];
  });
}

export function narrationPresentationIssues(project: VideoProject) {
  const repository = project.sources.some((source) => source.kind === "github");
  const fields = [
    { sceneIndex: 0, values: [project.narration] },
    ...(project.narrationSegments ?? []).map((segment) => ({
      sceneIndex: segment.sceneIndex,
      values: [segment.text, segment.ttsText ?? "", segment.providerSynthesisText ?? "", ...(segment.providerSynthesisChunks ?? [])],
    })),
  ];
  const issues: { code: string; sceneIndex: number; message: string }[] = [];
  for (const field of fields) {
    if (field.values.some(hasSpokenMetadataDate)) issues.push({ code: "metadata_date_spoken", sceneIndex: field.sceneIndex, message: "新闻日期和项目推荐日期只允许显示在首屏，不得进入旁白或 TTS。" });
    if (repository && field.values.some((value) => /[|｜]/u.test(value))) issues.push({ code: "repository_separator_spoken", sceneIndex: field.sceneIndex, message: "项目标题与简介之间的竖线不得进入旁白或 TTS，使用停顿连接。" });
  }
  return issues.filter((issue, index) => issues.findIndex((other) => other.code === issue.code && other.sceneIndex === issue.sceneIndex) === index);
}

export function ensureNewsDateNarration(project: VideoProject): VideoProject {
  const clean = (value: string) => value.replace(metadataDatePattern, "").trim();
  const segments = project.narrationSegments?.map((segment) => ({
    ...segment,
    text: clean(segment.text),
    ...(segment.ttsText !== undefined ? { ttsText: clean(segment.ttsText) } : {}),
    ...(segment.providerSynthesisText !== undefined ? { providerSynthesisText: clean(segment.providerSynthesisText) } : {}),
    ...(segment.providerSynthesisChunks ? { providerSynthesisChunks: segment.providerSynthesisChunks.map(clean).filter(Boolean) } : {}),
  }));
  return { ...project, narrationSegments: segments, narration: segments ? segments.map((segment) => segment.text).join("\n") : clean(project.narration) };
}
