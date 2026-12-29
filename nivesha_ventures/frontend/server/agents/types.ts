import type { ValidationResult } from '../contracts/agentContracts.ts';
import type { ValidatedFounderIntelligence } from '../contracts/founderIntelligence.ts';
import type { TemplateStatus } from '../contracts/templateRegistry.ts';

export type AgentRunResult =
  | {
      ok: true;
      mode: 'production' | 'pilot';
      templateKey: string | null;
      templateStatus: TemplateStatus | null;
      fi: ValidatedFounderIntelligence;
      /** Field-level claim validation (null when no template was selected). */
      claims: ValidationResult | null;
      provider: string;
      model: string;
      latencyMs: number;
    }
  | { ok: false; errors: string[]; provider: string; model: string; latencyMs: number };
