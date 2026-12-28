/**
 * Lê e troca uma chave num TOML sem mexer no resto do arquivo (comentários, ordem, recuo). Cobre o que os mods gravam:
 * tabelas "[a.b.c]" e valores simples numa linha só. O caminho é "a.b.c.chave"; sem ponto, é uma chave da raiz.
 * Os valores entram e saem como estão no arquivo: texto com aspas, número e booleano sem.
 */

const HEADER = /^(\s*)\[([^[\]]+)\]\s*(#.*)?$/

interface Place {
  /** Linha do cabeçalho da tabela: -1 = raiz do arquivo; null = a tabela não existe. */
  table: number | null
  /** Linha da chave; null = a chave não existe. */
  key: number | null
}

function split(path: string): { table: string; name: string } {
  const dot = path.lastIndexOf('.')
  return dot < 0 ? { table: '', name: path } : { table: path.slice(0, dot), name: path.slice(dot + 1) }
}

function find(lines: string[], path: string): Place {
  const { table, name } = split(path)
  let at: number | null = table === '' ? -1 : null
  let current = ''
  for (let i = 0; i < lines.length; i++) {
    const header = HEADER.exec(lines[i])
    if (header) {
      current = header[2].replace(/\s+/g, '')
      if (current === table) at = i
    } else if (current === table) {
      const eq = lines[i].indexOf('=')
      if (eq > 0 && lines[i].slice(0, eq).trim() === name) return { table: at, key: i }
    }
  }
  return { table: at, key: null }
}

/** Valor como está no arquivo ("\"MEDIUM\"", "256", "true"), ou null se a chave não existe. */
export function readToml(text: string, path: string): string | null {
  const lines = text.split(/\r?\n/)
  const { key } = find(lines, path)
  if (key === null) return null
  const raw = lines[key].slice(lines[key].indexOf('=') + 1).trim()
  return /^("(?:[^"\\]|\\.)*"|'[^']*')/.exec(raw)?.[0] ?? raw.replace(/\s+#.*$/, '')
}

/** Troca o valor; chave ou tabela que faltam são criadas. */
export function setToml(text: string, path: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const { table, name } = split(path)
  const place = find(lines, path)
  if (place.key !== null) {
    const line = lines[place.key]
    lines[place.key] = `${line.slice(0, line.indexOf('=') + 1)} ${value}`
  } else if (place.table === -1) {
    lines.unshift(`${name} = ${value}`)
  } else if (place.table !== null) {
    lines.splice(place.table + 1, 0, `${HEADER.exec(lines[place.table])![1]}\t${name} = ${value}`)
  } else {
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
    lines.push(...(lines.length ? [''] : []), `[${table}]`, `\t${name} = ${value}`, '')
  }
  return lines.join(eol)
}

/** Como um valor vai para o arquivo: texto entre aspas; número e booleano, puros. */
export const tomlValue = (v: string | number | boolean): string => (typeof v === 'string' ? JSON.stringify(v) : String(v))
