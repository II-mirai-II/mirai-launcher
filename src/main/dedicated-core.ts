/** Edição de arquivos de configuração do servidor dedicado (funções puras). */

/** Define/atualiza chaves em um server.properties preservando comentários e a ordem existente. */
export function upsertProperties(text: string, values: Record<string, string>): string {
  const pending = new Map(Object.entries(values))
  const lines = text.length > 0 ? text.split(/\r?\n/) : []
  const out = lines.map((line) => {
    const match = /^\s*([^#=\s][^=]*?)\s*=/.exec(line)
    if (match && pending.has(match[1])) {
      const value = pending.get(match[1])!
      pending.delete(match[1])
      return `${match[1]}=${value}`
    }
    return line
  })
  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  for (const [key, value] of pending) out.push(`${key}=${value}`)
  return `${out.join('\n')}\n`
}

/** Garante exatamente uma linha -javaagent do authlib-injector em user_jvm_args.txt. */
export function upsertJavaAgent(text: string, agentLine: string): string {
  const lines = text.split(/\r?\n/).filter((l) => !/^\s*-javaagent:authlib-injector/i.test(l))
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  lines.push(agentLine)
  return `${lines.join('\n')}\n`
}
