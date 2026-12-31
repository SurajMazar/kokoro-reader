/** Which GPU WebGPU inference would use, and whether it is known to speak correctly. */
import { MODEL_REVISION } from './registry';

export interface GpuInfo {
  vendor: string;
  architecture: string;
}

type Verdict = 'ok' | 'distorted';

const VERDICT_KEY = 'gpu-speech-check';

/** Requests the same adapter as transformers.js, which matters on laptops with two GPUs. */
export async function detectGpu(): Promise<GpuInfo | null> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(options: object): Promise<{ info?: Partial<GpuInfo> } | null> } }).gpu;
  const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  return adapter ? { vendor: adapter.info?.vendor ?? '', architecture: adapter.info?.architecture ?? '' } : null;
}

/**
 * Intel GPUs distort some sentences and not others (microsoft/onnxruntime#29807),
 * so passing the speech check once does not prove the next sentence is fine.
 */
export function isUnreliableGpu(gpu: GpuInfo): boolean {
  return gpu.vendor.toLowerCase() === 'intel';
}

/** A browser update can change the GPU code, so it invalidates the verdict. */
function verdictId(gpu: GpuInfo): string {
  return [gpu.vendor, gpu.architecture, navigator.userAgent, MODEL_REVISION].join('|');
}

/** The result of the last speech check on this GPU. Extension pages share it with the offscreen document. */
export function readVerdict(gpu: GpuInfo): Verdict | null {
  try {
    const saved = JSON.parse(localStorage.getItem(VERDICT_KEY) ?? 'null') as { id: string; verdict: Verdict } | null;
    return saved?.id === verdictId(gpu) ? saved.verdict : null;
  } catch {
    return null;
  }
}

export function saveVerdict(gpu: GpuInfo, verdict: Verdict): void {
  try {
    localStorage.setItem(VERDICT_KEY, JSON.stringify({ id: verdictId(gpu), verdict }));
  } catch {
    // Without storage the check simply runs again next time.
  }
}
