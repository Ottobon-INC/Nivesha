// HTTP surface of the agent gateway: storage, review, and the Founder Intelligence agent (Admin-only).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthError, requireFounder, requireReviewer, requireVenture } from './auth.ts';
import { ClarificationError, isClarificationAction } from './clarificationStore.ts';
import { MockProvider } from './providers/mockProvider.ts';
import { buildIntelligenceReport } from './contracts/intelligenceReport.ts';
import { extensionGapSummary } from './contracts/extensionFields.ts';
import { getFieldSpec, isKnownFieldPath } from './contracts/fieldSchema.ts';
import type { AcceptedClaim } from './contracts/agentContracts.ts';
import { describeConfig } from './config.ts';
import type { ServerConfig } from './config.ts';
import { allRegisteredTemplates, listRegisteredTemplates, mappingGapReport } from './contracts/templateRegistry.ts';
import { AgentError, normaliseIndustry, runFounderIntelligence, selectTemplate } from './agents/founderIntelligence.ts';
import type { JsonGenerator, RunMode } from './agents/founderIntelligence.ts';
import { ingestDocument, IngestError } from './ingest/index.ts';
import { LlmGateway } from './providers/gateway.ts';
import { GatewayError } from './providers/types.ts';
import { AgentStore as AgentStoreImpl, StoreError } from './db.ts';
import { createHash } from 'node:crypto';
import { isPermissionType, PermissionError } from './permissions.ts';
import type { AgentStore } from './db.ts';
import type { FetchLike } from './providers/types.ts';

export interface HandlerDeps {
  cfg: ServerConfig;
  store: AgentStore;
  fetchImpl: FetchLike;
  /** Injected in tests (fake provider). Defaults to the configured gateway, which refuses live calls unless enabled. */
  gateway?: JsonGenerator;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readJson(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  const type = req.headers['content-type'] ?? '';
  if (!type.startsWith('application/json')) throw new HttpError(415, 'content-type must be application/json');
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'request body too large');
    chunks.push(chunk as Buffer);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'invalid JSON body');
  }
}

/** Reads a binary body with a hard byte limit; refuses early on an oversized Content-Length. */
async function readBinary(req: IncomingMessage, limit: number): Promise<Buffer> {
  const type = req.headers['content-type'] ?? '';
  if (!type.startsWith('application/octet-stream')) throw new HttpError(415, 'content-type must be application/octet-stream');
  const declared = Number(req.headers['content-length'] ?? NaN);
  if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, `file exceeds the ${limit}-byte upload limit`);
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, `file exceeds the ${limit}-byte upload limit`);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks, size);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(body));
}

