import type { VideoProject } from "./types";

export const REPOSITORY_HOMEPAGE_PREFIX = "今日开源热点趋势项目推荐";
export const REPOSITORY_TITLE_SEPARATOR = "｜";

export function normalizeRepositoryTitleSummary(value: string) {
  return value
    .replace(/^用途[：:]\s*/u, "")
    .replace(/[；;。！？!?].*$/u, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 28)
    .replace(/[，、：:]$/u, "");
}

export function repositoryHomepageTitle(name: string, summary = "") {
  const normalizedSummary = normalizeRepositoryTitleSummary(summary);
  return `${REPOSITORY_HOMEPAGE_PREFIX}：${name}${normalizedSummary ? `${REPOSITORY_TITLE_SEPARATOR}${normalizedSummary}` : ""}`;
}

export function repositoryNarrationTitle(name: string, summary = "") {
  return repositoryHomepageTitle(name, summary).replace(/[|｜]/gu, "，");
}

export function repositoryTitleIdentity(value: string) {
  return value
    .replace(/恰特\s*g[\s-]*p[\s-]*t/giu, "chatgpt")
    .replace(/c\s*h\s*a\s*t\s*g\s*p\s*t/giu, "chatgpt")
    // IndexTTS reads the digit in T3 as the Chinese numeral “三”. Keep the
    // repository identity stable for title repetition and name checks.
    .replace(/t三\s*code/giu, "t3code")
    .replace(/apollo\s*(?:十一|11)/giu, "apollo11")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();
}

function isRepositoryOpeningSentence(value: string, name: string) {
  const identity = repositoryTitleIdentity(value);
  const nameIdentity = repositoryTitleIdentity(name);
  const recommendationIdentity = repositoryTitleIdentity(REPOSITORY_HOMEPAGE_PREFIX);
  const shortRecommendationIdentity = repositoryTitleIdentity("开源项目推荐");
  return Boolean(
    nameIdentity
    && identity.includes(nameIdentity)
    && (identity.includes(recommendationIdentity) || identity.includes(shortRecommendationIdentity)),
  );
}

export function repositoryOpeningTitleCount(value: string, name: string) {
  return value
    .split(/[。！？!?\n]+/u)
    .filter((sentence) => isRepositoryOpeningSentence(sentence, name))
    .length;
}

export function repositoryOpeningSummaryRepeated(value: string, name: string, summary: string) {
  const summaryIdentity = repositoryTitleIdentity(normalizeRepositoryTitleSummary(summary));
  if (!name || summaryIdentity.length < 8) return false;
  const body = repositoryNarrationBody(value, name);
  const firstSentence = body.match(/^(.+?)[。！？!?](?:\s*)/u)?.[1] ?? body;
  const firstIdentity = repositoryTitleIdentity(firstSentence);
  if (firstIdentity.length < 8) return false;
  return firstIdentity.includes(summaryIdentity)
    || (summaryIdentity.includes(firstIdentity) && firstIdentity.length >= Math.floor(summaryIdentity.length * 0.75));
}

export function repositorySummaryRepeatedAnywhere(value: string, summary: string) {
  const summaryIdentity = repositoryTitleIdentity(normalizeRepositoryTitleSummary(summary));
  if (summaryIdentity.length < 8) return false;
  return repositoryTitleIdentity(value).split(summaryIdentity).length - 1 > 1;
}

export function repositoryNarrationBodyWithoutRepeatedSummary(value: string, name: string, summary: string) {
  const body = repositoryNarrationBody(value, name);
  if (!repositoryOpeningSummaryRepeated(value, name, summary)) return body;
  const firstSentence = body.match(/^.+?[。！？!?](?:\s*)/u)?.[0];
  return firstSentence ? body.slice(firstSentence.length).trim() : "";
}

function repositoryName(project: VideoProject) {
  const source = project.sources[0];
  if (!source || source.kind !== "github") return "";
  if (source.repo) {
    const repository = source.repo.split("/").filter(Boolean);
    if (source.repo.toLowerCase() === "pbakaus/impeccable") return "Impeccable";
    return repository.at(-1) ?? "";
  }
  try {
    const pathname = new URL(source.url).pathname.split("/").filter(Boolean);
    if (source.url.toLowerCase().includes("github.com/pbakaus/impeccable")) return "Impeccable";
    return pathname.at(-1) ?? "";
  } catch {
    return "";
  }
}

export function repositoryProjectUrl(project: VideoProject) {
  const source = project.sources.find((item) => item.kind === "github" || Boolean(item.repo));
  if (!source) return "";
  try {
    const parsed = new URL(source.url);
    if (parsed.hostname.toLowerCase() !== "github.com") return "";
    const parts = parsed.pathname.split("/").filter(Boolean).slice(0, 2);
    return parts.length === 2 ? `github.com/${parts.join("/")}` : "";
  } catch {
    return source.repo ? `github.com/${source.repo.replace(/^\/+|\/+$/g, "")}` : "";
  }
}

