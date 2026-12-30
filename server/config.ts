import { existsSync } from 'node:fs'
if (existsSync('.env')) process.loadEnvFile('.env')
export const demo = process.env.DEMO !== 'false'
function option(key: string, fallback: number) {
  const n = Number(process.env[key] || fallback)
  if (!Number.isSafeInteger(n) || n < 1) throw Error(key + ' 必须为正整数')
  return n
}
export const off = option('OFF_METERS', 80),
  back = option('BACK_METERS', 40),
  samples = option('SAMPLES', 3)
if (back >= off) throw Error('恢复距离应小于报警距离')
export class Problem extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
export function requireThat(value: unknown, msg: string, status = 400): asserts value {
  if (!value) throw new Problem(msg, status)
}
export function str(v: unknown, label: string, max = 80) {
  requireThat(
    typeof v === 'string' && v.trim() && v.trim().length <= max,
    label + ' 不能为空且最多 ' + max + ' 个字符',
  )
  return v.trim()
}
