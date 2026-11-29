import type { Diagnostic } from "./types.ts";

// TypeScript's public diagnostic codes for an option, project argument, or
// option combination it rejects. A config file path alone is not evidence.
const configurationRejections = new Set([5023, 5042, 5052, 5064, 5069, 5070, 5071, 5083, 5095, 5102, 5107, 5108, 5110, 6046]);
export const isConfigurationRejection = (d: Diagnostic): boolean => configurationRejections.has(d.code);
