import type { DistillResult, ExtractedPage } from "./types.js";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "for", "from", "has",
  "have", "in", "into", "is", "it", "its", "of", "on", "or", "that", "the", "their",
  "this", "to", "use", "using", "was", "we", "will", "with", "you", "your"
]);

const TECH_TAGS: Array<[string, RegExp]> = [
  ["python", /\bpython\b/i],
  ["typescript", /\btypescript\b/i],
  ["javascript", /\bjavascript\b/i],
  ["docker", /\bdocker|container/i],
  ["fastapi", /\bfastapi\b/i],
  ["rag", /\brag\b|retrieval/i],
  ["llm", /\bllm\b|language model|gemini|prompt/i],
  ["queues", /\bqueue|backoff|dlq|retry|retries\b/i],
  ["security", /\bsecurity|auth|oauth|jwt|sandbox|secret/i],
  ["database", /\bpostgres|sqlite|sql|database|index/i],
  ["testing", /\bpytest|vitest|unit test|eval/i],
  ["lua", /\blua\b|kahlua|zomboid/i]
];

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,}/g) ?? []).filter(
    (tok) => !STOPWORDS.has(tok)
  );
}

function splitSentences(markdown: string): string[] {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, " ");
  return withoutCode
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^#+\s+/, "").replace(/^[-*+]\s+/, "").replace(/^\d+\.\s+/, "").trim())
    .filter((s) => s.length >= 25);
}

function extractActionItems(markdown: string): string[] {
  const candidates = splitSentences(markdown);
  const actions: string[] = [];
  for (const line of candidates) {
    if (/^(?:action|todo|next step|must|should|remember):/i.test(line) || /\b(?:TODO|FIXME)\b/.test(line)) {
      const clipped = line.slice(0, 180);
      if (!actions.includes(clipped)) actions.push(clipped);
    }
    if (actions.length >= 5) break;
  }
  return actions;
}

function inferTags(title: string, markdown: string): string[] {
  const haystack = `${title}\n${markdown}`;
  const matched: string[] = [];
  for (const [tag, re] of TECH_TAGS) {
    if (re.test(haystack)) matched.push(tag);
    if (matched.length >= 5) break;
  }
  if (matched.length === 0) {
    const freqs = new Map<string, number>();
    for (const tok of tokenize(haystack)) {
      if (tok.length >= 4) freqs.set(tok, (freqs.get(tok) ?? 0) + 1);
    }
    const top = Array.from(freqs.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([w]) => w);
    matched.push(...top);
  }
  return matched;
}

export function formatMarkdownNote(result: Omit<DistillResult, "formattedMarkdown">): string {
  const lines: string[] = [
    `# ${result.title}`,
    "",
    `- **Source**: ${result.url}`,
    `- **Tags**: ${result.tags.map((t) => `#${t}`).join(" ") || "(none)"}`,
    `- **Reading time**: ~${result.readingTimeMin} min`,
    `- **Provider**: \`${result.provider}\``,
    "",
    "## Summary",
    result.summary,
    "",
    "## Key Takeaways"
  ];
  for (const point of result.keyPoints) {
    lines.push(`- ${point}`);
  }
  if (result.actionItems.length > 0) {
    lines.push("", "## Action Items");
    for (const item of result.actionItems) {
      lines.push(`- [ ] ${item}`);
    }
  }
  return lines.join("\n");
}

export function distillLocally(page: ExtractedPage, maxKeyPoints = 4): DistillResult {
  const sentences = splitSentences(page.markdown);
  const titleTerms = new Set(tokenize(`${page.title} ${page.headings.join(" ")}`));
  const freq = new Map<string, number>();
  for (const s of sentences) {
    for (const tok of tokenize(s)) {
      freq.set(tok, (freq.get(tok) ?? 0) + 1);
    }
  }

  const scored = sentences.map((sentence, idx) => {
    const terms = tokenize(sentence);
    const tfScore = terms.reduce((sum, tok) => sum + (freq.get(tok) ?? 0), 0) / Math.max(1, terms.length);
    const headingBonus = terms.some((t) => titleTerms.has(t)) ? 1.5 : 0;
    const positionBonus = idx < 3 ? 0.6 : 0;
    return { sentence, idx, score: tfScore + headingBonus + positionBonus };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const keyPoints: string[] = [];
  const seen = new Set<string>();
  for (const item of scored) {
    const norm = item.sentence.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    keyPoints.push(item.sentence.slice(0, 220));
    if (keyPoints.length >= maxKeyPoints) break;
  }

  const summary =
    keyPoints.slice(0, 2).join(" ") ||
    page.title ||
    "No extractable text found on this page.";
  const tags = inferTags(page.title, page.markdown);
  const actionItems = extractActionItems(page.markdown);
  const readingTimeMin = Math.max(1, Math.ceil(page.wordCount / 220));

  const base = {
    url: page.url,
    title: page.title,
    summary,
    keyPoints: keyPoints.length > 0 ? keyPoints : [summary],
    tags,
    actionItems,
    readingTimeMin,
    provider: "local-offline"
  };

  return {
    ...base,
    formattedMarkdown: formatMarkdownNote(base)
  };
}
