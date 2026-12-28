import { describe, expect, it } from "vitest";
import { distillLocally, formatMarkdownNote } from "../src/localDistiller.js";

describe("localDistiller", () => {
  it("extracts key takeaways, tech tags, action items, and formatted markdown", () => {
    const result = distillLocally({
      url: "https://example.com/rag",
      title: "Building Reliable RAG Pipelines",
      wordCount: 440,
      headings: ["Hybrid Retrieval", "Evaluation"],
      markdown: [
        "Hybrid retrieval combines BM25 lexical matching with dense embeddings using RRF.",
        "Always guard SQLite vector indexes against mixed embedding dimensions.",
        "Action: add a golden QA evaluation dataset with unanswerable questions.",
        "Python and Docker make local evaluation fast and reproducible."
      ].join("\n\n")
    });

    expect(result.provider).toBe("local-offline");
    expect(result.readingTimeMin).toBe(2);
    expect(result.keyPoints.length).toBeGreaterThanOrEqual(2);
    expect(result.tags).toContain("rag");
    expect(result.tags).toContain("python");
    expect(result.tags).toContain("docker");
    expect(result.actionItems).toHaveLength(1);
    expect(result.formattedMarkdown).toContain("# Building Reliable RAG Pipelines");
    expect(result.formattedMarkdown).toContain("## Action Items");
  });

  it("handles sparse/empty pages safely", () => {
    const result = distillLocally({
      url: "https://example.com/blank",
      title: "Blank Page",
      wordCount: 0,
      headings: [],
      markdown: ""
    });

    expect(result.readingTimeMin).toBe(1);
    expect(result.summary).toBe("Blank Page");
    expect(result.keyPoints).toEqual(["Blank Page"]);
  });

  it("falls back to frequent content words when no known tech tag matches", () => {
    const result = distillLocally({
      url: "https://example.com/cooking",
      title: "Sourdough Fermentation Guide",
      wordCount: 80,
      headings: ["Starter"],
      markdown:
        "Sourdough starter thrives during warm fermentation. Feed your sourdough starter evenly before baking sourdough loaves."
    });

    expect(result.tags).toContain("sourdough");
  });

  it("formats markdown without action items section when empty", () => {
    const md = formatMarkdownNote({
      url: "https://example.com/a",
      title: "Title",
      summary: "Summary text.",
      keyPoints: ["Point one."],
      tags: ["lua"],
      actionItems: [],
      readingTimeMin: 1,
      provider: "local-offline"
    });
    expect(md).not.toContain("## Action Items");
    expect(md).toContain("#lua");
  });
});
