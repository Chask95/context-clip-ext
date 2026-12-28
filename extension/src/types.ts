export interface ExtractedPage {
  url: string;
  title: string;
  author?: string;
  wordCount: number;
  headings: string[];
  markdown: string;
}

export type DistillMode = "offline" | "backend";

export interface DistillResult {
  url: string;
  title: string;
  summary: string;
  keyPoints: string[];
  tags: string[];
  actionItems: string[];
  readingTimeMin: number;
  formattedMarkdown: string;
  provider: string;
  fallbackReason?: string;
}

export interface SavedClip extends DistillResult {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface BackendHealth {
  ok: boolean;
  provider?: string;
  error?: string;
}
