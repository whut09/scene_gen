import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import path from "node:path";
import type { ProjectAsset } from "./types";
import { ensureDir, fromRoot } from "./utils";
import { screenAssetFile, screenAssetMetadata, visibleWatermarkPattern } from "./asset-screening";

const execFileAsync = promisify(execFile);
const watermarkPattern = /水印|版权|版权所有|来源|copyright|watermark|logo|二维码|qr.?code/i;
const ignoredImagePattern = /avatar|author|favicon|emoji|badge|shield|icon|logo|qr.?code|二维码|share|赞|评论|收藏/i;

export interface ArticleImageCandidate {
  alt: string;
  url: string;
  watermarkHint?: string;
}

export interface ArticleImageCollectionAudit {
  candidateCount: number;
  acceptedCount: number;
  watermarkRejectedCount: number;
  unsafeRejectedCount: number;
  /** Positive rejections that came from an unavailable scanner, not from image evidence. */
  degradedScreenCount: number;
  downloadErrorCount?: number;
  errors?: Array<{ url: string; message: string }>;
}

function imageUrlFromElement(element: Element) {
  const values = [
    element.getAttribute("data-src"),
    element.getAttribute("data-original-src"),
    element.getAttribute("data-actualsrc"),
    element.getAttribute("data-original"),
    element.getAttribute("data-lazy-src"),
    element.getAttribute("data-url"),
    element.getAttribute("src"),
  ].filter((value): value is string => Boolean(value?.trim()));
  const srcset = element.getAttribute("srcset") ?? element.getAttribute("data-srcset");
  if (srcset) {
    const last = srcset.split(",").map((value) => value.trim().split(/\s+/u)[0]).filter(Boolean).at(-1);
    if (last) values.unshift(last);
  }
  return values[0] ?? "";
}

export function extractArticleImageCandidates(document: Document, pageUrl: string): ArticleImageCandidate[] {
  const roots = [
    ...document.querySelectorAll(
      "article img, main img, [role='main'] img, .article-content img, .articleDetailContent img, .article-detail-content img, .post_content img, .post-content img, .content img, picture source",
    ),
  ];
  const candidates = roots.map((element): ArticleImageCandidate | null => {
    const rawUrl = imageUrlFromElement(element);
    if (!rawUrl || element.closest("header, nav, footer")) return null;
    if (rawUrl.startsWith("data:image/svg+xml,")) {
      try {
        const Parser = document.defaultView?.DOMParser;
        if (Parser) {
          const svg = new Parser().parseFromString(decodeURIComponent(rawUrl.slice(rawUrl.indexOf(",") + 1)), "image/svg+xml").documentElement;
          const viewBox = svg.getAttribute("viewBox")?.trim().split(/\s+/u).map(Number);
          const width = Number.parseFloat(svg.getAttribute("width") ?? "") || viewBox?.[2] || 0;
          const height = Number.parseFloat(svg.getAttribute("height") ?? "") || viewBox?.[3] || 0;
          if (width > 0 && height > 0 && (width < 180 || height < 100)) return null;
        }
      } catch {
        return null;
      }
    }
    const alt = [element.getAttribute("alt"), element.getAttribute("title"), element.getAttribute("class")]
      .filter(Boolean).join(" ").trim();
    try {
      return {
        alt,
        url: new URL(rawUrl, pageUrl).toString(),
        watermarkHint: [
          element.hasAttribute("data-watermark") ? `data-watermark=${element.getAttribute("data-watermark") ?? ""}` : "",
          element.hasAttribute("data-vmark") ? `data-vmark=${element.getAttribute("data-vmark") ?? ""}` : "",
          element.parentElement?.hasAttribute("data-watermark") ? `parent-data-watermark=${element.parentElement.getAttribute("data-watermark") ?? ""}` : "",
          element.parentElement?.hasAttribute("data-vmark") ? `parent-data-vmark=${element.parentElement.getAttribute("data-vmark") ?? ""}` : "",
        ]
          .filter(Boolean).join(" "),
      };
    } catch {
      return null;
    }
  }).filter((candidate): candidate is ArticleImageCandidate => candidate !== null && Boolean(candidate.url));
  const metaCandidates = [...document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"], meta[itemprop="image"]')]
    .map((element): ArticleImageCandidate | null => {
      const rawUrl = element.getAttribute("content")?.trim() ?? "";
      if (!rawUrl) return null;
      try {
        return { alt: "报道主图", url: new URL(rawUrl, pageUrl).toString() };
      } catch {
        return null;
      }
    })
    .filter((candidate): candidate is ArticleImageCandidate => candidate !== null);
  candidates.push(...metaCandidates);
  // Baijiahao keeps article sections in JSON even when the server DOM has no images.
  // Restrict extraction to article sections; author and recommendation images are UI.
  for (const script of document.querySelectorAll("script")) {
    const state = script.textContent?.match(/window\.jsonData\s*=\s*([\s\S]*?);\s*window\.firstScreenTime/);
    if (!state) continue;
    try {
      const entries = JSON.parse(state[1])?.bsData?.superlanding;
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (entry.itemType !== "article" || !Array.isArray(entry.itemData?.sections)) continue;
        for (const section of entry.itemData.sections) {
          if (typeof section.data_html === "string") {
            const root = document.createElement("article");
            root.innerHTML = section.data_html;
            const isolated = document.implementation.createHTMLDocument();
            isolated.body.append(root);
            candidates.push(...extractArticleImageCandidates(isolated, pageUrl));
          }
          if (section.type === "image") {
            const raw = section.url ?? section.src ?? section.image?.url;
            if (typeof raw === "string") candidates.push({ alt: section.caption ?? "报道配图", url: new URL(raw, pageUrl).href });
          }
        }
      }
    } catch {
      // Malformed state is ignored; DOM and metadata candidates remain available.
    }
  }
  const unique = new Map<string, ArticleImageCandidate>();
  for (const candidate of candidates) {
    if (ignoredImagePattern.test(candidate.alt) || /(?:^|[\/_.-])(?:userlogo|avatar|favicon)(?:[\/_.-]|$)/i.test(new URL(candidate.url).pathname) || unique.has(candidate.url)) continue;
    unique.set(candidate.url, candidate);
  }
  return [...unique.values()];
}

