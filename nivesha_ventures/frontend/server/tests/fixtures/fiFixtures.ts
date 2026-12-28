// Synthetic fixtures only (fictional companies and people). No benchmark or real venture data.
import { deflateRawSync, crc32 } from 'node:zlib';
import type { FiSource } from '../../contracts/founderIntelligence.ts';
import { applicableQuestions, getRegisteredTemplate } from '../../contracts/templateRegistry.ts';
import type { LlmAttachment, LlmJsonRequest, LlmJsonResult } from '../../providers/types.ts';
import { makeUnit } from '../../ingest/types.ts';

export const CONST_TRANSCRIPT = [
  'Speaker A: I am Arjun Rao, founder and managing director of Example Buildcon Pvt Ltd.',
  'We build residential apartments and villas on the city outskirts.',
  'We are looking to raise ₹12 crore in total.',
  'Our revenue in FY2023-24 was ₹8.5 crore.',
  'We expect revenue to reach ₹20 crore next year.',
  'The site land is owned by a landowner under a joint development agreement.',
  'Yes, we are comfortable sharing documents and cooperating with independent experts.',
  'Our ongoing projects are worth about ₹45 crore in total.',
  'Building permission for the second tower is still pending.',
  'Contact me at arjun@example.test or +91 98765 43210.',
].join('\n');

export const MFG_TRANSCRIPT = [
  'Speaker A: I am Meera Shah, co-founder of Sample Fabrication Pvt Ltd.',
  'We manufacture steel brackets for automotive customers.',
  'Our revenue in FY2023-24 was ₹4.2 crore.',
  'We are not comfortable sharing financial documents at this stage.',
].join('\n');

export function textSource(id: string, ventureId: string, text: string, kind: FiSource['kind'] = 'meeting_transcript'): FiSource & { attachments: LlmAttachment[] } {
  return { id, ventureId, kind, confidentialityLevel: 'INVESTOR_POST_CONSENT', text, fileName: `${id}.txt`, units: [], hasVisualAttachment: false, attachments: [] };
}

export function imageSource(id: string, ventureId: string): FiSource & { attachments: LlmAttachment[] } {
  return {
    id, ventureId, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: `${id}.png`,
    text: '--- Page 1 ---\n[visual-only source: no text layer]',
    units: [makeUnit('page', 1, 0, 1, true)],
    hasVisualAttachment: true,
    attachments: [{ label: 'page 1 image', mimeType: 'image/png', dataBase64: 'iVBORw0KGgo=' }],
  };
}

export const CONST = () => getRegisteredTemplate('TPL-V2-CONST', 2)!;
export const MFG40 = () => getRegisteredTemplate('TPL-V2-MFG-40', 1)!;
export const questionsOf = (key: 'CONST' | 'MFG40') => [...applicableQuestions(key === 'CONST' ? CONST() : MFG40(), []).values()];

type Json = Record<string, any>;

export function fact(id: string, sourceId: string, line: number, excerpt: string, extra: Json = {}): Json {
  return {
    id, subject: 'Example Buildcon Pvt Ltd', metric: 'statement', raw: excerpt, value: null, unit: null, currency: null, scale: null, period: null,
    kind: 'declaration', evidence: [{ sourceId, location: `Line ${line}`, excerpt, sourceAuthor: 'founder' }], formula: null, inputFactIds: [], ...extra,
  };
}

/** A complete 11-key model output with every question present and every point missing. */
export function blankOutput(ventureId: string | null, key: 'CONST' | 'MFG40' | null): Json {
  const qs = key ? questionsOf(key) : [];
  return {
    run: { ventureId, template: key ? (key === 'CONST' ? 'TPL-V2-CONST@2' : 'TPL-V2-MFG-40@1') : null, coverage: 'complete', access: 'admin_only', review: 'pending' },
    sources: [],
    profile: { entity: null, industry: null, stage: null, transaction: null, people: [], factIds: [] },
    facts: [],
    answers: qs.map((q, i) => ({
      number: String(q.questionNumber ?? i + 1),
      question: q.questionText,
      points: q.expectedDataPoints.map((name) => ({ name, status: 'missing', factIds: [], gap: 'No responsive evidence.' })),
      status: 'missing',
      draft: '',
      factIds: [],
    })),
    unmappedFactIds: [],
    conflicts: [],
    story: [],
    preparation: [],
    research: [],
    adminFollowUp: [],
  };
}

export function setPoint(out: Json, number: number, pointIndex: number, status: string, factIds: string[], gap: string | null = null): Json {
  const a = out.answers.find((x: Json) => Number(x.number) === number);
  a.points[pointIndex - 1] = { ...a.points[pointIndex - 1], status, factIds, gap };
  a.factIds = [...new Set([...a.factIds, ...factIds])];
  return a;
}

export function fakeGateway(json: unknown, capture: LlmJsonRequest[] = []) {
  return {
    capture,
    async generateJson(req: LlmJsonRequest): Promise<LlmJsonResult> {
      capture.push(req);
      return { provider: 'fake', model: 'fake-model', rawText: JSON.stringify(json), json: structuredClone(json), latencyMs: 1, attempts: 1 };
    },
  };
}

// ---------- minimal ZIP writer for synthetic PPTX archives (deflate, node:zlib only) ----------

export function zip(files: Record<string, Buffer | string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const comp = deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, comp);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

export const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const slideXml = (paras: string[], pictures = 0) =>
  `<p:sld xmlns:a="a" xmlns:p="p"><p:cSld><p:spTree>${paras.map((t) => `<p:sp><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp>`).join('')}${'<p:pic/>'.repeat(pictures)}</p:spTree></p:cSld></p:sld>`;

/** Two slides stored in reverse file order; presentation order puts slide2.xml first. */
export function samplePptx(): Buffer {
  return zip({
    '[Content_Types].xml': '<Types/>',
    'ppt/presentation.xml': '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="rId2" Target="slides/slide1.xml"/><Relationship Id="rId3" Target="slides/slide2.xml"/></Relationships>',
    'ppt/slides/slide2.xml': slideXml(['Example Buildcon Pvt Ltd', 'Residential apartments &amp; villas on the city outskirts']),
    'ppt/slides/slide1.xml': slideXml(['Order book'], 1),
    'ppt/slides/_rels/slide1.xml.rels': '<Relationships><Relationship Id="rId1" Target="../media/image1.png"/></Relationships>',
    'ppt/media/image1.png': PNG_BYTES,
  });
}

/** Synthetic whole-venture document-processing grant, recorded the way an Admin would (Phase 1 permissions). */
export function grantProcessing(store: { permissions: { record(v: string, raw: Record<string, unknown>, actor: string): unknown } }, ventureId: string): void {
  store.permissions.record(ventureId, {
    permissionType: 'DOCUMENT_PROCESSING', status: 'GRANTED', scopeType: 'VENTURE', subjectType: 'FOUNDER', subjectName: 'Test Founder',
    subjectRole: 'Founder', authorityBasis: 'Founder of the venture', purpose: 'Process submitted materials for the Admin profile',
    evidenceType: 'SIGNED_FORM', evidenceRef: 'TEST-FORM-001',
  }, 'admin-1');
}
