import { hitRate } from './figures'
import { STRINGS, type Lang } from './i18n'
import { cells, modelName, tokens } from './text'

/**
 * Dollars and tokens. `input` is what the cache did not hold, `cacheWrite` the part of it
 * written there, and `cacheRead` what it held: ↑ and ↓ are `input` and `output`, as on the end line.
 */
export type Spent = { usd: number; input: number; output: number; cacheRead: number; cacheWrite: number }
/** What was spent, by model id. */
export type Bag = Record<string, Spent>
/** A day's, by the project's folder. */
export type Day = Record<string, Bag>

/** Days kept; also the most `/gauge-history` shows. */
export const HISTORY_DAYS = 90
const SHOWN_DAYS = 7
const SHOWN_ROWS = 8
const BAR = 10

const PREFIX = 'day:'
const NONE: Spent = { usd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

const plus = (a: Spent, b: Spent): Spent => ({
  usd: a.usd + b.usd,
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
})
const sum = (all: Iterable<Spent>): Spent => [...all].reduce(plus, NONE)

export const isEmpty = (bag: Bag): boolean => Object.keys(bag).length === 0

export function addBags(a: Bag, b: Bag): Bag {
  const all = new Map(Object.entries(a))
  for (const [model, x] of Object.entries(b)) all.set(model, plus(all.get(model) ?? NONE, x))
  return Object.fromEntries(all)
}

export const addToDay = (day: Day, project: string, bag: Bag): Day =>
  Object.fromEntries([...Object.entries(day), [project, addBags(Object.hasOwn(day, project) ? day[project]! : {}, bag)]])

/** The local calendar day `ago` days before the one `now` is in, as "2026-12-30". */
export function dayOf(now: number, ago = 0): string {
  const at = new Date(now)
  // Noon, so no clock change moves it to another day.
  const d = new Date(at.getFullYear(), at.getMonth(), at.getDate() - ago, 12)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export const keyOf = (day: string): string => PREFIX + day
/** The day a stored key is of; undefined for the store's other keys. */
export const dayIn = (key: string): string | undefined => (key.startsWith(PREFIX) ? key.slice(PREFIX.length) : undefined)

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/** A stored day, whatever is in the store. */
export function readDay(v: unknown): Day {
  if (!isObject(v)) return {}
  return Object.fromEntries(
    Object.entries(v).filter((x): x is [string, Record<string, unknown>] => isObject(x[1])).map(([project, bag]) => [
      project,
      Object.fromEntries(
        Object.entries(bag).filter((x): x is [string, Record<string, unknown>] => isObject(x[1])).map(([model, x]) => [
          model,
          { usd: count(x.usd), input: count(x.input), output: count(x.output), cacheRead: count(x.cacheRead), cacheWrite: count(x.cacheWrite) },
        ]),
      ),
    ]),
  )
}

/** What `/gauge-history` asks for: a number of days, `clear`, or undefined for neither. */
export function readHistoryArg(arg: string): number | 'clear' | undefined {
  const a = arg.trim().toLowerCase()
  if (a === '') return SHOWN_DAYS
  if (a === 'clear') return 'clear'
  const n = /^\d+$/.test(a) ? Number(a) : 0
  return n > 0 ? Math.min(n, HISTORY_DAYS) : undefined
}

const partsOf = (path: string): string[] => path.split(/[\\/]+/).filter(Boolean)

/** Each folder's name, with its parent's where two share one. */
export function projectNames(paths: readonly string[]): Map<string, string> {
  const last = (p: string, n: number) => partsOf(p).slice(-n).join('/') || p
  const names = paths.map(p => last(p, 1))
  return new Map(paths.map((p, i) => [p, names.filter(x => x === names[i]).length > 1 ? last(p, 2) : names[i]!]))
}

const money = (usd: number): string => (usd > 0 && usd < 0.005 ? '<$0.01' : `$${usd.toFixed(2)}`)
const used = (x: Spent): string => `↑in ${tokens(x.input)} ↓out ${tokens(x.output)}`

const freshOf = (x: Spent): number => Math.max(0, x.input - x.cacheWrite)
/** The share of all input that came from the cache, as the session line has it. */
const hitOf = (x: Spent): number | undefined => hitRate({ fresh: freshOf(x), cacheRead: x.cacheRead, cacheWrite: x.cacheWrite })

/** Rows as columns; those in `right` are set right. */
function table(rows: readonly (readonly string[])[], right: readonly number[]): string[] {
  const widths = (rows[0] ?? []).map((_, i) => Math.max(...rows.map(r => cells(r[i] ?? ''))))
  return rows.map(r =>
    r
      .map((text, i) => {
        const space = ' '.repeat((widths[i] ?? 0) - cells(text))
        return right.includes(i) ? space + text : text + space
      })
      .join('  ')
      .trimEnd(),
  )
}

/**
 * The `/gauge-history` report on the last `span` days: `days` has those with any use,
 * `since` is the first day on record.
 */
export function historyText(days: ReadonlyMap<string, Day>, span: number, now: number, since: string | undefined, lang: Lang): string {
  const S = STRINGS[lang]
  const H = S.history
  const today = dayOf(now)
  const perDay: { day: string; spent: Spent }[] = []
  const projects = new Map<string, Spent>()
  const models = new Map<string, Spent>()
  for (let ago = span - 1; ago >= 0; ago--) {
    const day = dayOf(now, ago)
    const bags = Object.entries(days.get(day) ?? {})
    for (const [project, bag] of bags) {
      projects.set(project, plus(projects.get(project) ?? NONE, sum(Object.values(bag))))
      for (const [id, x] of Object.entries(bag)) {
        const model = modelName(id)
        models.set(model, plus(models.get(model) ?? NONE, x))
      }
    }
    if (bags.length > 0) perDay.push({ day, spent: sum(bags.flatMap(([, bag]) => Object.values(bag))) })
  }
  if (perDay.length === 0) return H.none

  const total = sum(perDay.map(x => x.spent))
  const most = Math.max(...perDay.map(x => x.spent.usd))
  const hit = hitOf(total)
  const hits = (x: Spent) => {
    const p = hitOf(x)
    return p === undefined ? '' : S.cacheHit(p)
  }
  const line = (x: Spent) => `${money(x.usd)} · ${used(x)}`
  const dayRows = perDay.map(({ day, spent }) => {
    const share = most > 0 ? spent.usd / most : 0
    const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
    const weekday = S.details.days[new Date(y, m - 1, d, 12).getDay()] ?? ''
    const bar = '■'.repeat(share > 0 ? Math.max(1, Math.round(share * BAR)) : 0)
    return [day.slice(5), day === today ? H.today : weekday, bar, money(spent.usd), used(spent), hits(spent)]
  })
  const ranked = (all: ReadonlyMap<string, Spent>, nameOf: (key: string) => string): string[] => {
    const rows = [...all].sort(([, a], [, b]) => b.usd - a.usd || b.output - a.output)
    const rest = rows.length > SHOWN_ROWS ? rows.slice(SHOWN_ROWS - 1) : []
    const shown = rows.slice(0, rows.length - rest.length).map(([key, x]) => ({ name: nameOf(key), x }))
    if (rest.length > 0) shown.push({ name: H.others(rest.length), x: sum(rest.map(([, x]) => x)) })
    const share = (x: Spent) => (total.usd > 0 ? `${Math.round((x.usd / total.usd) * 100)}%` : '')
    return table(shown.map(({ name, x }) => [name, money(x.usd), share(x), used(x), hits(x)]), [1, 2])
  }
  const names = projectNames([...projects.keys()])
  const block = (title: string, rows: string[]) => ['', `**${title}**`, '```', ...rows, '```']
  const isPartial = since !== undefined && since > dayOf(now, span - 1)
  return [
    H.title,
    '',
    `- **${H.today}**${S.details.colon}${line(perDay.at(-1)?.day === today ? perDay.at(-1)!.spent : NONE)}`,
    ...(span > 1 ? [`- **${H.lastDays(span)}**${S.details.colon}${line(total)}${isPartial ? H.since(since) : ''}`] : []),
    ...(hit === undefined
      ? []
      : [`- **${S.details.hit}**${S.details.colon}${H.cache(hit, tokens(total.cacheRead), tokens(total.cacheWrite), tokens(freshOf(total)))}`]),
    ...block(H.byDay, table(dayRows, [3])),
    ...block(H.byProject, ranked(projects, p => names.get(p) ?? p)),
    ...block(H.byModel, ranked(models, m => m)),
    '',
    H.note(HISTORY_DAYS),
  ].join('\n')
}