function imageContentType(bytes: Buffer, fallback: string, url: string) {
  if (fallback.startsWith("image/")) return fallback.split(";")[0];
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return "image/jpeg";
  if (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (bytes.subarray(0, 6).toString().startsWith("GIF")) return "image/gif";
  return /\.svg(?:$|[?#])/i.test(url) ? "image/svg+xml" : fallback;
}

function extension(contentType: string, url: string) {
  if (/png/i.test(contentType)) return ".png";
  if (/webp/i.test(contentType)) return ".webp";
  if (/gif/i.test(contentType)) return ".gif";
  if (/svg/i.test(contentType)) return ".svg";
  if (/jpe?g/i.test(contentType)) return ".jpg";
  return path.extname(new URL(url).pathname).slice(0, 6) || ".img";
}

function parseDimensions(bytes: Buffer, contentType: string) {
  if (contentType === "image/png" && bytes.length >= 24) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (contentType === "image/gif" && bytes.length >= 10) return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  if (contentType === "image/webp" && bytes.length >= 30 && bytes.subarray(12, 16).toString() === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (contentType === "image/jpeg") {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1];
      const length = bytes.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xc3 && offset + 8 < bytes.length) return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) };
      offset += Math.max(2, length + 2);
    }
  }
  return { width: 0, height: 0 };
}

async function fetchImageBytes(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "scene-gen/0.1 article asset collector" } });
    if (response.ok) return { bytes: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "" };
  } catch {
    // Some Windows environments reject CDN certificates in Node; curl may still work.
  }
  const curl = process.platform === "win32" ? "curl.exe" : "curl";
  const args = ["--location", "--fail", "--silent", "--show-error", "--max-time", "45", "--user-agent", "Mozilla/5.0"];
  if (process.platform === "win32") args.push("--ssl-no-revoke");
  args.push(url);
  const result = await execFileAsync(curl, args, { timeout: 50_000, windowsHide: true, maxBuffer: 14_000_000, encoding: "buffer" }) as { stdout: Buffer | string };
  return { bytes: Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout), contentType: "" };
}

