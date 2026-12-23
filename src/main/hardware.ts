import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { cpus, totalmem } from 'node:os'
import { promisify } from 'node:util'
import { isVirtualAdapter, vendorOf, type DisplayInfo, type GpuInfo, type HardwareInfo, type HardwareVerdict } from '@shared/graphics'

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
$b = @(Get-CimInstance Win32_Battery).Count
@{ a=$a; r=$r; b=$b } | ConvertTo-Json -Compress -Depth 4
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

/** Quantas baterias o script achou (0 = desktop). Exportado para teste. */
export function parseWindowsBattery(json: string): boolean {
  const data = JSON.parse(json) as { b?: number | null }
  return typeof data.b === 'number' && data.b > 0
}

async function windowsHardware(): Promise<{ gpus: GpuInfo[]; battery: boolean }> {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WINDOWS_GPU_SCRIPT], {
    windowsHide: true,
    timeout: 20_000,
    maxBuffer: 1024 * 1024
  })
  const json = stdout.trim() || '{}'
  return { gpus: parseWindowsGpus(json), battery: parseWindowsBattery(json) }
}

async function linuxBattery(): Promise<boolean> {
  const list = await readdir('/sys/class/power_supply').catch(() => [] as string[])
  return list.some((n) => /^BAT/i.test(n))
}

async function macBattery(): Promise<boolean> {
  try {
    const { stdout } = await run('pmset', ['-g', 'batt'], { timeout: 5000 })
    return /InternalBattery/i.test(stdout)
  } catch {
    return false
  }
}

/** Monitor principal em pixels físicos (o tamanho do Electron vem em pixels lógicos, sem a escala do Windows). */
export async function primaryDisplay(): Promise<DisplayInfo | null> {
  try {
    const { screen } = await import('electron')
    const d = screen.getPrimaryDisplay()
    const width = Math.round(d.size.width * d.scaleFactor)
    const height = Math.round(d.size.height * d.scaleFactor)
    return width > 0 && height > 0 ? { width, height, refreshHz: Math.round(d.displayFrequency || 60) } : null
  } catch {
    return null
  }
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

/**
 * Lê o hardware uma vez por sessão do launcher (a consulta ao Windows leva 1 a 2 segundos). O monitor é lido
 * a cada chamada: o jogador pode trocar de monitor com o launcher aberto. A medição da placa vem do config.
 */
export async function detectHardware(benchmark?: HardwareInfo['benchmark']): Promise<HardwareInfo> {
  cached ??= (async () => {
    let gpus: GpuInfo[] = []
    let battery = false
    try {
      if (process.platform === 'win32') ({ gpus, battery } = await windowsHardware())
      else if (process.platform === 'linux') [gpus, battery] = await Promise.all([linuxGpus(), linuxBattery()])
      else if (process.platform === 'darwin') [gpus, battery] = await Promise.all([macGpus(), macBattery()])
    } catch (err) {
      console.error('Não consegui ler a placa de vídeo:', err)
    }
    const cpu = cpus()
    return { gpus, battery, ramMb: Math.round(totalmem() / 1048576), threads: cpu.length, cpu: cpu[0]?.model.trim() ?? '' }
  })()
  return { ...(await cached), display: await primaryDisplay(), benchmark: benchmark ?? null }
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
