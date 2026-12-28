const GIB = 1024 ** 3

/** A partir daqui sobra memória para o ZGC. O PC de "16 GB" informa um pouco menos que isso. */
const ZGC_MIN_RAM = 15 * GIB
/** O ZGC limpa em paralelo ao jogo, em threads próprias: com poucas, ele disputaria o processador com o jogo. */
const ZGC_MIN_THREADS = 8
/** Com 4 GB, o ZGC não tem folga sobre os 2,8 GB que o modpack guarda: limpou 6 vezes mais e fez o jogo esperar 12 vezes. */
const ZGC_MIN_HEAP_MB = 5120
/** Onde o ZGC tenta ficar. Menos que isto e ele limpa sem parar (com 3,3 GB, o 1% mais lento caiu de 10 a 20%). */
const ZGC_MIN_SOFT_MB = 3712
/** Segundos sem uso até devolver memória ao Windows. O padrão do Java é 300. */
const ZGC_RETURN_AFTER_S = 20
/** Antes do Java 21, o ZGC não separa os objetos novos dos antigos e gasta bem mais processador. */
const ZGC_MIN_JAVA = 21
/** Windows 10 1803. Num mais antigo, o Java recusa o ZGC e o jogo nem abre. */
const ZGC_MIN_WINDOWS = 17134

/** Os mesmos do launcher oficial (e o padrão do @xmcl/core). */
const G1 = [
  '-XX:+UnlockExperimentalVMOptions',
  '-XX:+UseG1GC',
  '-XX:G1NewSizePercent=20',
  '-XX:G1ReservePercent=20',
  '-XX:MaxGCPauseMillis=50',
  '-XX:G1HeapRegionSize=32M'
]

export interface JvmMachine {
  /** RAM total do PC, em bytes. */
  ramBytes: number
  threads: number
  /** Memória máxima do jogo, em MB. */
  heapMb: number
  javaMajor: number
  /** Versão do sistema, como em os.release(): "10.0.22631". */
  osRelease: string
}

/**
 * Argumentos do coletor de lixo do Java.
 *
 * O G1 para o jogo inteiro enquanto limpa a memória, e cada parada é um engasgo. O ZGC limpa com o jogo rodando.
 * Medido em 24/12/2026 (Ryzen 5 3600, GTX 1660, Complementary no Médio, voo na chuva): o pior quadro foi de uns 70 para
 * 35 a 49 ms, e o 0,1% mais lento, de 15 para 28 a 35 FPS. A média não muda.
 * Repetido em 28/12/2026, na base do mirai ligada a um servidor, com o horizonte (duas vezes cada, alternando): a média
 * empatou de novo (124 no ZGC, 127 no G1), e os piores quadros foram de 21 a 31 ms no ZGC e de 36 a 63 ms no G1.
 *
 * O preço é memória. O SoftMaxHeapSize pede ao ZGC para ficar em 60% do limite enquanto der, mas carregar o jogo passa
 * disso e enche os 6 GB, que só voltavam ao Windows depois de 5 minutos: num PC de 16 GB, sobravam de 0,3 a 1,3 GB. Com
 * o ZUncommitDelay em 20 s, sobram 2,8 GB, quase como no G1, com a mesma fluidez (27/12/2026, pack 2.3.0). O pico do
 * carregamento continua, e por isso PC com menos de 16 GB segue no G1. Outros ajustes do G1 não mudaram nada.
 */
export function gcArgs({ ramBytes, threads, heapMb, javaMajor, osRelease }: JvmMachine): string[] {
  const zgc =
    ramBytes >= ZGC_MIN_RAM &&
    threads >= ZGC_MIN_THREADS &&
    heapMb >= ZGC_MIN_HEAP_MB &&
    javaMajor >= ZGC_MIN_JAVA &&
    Number(osRelease.split('.')[2] ?? 0) >= ZGC_MIN_WINDOWS
  if (!zgc) return G1
  return [
    '-XX:+UseZGC',
    // Do Java 24 em diante só existe o modo com gerações, e a opção gera um aviso.
    ...(javaMajor < 24 ? ['-XX:+ZGenerational'] : []),
    `-XX:SoftMaxHeapSize=${Math.max(ZGC_MIN_SOFT_MB, Math.round((heapMb * 0.6) / 128) * 128)}M`,
    `-XX:ZUncommitDelay=${ZGC_RETURN_AFTER_S}`
  ]
}

/**
 * Contorna uma falha do compilador do Java (JDK-8374307), que existe no 21 e no 25.
 *
 * O Java compila o jogo apostando no que costuma acontecer e recompila quando erra. Depois de 201 recompilações, um
 * método deixa de se corrigir: a cada aposta errada, ele volta ao modo lento. Com uns 230 mods, isso apareceu nos
 * primeiros minutos das quatro sessões gravadas, num método diferente a cada vez (esteiras do Create, criaturas,
 * chuva): de 25 a 1.460 vezes por segundo. Com o limite maior, sumiu, e o compilador não trabalhou mais por isso.
 *
 * O ganho é pequeno: a média de FPS não muda, e o 1% mais lento foi de 58 para 60. Numa sessão de 12 minutos, a falha
 * já tinha passado sozinha (25/12/2026).
 *
 * A correção entrou no código do Java em 03/12/2026. Quando chegar ao Java 21, isto pode sair.
 */
const RECOMPILE = ['-XX:PerMethodRecompilationCutoff=10000', '-XX:PerBytecodeRecompilationCutoff=10000']

/** Todos os argumentos do Java que o launcher acrescenta por conta própria. */
export function jvmArgs(machine: JvmMachine): string[] {
  return [...gcArgs(machine), ...RECOMPILE]
}