export function createHandler(deps: HandlerDeps) {
  const { cfg, store, fetchImpl } = deps;
  // The development mock is only reachable when config validation allowed AI_PROVIDER=mock (never in production).
  const gateway = (): JsonGenerator => deps.gateway ?? (cfg.provider === 'mock' ? new MockProvider() : LlmGateway.fromConfig(cfg));

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if (origin && origin !== cfg.allowedOrigin) return send(res, 403, { error: 'origin not allowed' });
    if (origin) {
      res.setHeader('access-control-allow-origin', cfg.allowedOrigin);
      res.setHeader('vary', 'origin');
      res.setHeader('access-control-allow-headers', 'authorization, content-type');
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return void res.end();
    }

    const url = new URL(req.url ?? '/', 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      if (parts[0] !== 'agent-api') throw new HttpError(404, 'not found');

      if (req.method === 'GET' && parts[1] === 'health' && parts.length === 2) {
        return send(res, 200, { ok: true, ai: describeConfig(cfg), templates: listRegisteredTemplates() });
      }

      if (req.method === 'GET' && parts[1] === 'templates' && parts[2] === 'mapping-gaps' && parts.length === 3) {
        await requireReviewer(req.headers.authorization, cfg.backendUrl, fetchImpl);
        return send(res, 200, allRegisteredTemplates().filter((r) => r.status !== 'legacy').map(mappingGapReport));
      }

      // ----- Founder-facing clarification routes: venture identity is derived server-side from the backend. -----
      if (parts[1] === 'founder') {
        const founder = await requireFounder(req.headers.authorization, cfg.backendUrl, fetchImpl);
        const frest = parts.slice(2).join('/');
        if (req.method === 'GET' && frest === 'clarifications') {
          return send(res, 200, { ventures: founder.ventures.map((v) => ({ ...v, clarifications: store.clarifications.listForFounder(v.id) })) });
        }
        if (req.method === 'GET' && frest === 'profile') {
          // Only Admin-approved, non-internal values of the founder's own ventures.
          return send(res, 200, { ventures: founder.ventures.map((v) => ({ ...v, approved: store.listDrafts(v.id).filter((d) => d.review_status === 'Approved' && d.confidentiality_level !== 'INTERNAL_ADMIN')
            .map((d) => ({ field: d.canonical_path, value: d.display_value, period: d.period, approvedAt: d.decided_at })) })) });
        }
        const fr = frest.match(/^clarifications\/([0-9a-f-]{36})\/respond$/);
        if (req.method === 'POST' && fr) {
          const body = await readJson(req, cfg.maxBodyBytes);
          const owner = founder.ventureIds.find((vid) => store.clarifications.listForFounder(vid).some((c) => c.id === fr[1]));
          if (!owner) throw new HttpError(404, 'clarification not found');
          const text = String(body.response ?? '').trim();
          // The response is kept as founder-authored evidence (Admin-only source) so any profile update cites it.
          let sourceId: string | null = null;
          if (text) {
            const src = store.addSource({ ventureId: owner, kind: 'founder_questionnaire', confidentialityLevel: 'FOUNDER_PRIVATE', fileName: `clarification-${fr[1]}-${Date.now()}.txt`, text }, founder.id);
            sourceId = src.id;
          }
          store.clarifications.respond(owner, fr[1], text, founder.id, sourceId);
          return send(res, 200, { ok: true, clarifications: store.clarifications.listForFounder(owner) });
        }
        throw new HttpError(404, 'not found');
      }

      // /agent-api/ventures/:ventureId/...
      if (parts[1] !== 'ventures' || !parts[2]) throw new HttpError(404, 'not found');
      const reviewer = await requireReviewer(req.headers.authorization, cfg.backendUrl, fetchImpl);
      const ventureId = parts[2];
      const ventureRecord = await requireVenture(reviewer, ventureId, cfg.backendUrl, fetchImpl);
      const rest = parts.slice(3).join('/');

      if (req.method === 'POST' && rest === 'sources') {
        const body = await readJson(req, cfg.maxBodyBytes);
        const input = {
          ventureId,
          kind: String(body.kind ?? ''),
          confidentialityLevel: String(body.confidentialityLevel ?? ''),
          fileName: String(body.fileName ?? ''),
          text: typeof body.text === 'string' ? body.text : '',
        };
        // Permission is checked before anything is stored. Meeting transcripts must state whether they come from a
        // recording (needs recording permission for that meeting) or from manually written notes.
        const basis = input.text.trim()
          ? store.permissions.authorizeSource(ventureId, AgentStoreImpl.sourceSha256(input), {
              required: input.kind === 'meeting_transcript', origin: body.transcriptOrigin, meetingId: body.meetingId, recordedAt: body.recordedAt,
            })
          : undefined;
        const rec = store.addSource(input, reviewer.id, basis);
        const { text: _omit, ...meta } = rec;
        return send(res, 201, meta);
      }
      if (req.method === 'GET' && rest === 'sources') {
        return send(res, 200, store.listSourceSummaries(ventureId));
      }
      if (req.method === 'GET' && rest === 'drafts') {
        // Read-only enrichment from the template registry (question and data-point labels); nothing is stored.
        const registry = new Map(allRegisteredTemplates().map((r) => [r.key, r]));
        const drafts = store.listDrafts(ventureId).map((d) => {
          const q = registry.get(String(d.template_key))?.questionsById.get(String(d.question_id));
          const idx = typeof d.data_point_index === 'number' ? d.data_point_index : null;
          return { ...d, questionNumber: q?.questionNumber ?? null, questionText: q?.questionText ?? null, fieldLabel: (idx && q?.expectedDataPoints[idx - 1]) || null };
        });
        return send(res, 200, { drafts, internalFacts: store.listInternalFacts(ventureId) });
      }
      const decision = rest.match(/^drafts\/([0-9a-f-]{36})\/(approve|reject)$/);
      if (req.method === 'POST' && decision) {
        store.decideDraft(ventureId, decision[1], decision[2] === 'approve' ? 'Approved' : 'Rejected', reviewer.id);
        return send(res, 200, { ok: true });
      }
      if (req.method === 'GET' && rest === 'history') return send(res, 200, store.history(ventureId));

      // ----- Phase 2: documents and Founder Intelligence -----
      if (req.method === 'POST' && (rest === 'documents' || rest === 'documents/upload')) {
        // JSON+base64 for small files (general body limit); raw binary for large files (upload limit).
        let fileName: string;
        let kind: string;
        let confidentialityLevel: string;
        let buf: Buffer;
        let lastJson: Record<string, unknown> | null = null;
        if (rest === 'documents') {
          const body = await readJson(req, cfg.maxBodyBytes);
          lastJson = body;
          if (typeof body.contentBase64 !== 'string') throw new HttpError(400, 'fileName and contentBase64 are required');
          fileName = String(body.fileName ?? '');
          kind = String(body.kind ?? '');
          confidentialityLevel = String(body.confidentialityLevel ?? '');
          buf = Buffer.from(body.contentBase64, 'base64');
        } else {
          fileName = url.searchParams.get('fileName') ?? '';
          kind = url.searchParams.get('kind') ?? '';
          confidentialityLevel = url.searchParams.get('confidentialityLevel') ?? '';
          if (!fileName) throw new HttpError(400, 'fileName query parameter is required');
          buf = await readBinary(req, cfg.maxUploadBytes);
        }
        fileName = fileName.slice(0, 200);
        if (!fileName) throw new HttpError(400, 'fileName and contentBase64 are required');
        // Permission is checked against the SHA-256 of the uploaded bytes before the document is parsed.
        const timedCaptions = /\.(vtt|srt)$/i.test(fileName);
        const transcriptOrigin = rest === 'documents' ? undefined : url.searchParams.get('transcriptOrigin') ?? undefined;
        const tmeta = rest === 'documents' ? (lastJson ?? {}) : { transcriptOrigin, meetingId: url.searchParams.get('meetingId') ?? undefined, recordedAt: url.searchParams.get('recordedAt') ?? undefined };
        if (timedCaptions && tmeta.transcriptOrigin === 'MANUAL_NOTES') throw new HttpError(400, 'timed captions (.vtt/.srt) come from a recording; they cannot be declared as manual notes');
        const basis = store.permissions.authorizeSource(ventureId, createHash('sha256').update(buf).digest('hex'), {
          required: kind === 'meeting_transcript' || timedCaptions, origin: tmeta.transcriptOrigin, meetingId: tmeta.meetingId, recordedAt: tmeta.recordedAt,
        });
        const doc = await ingestDocument(fileName, buf);
        const rec = store.addIngestedSource({ ventureId, kind, confidentialityLevel, fileName }, doc, reviewer.id, basis);
        const { text: _omit, ...meta } = rec;
        const pageStatus: Record<string, number> = {};
        for (const u of doc.units) pageStatus[u.status] = (pageStatus[u.status] ?? 0) + 1;
        return send(res, 201, { ...meta, format: doc.format, bytes: buf.length, units: doc.units, pageStatus, warnings: doc.warnings, visualAttachments: doc.attachments.length });
      }
      if (req.method === 'POST' && rest === 'founder-intelligence/run') {
        const body = await readJson(req, cfg.maxBodyBytes);
        const mode: RunMode = body.mode === 'pilot' ? 'pilot' : body.mode === 'production' || body.mode === undefined ? 'production' : (() => { throw new HttpError(400, 'mode must be production or pilot'); })();
        const sourceIds = Array.isArray(body.sourceIds) ? body.sourceIds.map(String) : undefined;
        const sources = store.listFiSources(ventureId, sourceIds);
        // Every source is re-checked now (a later decline, withdrawal or expiry blocks processing). With no sources,
        // whole-venture document-processing permission is required.
        if (sources.length === 0) store.permissions.require(ventureId, 'DOCUMENT_PROCESSING');
        for (const src of sources) store.permissions.requireSourceProcessing(ventureId, src);
        const result = await runFounderIntelligence({
          gateway: gateway(),
          ventureId,
          ventureRecord,
          mode,
          sources,
          asOfDate: typeof body.asOfDate === 'string' ? body.asOfDate : undefined,
          // Approved fields are never asked of the founder again.
          clarificationInputs: { approvedPaths: new Set(store.listDrafts(ventureId).filter((d) => d.review_status === 'Approved').map((d) => String(d.canonical_path))) },
          pages: body.pages === undefined ? undefined : body.pages && typeof body.pages === 'object' && !Array.isArray(body.pages) ? (body.pages as Record<string, unknown>) : (() => { throw new HttpError(400, 'pages must map source IDs to page selections'); })(),
        });
        if (!result.ok) return send(res, 422, { error: 'model output failed validation', errors: result.errors });
        const claimsOk = result.claims && result.claims.ok ? result.claims : null;
        const claimRejections = result.claims ? result.claims.rejected : [];
        if (mode === 'pilot' || !result.fi.run.persistable) {
          store.recordPilotRun(ventureId, reviewer.id, { mode, templateKey: result.templateKey, persistable: result.fi.run.persistable });
          return send(res, 200, { persisted: false, mode, templateKey: result.templateKey, templateStatus: result.templateStatus, output: result.fi, claimRejections });
        }
        if (result.claims && !result.claims.ok) return send(res, 422, { error: 'claim validation failed', errors: result.claims.errors });
        const saved = store.saveFounderIntelligence(result.fi, claimsOk?.value ?? null, {
          actor: reviewer.id, provider: result.provider, model: result.model, latencyMs: result.latencyMs, rejected: { fi: result.fi.rejected, claims: claimRejections },
        });
        return send(res, 201, { persisted: true, mode, templateKey: result.templateKey, saved, output: result.fi, claimRejections });
      }
      if (req.method === 'GET' && rest === 'founder-intelligence/readiness') {
        // Read-only: which template the server would select for this venture, and whether live AI is enabled. No model call.
        const industry = normaliseIndustry(ventureRecord.sector ?? ventureRecord.industry);
        const t = (mode: 'production' | 'pilot') => {
          const r = selectTemplate(industry, mode);
          return r ? { key: r.key, status: r.status, questionCount: r.questionsById.size } : null;
        };
        const proc = store.permissions.check(ventureId, 'DOCUMENT_PROCESSING');
        return send(res, 200, {
          ventureId, sector: typeof ventureRecord.sector === 'string' ? ventureRecord.sector : null, industry,
          productionTemplate: t('production'), stagedTemplate: t('pilot')?.status === 'staged' ? t('pilot') : null,
          ai: describeConfig(cfg), limits: { maxUploadBytes: cfg.maxUploadBytes }, ventureDocumentProcessing: { allowed: proc.allowed, state: proc.state },
        });
      }
      if (req.method === 'GET' && rest === 'founder-intelligence') return send(res, 200, store.getFounderIntelligence(ventureId));
      const conflict = rest.match(/^conflicts\/([0-9a-f-]{36})\/(resolve|dismiss)$/);
      if (req.method === 'POST' && conflict) {
        const body = await readJson(req, cfg.maxBodyBytes);
        store.resolveConflict(ventureId, conflict[1], conflict[2] === 'resolve' ? 'resolved' : 'dismissed', String(body.note ?? ''), reviewer.id);
        return send(res, 200, { ok: true });
      }
      if (req.method === 'POST' && rest === 'consent') {
        const body = await readJson(req, cfg.maxBodyBytes);
        return send(res, 201, { id: store.recordConsent(ventureId, String(body.state ?? ''), String(body.note ?? ''), reviewer.id) });
      }
      // ----- Founder permissions (Admin-only; append-only) -----
      if (req.method === 'GET' && rest === 'permissions') return send(res, 200, store.permissions.effective(ventureId));
      if (req.method === 'GET' && rest === 'permissions/history') {
        const type = url.searchParams.get('type');
        if (type !== null && !isPermissionType(type)) throw new HttpError(400, 'unknown permission type');
        return send(res, 200, store.permissions.history(ventureId, type ?? undefined));
      }
      if (req.method === 'POST' && rest === 'permissions') {
        const body = await readJson(req, cfg.maxBodyBytes);
        return send(res, 201, store.permissions.record(ventureId, body, reviewer.id));
      }
      const permEvent = rest.match(/^permissions\/events\/([0-9a-f-]{36})\/(evidence|withdraw)$/);
      if (permEvent && req.method === 'GET' && permEvent[2] === 'evidence') return send(res, 200, store.permissions.evidence(ventureId, permEvent[1], reviewer.id));
      if (permEvent && req.method === 'POST' && permEvent[2] === 'withdraw') {
        const body = await readJson(req, cfg.maxBodyBytes);
        return send(res, 201, store.permissions.withdraw(ventureId, permEvent[1], body, reviewer.id));
      }
      // ----- Clarification workflow (Admin) -----
      if (req.method === 'GET' && rest === 'clarifications') {
        if (!store.clarifications.ready) return send(res, 200, { ready: false, items: [], revisions: [] });
        return send(res, 200, { ready: true, items: store.clarifications.list(ventureId), revisions: store.clarifications.revisions(ventureId) });
      }
      if (req.method === 'POST' && rest === 'clarifications') {
        const body = await readJson(req, cfg.maxBodyBytes);
        return send(res, 201, store.clarifications.create(ventureId, {
          questionText: String(body.questionText ?? ''), reason: String(body.reason ?? ''), adminNote: typeof body.adminNote === 'string' ? body.adminNote : null,
          fieldPath: typeof body.fieldPath === 'string' && isKnownFieldPath(body.fieldPath) ? body.fieldPath : null,
        }, reviewer.id));
      }
      if (req.method === 'POST' && rest === 'clarifications/from-plan') {
        // Creates Draft requests from the latest run's clarification plan; duplicates of open requests are skipped.
        const latest = store.getFounderIntelligence(ventureId).latest as { runId: string; templateKey: string; output: { clarificationPlan?: { founderDrafts: Array<{ section: string; questions: Array<{ questionId: string; dataPointIndex: number; ask: string; why: string }> }> } } } | null;
        const created: unknown[] = [];
        const skipped: string[] = [];
        for (const g of latest?.output.clarificationPlan?.founderDrafts ?? []) for (const q of g.questions) {
          try {
            created.push(store.clarifications.create(ventureId, { runId: latest!.runId, templateKey: latest!.templateKey, questionId: q.questionId, dataPointIndex: q.dataPointIndex, questionText: q.ask, reason: `${g.section}: ${q.why}` }, reviewer.id));
          } catch (e) {
            if (e instanceof ClarificationError && e.status === 409) skipped.push(`${q.questionId}:${q.dataPointIndex}`);
            else throw e;
          }
        }
        return send(res, 201, { created: created.length, skippedDuplicates: skipped });
      }
      const cl = rest.match(/^clarifications\/([0-9a-f-]{36})\/([a-z_-]+)$/);
      if (req.method === 'POST' && cl && cl[2] === 'propose-update') {
        // Turns a reviewed founder response into a reviewable Draft (never an approval). The value must be stated in the
        // founder's own response, which is the cited evidence; approved values are protected by the normal staging rules.
        const body = await readJson(req, cfg.maxBodyBytes);
        const c = store.clarifications.list(ventureId).find((x) => x.id === cl[1]);
        if (!c) throw new HttpError(404, 'clarification not found');
        if (c.status !== 'Under Admin review' && c.status !== 'Resolved') throw new HttpError(409, 'review the founder response before proposing an update');
        const path = String(body.canonicalPath ?? c.field_path ?? '');
        const spec = getFieldSpec(path);
        if (!spec || !isKnownFieldPath(path)) throw new HttpError(400, 'an approved canonical field is required');
        const response = String(c.founder_response ?? '');
        const displayValue = String(body.displayValue ?? '').trim();
        if (!displayValue || !response.includes(displayValue)) throw new HttpError(400, 'displayValue must appear verbatim in the founder response');
        const m = displayValue.match(/^(?:₹|rs\.?\s?|inr\s?)?([\d,]+(?:\.\d+)?)\s*(crore|lakh)?$/i);
        if (spec.kind === 'money' && !m) throw new HttpError(400, 'a money value such as "₹12 crore" is required for this field');
        const amount = m ? Number(m[1].replace(/,/g, '')) : 0;
        const scale = (m?.[2] ?? 'units').toLowerCase();
        const claim = {
          questionId: String(c.question_id ?? 'CLARIFICATION'), dataPointIndex: (c.data_point_index as number | null) ?? null, canonicalPath: path, fieldLabel: String(c.question_text).slice(0, 200),
          metric: null, displayValue, typedValue: spec.kind === 'money' ? { kind: 'money', amount, scale, currency: 'INR', amountInr: amount * (scale === 'crore' ? 1e7 : scale === 'lakh' ? 1e5 : 1) } : { kind: 'text', value: displayValue },
          period: typeof body.period === 'string' ? body.period : null, periodNature: spec.periodNatures[0] ?? 'Not Applicable', classification: 'Founder Declared', coverage: 'full',
          confidentialityLevel: 'FOUNDER_PRIVATE', evidence: { sourceId: String(c.response_source_id), sourceKind: 'founder_questionnaire', quote: displayValue, location: 'Founder clarification response' },
          evidenceCheck: { quoteLocated: true, figuresLocated: true, metricTermsLocated: false, semanticallyVerified: false }, reviewStatus: 'Draft', requiresAdminReview: true,
        } as unknown as AcceptedClaim;
        if (!c.response_source_id) throw new HttpError(409, 'the founder response has no stored evidence');
        const summary = store.stageValidatedOutput({ agent: 'founder_intelligence', ventureId, templateKey: String(c.template_key ?? 'CLARIFICATION'), mode: 'production', claims: [claim], internalDrafts: [], completeness: [], summary: [] }, { actor: reviewer.id });
        return send(res, 201, summary);
      }
      if (req.method === 'POST' && cl && isClarificationAction(cl[2].replace(/-/g, '_'))) {
        const body = await readJson(req, cfg.maxBodyBytes);
        return send(res, 200, store.clarifications.transition(ventureId, cl[1], cl[2].replace(/-/g, '_') as never, reviewer.id, typeof body.note === 'string' ? body.note : undefined));
      }
      if (req.method === 'GET' && rest === 'founder-intelligence/report') {
        const fiState = store.getFounderIntelligence(ventureId) as { latest: { runId: string; output: never } | null; research: Array<Record<string, unknown>> };
        const registry = new Map(allRegisteredTemplates().map((r) => [r.key, r]));
        const drafts = store.listDrafts(ventureId).map((d) => {
          const q = registry.get(String(d.template_key))?.questionsById.get(String(d.question_id));
          const idx = typeof d.data_point_index === 'number' ? d.data_point_index : null;
          return { ...d, fieldLabel: (idx && q?.expectedDataPoints[idx - 1]) || d.canonical_path };
        });
        return send(res, 200, buildIntelligenceReport({
          ventureId, ventureRecord, runId: fiState.latest?.runId ?? null, fi: fiState.latest?.output ?? null, drafts,
          clarifications: store.clarifications.ready ? store.clarifications.list(ventureId) : [], research: fiState.research,
        }));
      }
      if (req.method === 'GET' && rest === 'extensions') {
        const latest = store.getFounderIntelligence(ventureId).latest as { runId: string; output: { extensions?: unknown[] } } | null;
        return send(res, 200, { runId: latest?.runId ?? null, records: latest?.output.extensions ?? [], gaps: extensionGapSummary(), note: 'Admin-only extension information. These are not approved canonical fields.' });
      }
      if (req.method === 'GET' && rest === 'research') {
        const fiState = store.getFounderIntelligence(ventureId) as { research: unknown[] };
        return send(res, 200, { externalResearchEnabled: false, note: 'External research is disabled until authorised. Tasks list what an authorised researcher must check; no results are mock or simulated.', tasks: fiState.research, permission: store.permissions.check(ventureId, 'EXTERNAL_RESEARCH') });
      }
      if (req.method === 'POST' && rest === 'corrections') {
        const body = await readJson(req, cfg.maxBodyBytes);
        const id = store.addCorrection(
          ventureId,
          { targetType: String(body.targetType ?? ''), targetId: String(body.targetId ?? ''), correctedValue: String(body.correctedValue ?? ''), reason: String(body.reason ?? '') },
          reviewer.id,
        );
        return send(res, 201, { id });
      }
      throw new HttpError(404, 'not found');
    } catch (err) {
      if (err instanceof GatewayError) {
        const status = err.code === 'LIVE_CALLS_DISABLED' || err.code === 'CONFIG' ? 503 : err.code === 'TIMEOUT' ? 504 : 502;
        return send(res, status, { error: err.message, code: err.code });
      }
      if (err instanceof ClarificationError) return send(res, err.status, { error: err.message });
      if (err instanceof HttpError || err instanceof AuthError || err instanceof StoreError || err instanceof IngestError || err instanceof AgentError || err instanceof PermissionError) {
        return send(res, err.status, { error: err.message });
      }
      console.error('[agent-api] unexpected error:', err instanceof Error ? err.message : 'unknown');
      return send(res, 500, { error: 'internal error' });
    }
  };
}
