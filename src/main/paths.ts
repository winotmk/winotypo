import path from 'node:path'

export function portableDataLocation(programDirectory: string, override?: string) {
  const dataPath = override || './data'
  return { dataPath, dataDirectory: path.resolve(programDirectory, dataPath) }
}
