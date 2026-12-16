/**
 * Medição rápida da placa de vídeo para quando o modelo não está na tabela do launcher: desenha um shader de
 * fragmento pesado (WebGL2, fora da tela, 1280×720) e conta quantos quadros a placa termina por segundo.
 * O Chromium desenha pelo DirectX (ANGLE) no Windows, não pelo OpenGL do Minecraft: serve para saber a ordem de
 * grandeza da placa, não o FPS do jogo. A conversão para a escala da tabela (GTX 1060 = 100) foi calibrada
 * numa GTX 1660 (nota 112 na tabela).
 */

const VERTEX = `#version 300 es
void main() {
  // Triângulo que cobre a tela inteira.
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform float u_seed;
out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(1280.0, 720.0);
  vec3 acc = vec3(0.0);
  vec2 p = uv * 3.0 + u_seed;
  for (int i = 0; i < 48; i++) {
    p = vec2(p.x * p.x - p.y * p.y, 2.0 * p.x * p.y) * 0.5 + uv + float(i) * 0.013;
    acc += vec3(sin(p.x * 3.1 + float(i)), cos(p.y * 2.7), sin(dot(p, p)) ) * 0.02;
    p = fract(p) - 0.5;
  }
  color = vec4(acc, 1.0);
}`

/** Quadros por segundo em 1280×720 -> nota (GTX 1660 mediu FRAMES_1660 e vale 112 na tabela). */
export const FRAMES_1660 = 3010
export const SCORE_1660 = 112

export function framesToScore(framesPerSecond: number): number {
  return Math.round((framesPerSecond / FRAMES_1660) * SCORE_1660)
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
}

/** Quadros por segundo da placa no shader de teste (null = WebGL2 indisponível). Leva ~4 s. */
export async function measureFrames(durationMs = 3000): Promise<number | null> {
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
  if (!gl) return null
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX)
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
  if (!vs || !fs) return null
  const program = gl.createProgram()
  if (!program) return null
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.viewport(0, 0, 1280, 720)
  const seed = gl.getUniformLocation(program, 'u_seed')
  const pixel = new Uint8Array(4)
  let n = 0
  const draw = (count: number): void => {
    for (let i = 0; i < count; i++) {
      gl.uniform1f(seed, (n++ % 97) * 0.01)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    // Ler um pixel obriga a placa a terminar tudo o que foi pedido: é o que permite cronometrar.
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
  }

  try {
    // Aquecimento: compila de verdade, sobe o clock da placa.
    for (let i = 0; i < 5; i++) {
      draw(10)
      await tick()
    }
    let batch = 10
    let frames = 0
    let elapsed = 0
    while (elapsed < durationMs) {
      const t0 = performance.now()
      draw(batch)
      const dt = performance.now() - t0
      frames += batch
      elapsed += dt
      // Lotes de ~40 ms: o bastante para medir, pouco para travar a tela.
      if (dt < 20) batch = Math.min(2000, batch * 2)
      else if (dt > 80) batch = Math.max(1, Math.floor(batch / 2))
      await tick()
    }
    return elapsed > 0 ? (frames / elapsed) * 1000 : null
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

export async function benchmarkGpu(): Promise<number | null> {
  const fps = await measureFrames()
  return fps === null ? null : framesToScore(fps)
}