export function hasWatermarkSignal(value: string) {
  // Publisher names in alt text or URL paths are context; inspect image pixels for visible marks.
  return watermarkPattern.test(value);
}

export function candidateSignals(candidate: ArticleImageCandidate) {
  const url = new URL(candidate.url);
  // data-vmark is an opaque DOM marker, not evidence of visible pixels.
  const hint = (candidate.watermarkHint ?? "").replace(/(?:parent-)?data-vmark=\S*/gi, "");
  return `${candidate.alt} ${hint} ${url.pathname} ${url.search}`;
}

export async function collectArticleImages(input: {
  document: Document;
  pageUrl: string;
  articleId: string;
  limit?: number;
  audit?: ArticleImageCollectionAudit;
  candidates?: ArticleImageCandidate[];
}): Promise<ProjectAsset[]> {
  const candidates = input.candidates ?? extractArticleImageCandidates(input.document, input.pageUrl);
  if (input.audit) input.audit.candidateCount = candidates.length;
  const limit = Math.max(0, input.limit ?? 3);
  if (limit === 0 || candidates.length === 0) return [];
  const assetDir = fromRoot("public", "generated", "article-assets", input.articleId);
  await ensureDir(assetDir);
  const assets: ProjectAsset[] = [];
  for (const candidate of candidates) {
    if (assets.length >= limit) break;
    if (hasWatermarkSignal(candidateSignals(candidate))) {
      if (input.audit) input.audit.watermarkRejectedCount += 1;
      continue;
    }
    const metadataScreening = screenAssetMetadata({ alt: candidate.alt, url: candidate.url, watermarkHint: candidate.watermarkHint });
    if (metadataScreening.status === "rejected") {
      if (input.audit) input.audit.unsafeRejectedCount += 1;
      continue;
    }
    try {
      const { bytes, contentType: responseContentType } = await fetchImageBytes(candidate.url);
      if (bytes.length < 8 || bytes.length > 12_000_000) {
        if (input.audit) input.audit.unsafeRejectedCount += 1;
        continue;
      }
      const contentType = imageContentType(bytes, responseContentType, candidate.url);
      if (!contentType.startsWith("image/")) {
        if (input.audit) input.audit.unsafeRejectedCount += 1;
        continue;
      }
      const dimensions = parseDimensions(bytes, contentType);
      if ((dimensions.width && dimensions.width < 320) || (dimensions.height && dimensions.height < 180)) {
        if (input.audit) input.audit.unsafeRejectedCount += 1;
        continue;
      }
      const id = createHash("sha1").update(candidate.url).digest("hex").slice(0, 12);
      const fileName = id + extension(contentType, candidate.url);
      const filePath = path.join(assetDir, fileName);
      await writeFile(filePath, bytes);
      const screening = await screenAssetFile({ filePath, contentType, alt: candidate.alt, url: candidate.url, watermarkHint: candidate.watermarkHint, strictWatermark: true });
      if (screening.status === "rejected") {
        await unlink(filePath).catch(() => undefined);
        if (input.audit) {
          if (screening.reasons.includes("watermark_text_detected")) input.audit.watermarkRejectedCount += 1;
          else input.audit.unsafeRejectedCount += 1;
        }
        continue;
      }
      if (screening.reasons.includes("visual_screen_degraded")) {
        if (input.audit) input.audit.degradedScreenCount += 1;
      }
      const { ocrText, ...screeningRecord } = screening;
      assets.push({
        id,
        kind: "image",
        role: assets.length === 0 ? "hero" : "evidence",
        title: candidate.alt || "报道配图",
        sourceUrl: candidate.url,
        src: `/generated/article-assets/${input.articleId}/${fileName}`,
        contentType,
        ...dimensions,
        license: "article-provided; watermark screen passed",
        ocrText,
        screening: screeningRecord,
      });
      if (input.audit) input.audit.acceptedCount += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (input.audit) {
        input.audit.downloadErrorCount = (input.audit.downloadErrorCount ?? 0) + 1;
        (input.audit.errors ??= []).push({ url: candidate.url, message });
      }
      console.warn(`[article-images] ${candidate.url} failed: ${message}`);
      continue;
    }
  }
  return assets;
}
