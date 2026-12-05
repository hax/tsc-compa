export interface FullCoverageSummary {
  records: number;
  ran: number;
  skipped: number;
  executionFailures?: { crash: number; timeout: number };
}

export function formatFullCoverageNotice(summary: FullCoverageSummary | null | undefined): string;
