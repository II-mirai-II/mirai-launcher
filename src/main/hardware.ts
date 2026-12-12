import { execFile } from 'node:child_process'
import { cpus, totalmem } from 'node:os'
import { promisify } from 'node:util'
import { isVirtualAdapter, vendorOf, type GpuInfo, type HardwareInfo, type HardwareVerdict } from '@shared/graphics'

const run = promisify(execFile)

/**
 * Placas de vídeo no Windows. O WMI (Win32_VideoController) lista só os adaptadores presentes, mas corta a
 * VRAM em 4 GB (campo de 32 bits); o valor real fica no registro do driver (HardwareInformation.qwMemorySize).
 * Adaptadores fora do barramento PCI (Parsec, área de trabalho remota, monitores virtuais) não contam.
 */
const WINDOWS_GPU_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$a = @(Get-CimInstance Win32_VideoController | ForEach-Object { [pscustomobject]@{ n=$_.Name; ram=$_.AdapterRAM; pnp=$_.PNPDeviceID; err=$_.ConfigManagerErrorCode } })
$r = @(Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' | ForEach-Object {
  $p = Get-ItemProperty $_.PSPath
  if ($p.DriverDesc) { [pscustomobject]@{ d=$p.DriverDesc; q=$p.'HardwareInformation.qwMemorySize'; m=$p.'HardwareInformation.MemorySize'; dev=$p.MatchingDeviceId } }
})
@{ a=$a; r=$r } | ConvertTo-Json -Compress -Depth 4
`

interface WinAdapter {
  n?: string
  ram?: number | null
  pnp?: string | null
  err?: number | null
}
interface WinDriver {
  d?: string
  q?: number | null
  m?: number | number[] | null
  dev?: string | null
}

const asArray = <T>(v: T | T[] | null | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : [])

/** REG_DWORD vira número; REG_BINARY vira lista de bytes (little-endian). */
function regBytes(v: number | number[] | null | undefined): number {
  if (typeof v === 'number') return v
  if (Array.isArray(v)) return v.slice(0, 8).reduce((acc, b, i) => acc + b * 2 ** (8 * i), 0)
  return 0
}

/** Converte a saída do script do PowerShell em placas. Exportado para teste. */
export function parseWindowsGpus(json: string): GpuInfo[] {
  const data = JSON.parse(json) as { a?: WinAdapter | WinAdapter[]; r?: WinDriver | WinDriver[] }
  const drivers = asArray(data.r)
  const out: GpuInfo[] = []
  for (const a of asArray(data.a)) {
    const name = (a.n ?? '').trim()
    const pnp = (a.pnp ?? '').toLowerCase()
    if (!name || !pnp.startsWith('pci\\') || (a.err ?? 0) !== 0 || isVirtualAdapter(name)) continue
    const driver =
      drivers.find((d) => d.dev && pnp.startsWith(d.dev.toLowerCase()) && d.d?.trim() === name) ??
      drivers.find((d) => d.dev && pnp.startsWith(d.dev.toLowerCase())) ??
      drivers.find((d) => d.d?.trim() === name)
    const bytes = Math.max(regBytes(driver?.q), regBytes(driver?.m), a.ram ?? 0)
    out.push({ name, vendor: vendorOf(name), vramMb: bytes > 0 ? Math.round(bytes / 1048576) : null })
  }
  return out
}

async function windowsGpus(): Promise<GpuInfo[]> {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WINDOWS_GPU_SCRIPT], {
    windowsHide: true,
    timeout: 20_000,
    maxBuffer: 1024 * 1024
  })
  return parseWindowsGpus(stdout.trim() || '{}')
}

async function linuxGpus(): Promise<GpuInfo[]> {
  const { stdout } = await run('lspci', ['-mm'], { timeout: 10_000 })
  return stdout
    .split('\n')
    .map((line) => line.match(/^\S+\s+"(VGA compatible controller|3D controller|Display controller)"\s+"([^"]*)"\s+"([^"]*)"/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => {
      const name = `${m[2]} ${m[3]}`.replace(/\s+/g, ' ').trim()
      return { name, vendor: vendorOf(name), vramMb: null }
    })
    .filter((g) => !isVirtualAdapter(g.name))
}

async function macGpus(): Promise<GpuInfo[]> {
  const { stdout } = await run('system_profiler', ['SPDisplaysDataType', '-json'], { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 })
  const items = (JSON.parse(stdout) as { SPDisplaysDataType?: Array<{ sppci_model?: string; spdisplays_vram?: string }> }).SPDisplaysDataType ?? []
  return items
    .filter((i) => i.sppci_model)
    .map((i) => {
      const name = i.sppci_model!
      const vram = i.spdisplays_vram?.match(/(\d+)\s*(GB|MB)/i)
      return { name, vendor: vendorOf(name), vramMb: vram ? Number(vram[1]) * (vram[2].toUpperCase() === 'GB' ? 1024 : 1) : null }
    })
}

let cached: Promise<HardwareInfo> | null = null

/** Lê o hardware uma vez por sessão do launcher (a consulta ao Windows leva 1 a 2 segundos). */
export function detectHardware(): Promise<HardwareInfo> {
  cached ??= (async () => {
    let gpus: GpuInfo[] = []
    try {
      if (process.platform === 'win32') gpus = await windowsGpus()
      else if (process.platform === 'linux') gpus = await linuxGpus()
      else if (process.platform === 'darwin') gpus = await macGpus()
    } catch (err) {
      console.error('Não consegui ler a placa de vídeo:', err)
    }
    const cpu = cpus()
    return { gpus, ramMb: Math.round(totalmem() / 1048576), threads: cpu.length, cpu: cpu[0]?.model.trim() ?? '' }
  })()
  return cached
}

const GPU_PREF_KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences'

/**
 * Notebook com vídeo integrado + dedicado: o Windows costuma abrir o Java na placa integrada, e aí o
 * jogo roda com a placa fraca mesmo a detecção tendo escolhido pela forte. Marca o java.exe do jogo como
 * "Alto desempenho" (o mesmo que Configurações > Sistema > Tela > Gráficos). Se já houver uma escolha
 * para esse executável, ela é do jogador e fica como está.
 */
export async function preferDedicatedGpu(javaExe: string, verdict: HardwareVerdict): Promise<'set' | 'kept' | 'skip'> {
  if (process.platform !== 'win32' || !verdict.hybrid || verdict.gpu?.integrated !== false) return 'skip'
  try {
    await run('reg', ['query', GPU_PREF_KEY, '/v', javaExe], { windowsHide: true, timeout: 10_000 })
    return 'kept'
  } catch {
    // não existe: grava
  }
  try {
    await run('reg', ['add', GPU_PREF_KEY, '/v', javaExe, '/t', 'REG_SZ', '/d', 'GpuPreference=2;', '/f'], { windowsHide: true, timeout: 10_000 })
    return 'set'
  } catch {
    return 'skip'
  }
}
