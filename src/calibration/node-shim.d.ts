// Minimal Node typings for the offline calibration CLI; the app does not depend on @types/node.
declare module 'node:fs' {
  export function readFileSync(path: string | URL, encoding: 'utf8'): string
  export function existsSync(path: string | URL): boolean
}
declare const process: {
  argv: string[]
  exitCode?: number
  stdout: { write(text: string): void }
  stderr: { write(text: string): void }
}
