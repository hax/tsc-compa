export interface FullCoverageSummary {
  records: number;
  ran: number;
  skipped: number;
  executionFailures?: { crash: number; timeout: number };
}

export interface PublicReferenceScope {
  id: string;
  label?: string;
  officialProgram?: { executableInstances: number; inventorySha256: string };
}

export function formatFullCoverageNotice(summary: FullCoverageSummary | null | undefined,
  reference?: PublicReferenceScope | string): string;