export function repositoryNarrationBody(value: string, name?: string) {
  let body = value.trim();
  if (!name) {
    const match = body.match(/^.*?[。！？!?](?:\s*)/u);
    return match ? body.slice(match[0].length).trim() : body;
  }
  for (let index = 0; index < 4; index += 1) {
    const match = body.match(/^(.*?)[。！？!?](?:\s*)/u);
    if (!match || !isRepositoryOpeningSentence(match[1], name)) break;
    body = body.slice(match[0].length).trim();
  }
  return body;
}

export function repositoryProjectTitleSummary(project: VideoProject) {
  const firstScene = project.scenes[0];
  if (firstScene?.type === "title") {
    const fromHeadline = firstScene.headline.split(REPOSITORY_TITLE_SEPARATOR).slice(1).join(REPOSITORY_TITLE_SEPARATOR);
    if (fromHeadline) return normalizeRepositoryTitleSummary(fromHeadline);
    const fromSubhead = firstScene.subhead.startsWith("用途：")
      ? normalizeRepositoryTitleSummary(firstScene.subhead)
      : "";
    if (fromSubhead) return fromSubhead;
  }
  return normalizeRepositoryTitleSummary(project.sources[0]?.summary ?? "");
}

export function repositorySynthesisName(name: string) {
  if (name.toLowerCase() === "open-webui") return "Open Web U-I";
  if (name.toLowerCase() === "rea") return "R E A";
  if (name.toLowerCase() === "ai-job-search") return "AI Job Search";
  if (name.toLowerCase() === "llm_wiki") return "LLM Wiki";
  if (name.toLowerCase() === "teamai-cli") return "TeamAI CLI";
  if (name.toLowerCase() === "ai-memory") return "AI Memory";
  if (name.toLowerCase() === "awesome-llm-apps") return "Awesome LLM Apps";
  if (name.toLowerCase() === "scientific-agent-skills") return "Scientific Agent Skills";
  if (name.toLowerCase() === "openhuman") return "Open Human";
  if (name.toLowerCase() === "t3code") return "T3 Code";
  if (name.toLowerCase() === "openmaic") return "Open M A I C";
  if (name.toLowerCase() === "openshell") return "Open Shell";
  if (name.toLowerCase() === "open-seo") return "Open S E O";
  if (name.toLowerCase() === "ods") return "O D S";
  if (name.toLowerCase() === "mirofish") return "米若菲什";
  if (name.toLowerCase() === "tooljet") return "图杰特";
  if (name.toLowerCase() === "free-for-dev") return "Free for developers";
  return name
    .split(/([-_.]+)/)
    .map((part) => /^[A-Za-z0-9]+$/.test(part) ? part.charAt(0).toUpperCase() + part.slice(1) : part)
    .join("")
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function repositorySynthesisText(text: string, name: string) {
  const spoken = repositorySynthesisName(name);
  return text.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), spoken);
}

export function ensureRepositoryProjectIdentity(project: VideoProject): VideoProject {
  const name = repositoryName(project);
  if (!name || !project.narrationSegments?.[0]) return project;

  const first = project.narrationSegments[0];
  const summary = repositoryProjectTitleSummary(project);
  const openingTitle = repositoryNarrationTitle(name, summary);
  const openingBody = repositoryNarrationBodyWithoutRepeatedSummary(first.text, name, summary);
  const opening = openingBody ? `${openingTitle}。${openingBody}` : `${openingTitle}。`;
  const scenes = project.scenes.map((scene, index) => index === 0 && scene.type === "title"
    ? { ...scene, kicker: REPOSITORY_HOMEPAGE_PREFIX, headline: repositoryHomepageTitle(name, summary) }
    : scene);
  const narrationSegments = project.narrationSegments.map((segment, index) => {
    const text = index === 0 ? opening : segment.text;
    // Rebuild synthesis text from display text on every run. Persisted ttsText may
    // contain an obsolete pronunciation alias from a previous synthesis attempt.
    return {
      ...segment,
      text,
      ttsText: repositorySynthesisText(text, name),
      providerSynthesisText: undefined,
      pronunciationPlan: undefined,
      audioStartSeconds: undefined,
      durationSeconds: undefined,
      speechAlignment: undefined,
    };
  });

  return {
    ...project,
    meta: { ...project.meta, title: name },
    narration: narrationSegments.map((segment) => segment.text).join("\n"),
    narrationSegments,
    scenes,
  };
}

export function repositoryProjectName(project: VideoProject) {
  return repositoryName(project);
}








