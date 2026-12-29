// Local OCR for image-only page content. Only an operating-system OCR engine already present on the machine is used
// (no new dependency, no network, no AI model). OCR output is always an unverified transcription: it is kept
// separately from the PDF text layer, carries line coordinates, and requires Admin visual verification.
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Normalised [0,1] region of the page. */
export interface OcrRegion { x: number; y: number; width: number; height: number }
export interface OcrLine {
  text: string;
  region: OcrRegion;
  /** Characters typical of OCR misreads (digit/letter mixes such as "F1oors", stray punctuation inside words). */
  uncertain: boolean;
}
export interface OcrResult {
  engine: string;
  status: 'unverified_ocr';
  text: string;
  lines: OcrLine[];
  note: string;
}
export interface OcrEngine {
  name: string;
  /** Returns lines in pixel coordinates of the image, or null when the engine is unavailable. */
  recognize(image: Buffer, ext: 'jpg' | 'png'): Promise<Array<{ text: string; x: number; y: number; w: number; h: number }> | null>;
}

// The \x00-\x7f range is intentional: a non-ASCII letter inside a word marks a likely OCR misread.
// oxlint-disable-next-line no-control-regex
const UNCERTAIN = /[a-z]\d|\d[a-z](?![a-z])|[a-z][,.][a-z]{2,}|\b[a-z]*[^\x00-\x7f₹][a-z]*\b/i;
const UNIT_SUFFIX = /^\d+(?:\.\d+)?(?:st|nd|rd|th|k|m|cr|ft|yd)$/i;
/** Flags OCR tokens likely to be misread; numbers with ordinary unit suffixes are not flagged. */
export function ocrLineUncertain(text: string): boolean {
  return text.split(/\s+/).some((w) => !UNIT_SUFFIX.test(w.replace(/[.,]$/, '')) && UNCERTAIN.test(w));
}

/** Builds the stored OCR result from raw engine lines (pixel coordinates) for an image of width × height. */
export function toOcrResult(engine: string, raw: Array<{ text: string; x: number; y: number; w: number; h: number }>, width: number, height: number): OcrResult {
  const r4 = (v: number) => Math.min(1, Math.max(0, Number(v.toFixed(4))));
  const lines = raw
    .filter((l) => l.text.trim())
    .map((l) => ({ text: l.text.trim(), region: { x: r4(l.x / width), y: r4(l.y / height), width: r4(l.w / width), height: r4(l.h / height) }, uncertain: ocrLineUncertain(l.text) }))
    .sort((a, b) => a.region.y - b.region.y || a.region.x - b.region.x);
  return {
    engine,
    status: 'unverified_ocr',
    text: lines.map((l) => l.text).join('\n'),
    lines,
    note: 'local OCR transcription of rendered page image; unverified, not part of the PDF text layer; Admin visual verification required',
  };
}

// Windows.Media.Ocr (built into Windows 10/11). The image path arrives through an environment variable, never
// interpolated into the script. Output: one JSON array of {text,x,y,w,h} lines in image pixels.
const WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1' })[0]
function Wait-Op($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(); $task.Result }
$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:FI_OCR_IMAGE)) ([Windows.Storage.StorageFile])
$stream = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $decoder = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Wait-Op ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) { '[]'; exit 0 }
  $result = Wait-Op ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $out = @(foreach ($line in $result.Lines) {
    $ws = @($line.Words)
    $x0 = ($ws | ForEach-Object { $_.BoundingRect.X } | Measure-Object -Minimum).Minimum
    $y0 = ($ws | ForEach-Object { $_.BoundingRect.Y } | Measure-Object -Minimum).Minimum
    $x1 = ($ws | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width } | Measure-Object -Maximum).Maximum
    $y1 = ($ws | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height } | Measure-Object -Maximum).Maximum
    [pscustomobject]@{ text = $line.Text; x = [double]$x0; y = [double]$y0; w = [double]($x1 - $x0); h = [double]($y1 - $y0) }
  })
  ConvertTo-Json -InputObject $out -Compress -Depth 3
} finally { $stream.Dispose() }
`;

/** Windows built-in OCR engine; resolves null on other platforms or when the engine cannot run. */
export function windowsOcr(timeoutMs = 60_000): OcrEngine {
  return {
    name: 'windows.media.ocr',
    async recognize(image, ext) {
      if (process.platform !== 'win32') return null;
      const dir = await mkdtemp(join(tmpdir(), 'fi-ocr-'));
      const file = join(dir, `page.${ext}`);
      try {
        await writeFile(file, image);
        const stdout = await new Promise<string | null>((resolve) => {
          const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { env: { ...process.env, FI_OCR_IMAGE: file }, windowsHide: true });
          let out = '';
          const timer = setTimeout(() => { p.kill(); resolve(null); }, timeoutMs);
          p.stdout.on('data', (d) => { out += String(d); });
          p.on('error', () => { clearTimeout(timer); resolve(null); });
          p.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? out : null); });
          // A script read from stdin runs a multi-line block (try/finally) only after a terminating blank line.
          p.stdin.end(`${WINDOWS_SCRIPT}

`);
        });
        if (!stdout || !stdout.trim()) return null;
        const parsed = JSON.parse(stdout.trim()) as unknown;
        const rows = Array.isArray(parsed) ? parsed : [parsed];
        return rows
          .filter((r): r is { text: string; x: number; y: number; w: number; h: number } => !!r && typeof (r as { text?: unknown }).text === 'string')
          .map((r) => ({ text: r.text, x: Number(r.x), y: Number(r.y), w: Number(r.w), h: Number(r.h) }));
      } catch {
        return null;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

/** OCR is used only when explicitly enabled for this server (FI_LOCAL_OCR=windows). */
export function configuredOcr(env: NodeJS.ProcessEnv = process.env): OcrEngine | null {
  return env.FI_LOCAL_OCR === 'windows' ? windowsOcr() : null;
}
