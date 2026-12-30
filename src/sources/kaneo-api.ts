/**
 * Minimal Kanban REST client: fetch with the `x-api-key` header, JSON responses validated by zod, a timeout, and bounded
 * retries for rate limits and transient server errors. Node's global fetch is used, so no dependency is added.
 *
 * Kanban limits an API key to 100 requests a minute, and every consumer sharing that key — this Source, the Kanban web
 * panel, a person's browser, a script — spends the same allowance. A spent allowance answers 429 to *any* request, so the
 * client keeps the allowance the server reports (`x-ratelimit-remaining`, `x-ratelimit-reset`) and waits before the
 * request that would spend the last of it, instead of walking into the refusal.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { apiBase } from './kaneo-config.ts'

const TIMEOUT_MS = 30_000
/** Attempts for a transient server or network failure. */
const RETRIES = 3
/** Attempts for a 429: a spent allowance resets on a timer, so waiting is what makes progress. */
const RATE_RETRIES = 6
/** Requests kept in reserve: the last few of an allowance are left to the other consumers of the same key. */
const RESERVE = 3
/** Above this wait budget, surface the failure rather than retrying before the requested deadline. */
const MAX_WAIT_MS = 90_000
export type KaneoFetch = (input: string, init?: RequestInit) => Promise<Response>

/** A Kanban HTTP failure; `status` is the response status when the server answered. 404/403 mean the target is gone for a reply. */
export class KaneoError extends Error {
  constructor(message: string, readonly status?: number) { super(message); this.name = 'KaneoError' }
}

interface RequestOptions { signal?: AbortSignal | undefined; retry?: boolean | undefined }

/** The shape every Kanban list/board answer uses: `data` for the payload and `pagination` for its bounds. */
export const KaneoBoardSchema = z.looseObject({
  data: z.looseObject({
    columns: z.array(z.looseObject({ id: z.string().optional(), slug: z.string(), name: z.string().default(''), tasks: z.array(z.unknown()).default([]) })).default([]),
  }),
  pagination: z.looseObject({ total: z.number().default(0), page: z.number().default(1), totalPages: z.number().default(1) }).default({ total: 0, page: 1, totalPages: 1 }),
})

/** A task as Kanban answers a card creation: the id and number identify it, the column slug says where it landed. */
const CreatedTaskSchema = z.looseObject({ id: z.string().min(1), number: z.number().int().optional(), title: z.string().default(''), status: z.string().default('') })
/** A label as Kanban answers a label creation; the same name answers with the label that already exists. */
const LabelSchema = z.looseObject({ id: z.string().min(1), name: z.string().default('') })
/** A workspace as Kanban answers the workspace list; labels live in a workspace. */
const WorkspaceSchema = z.looseObject({ id: z.string().min(1), name: z.string().default('') })
/** The account behind the API key: its id identifies the post on the board, its role says what it may manage. */
const KaneoUserSchema = z.looseObject({
  id: z.string().min(1), name: z.string().default(''), email: z.string().default(''), role: z.string().default('member'),
})
/** One project: the board's title, the description the charter is published into, and the columns' slugs. */
const KaneoProjectSchema = z.looseObject({
  id: z.string().min(1), name: z.string().default(''), slug: z.string().default(''), description: z.string().default(''),
  icon: z.string().default(''), isPublic: z.boolean().default(false),
  /** The workspace the project lives in; the policy roster reads its members. */
  workspaceId: z.string().default(''),
  columns: z.array(z.looseObject({ slug: z.string().optional(), name: z.string().optional() })).default([]),
})
/** One project as the list answers it: what a picker needs to show a name and store an id. */
const KaneoProjectRefSchema = z.looseObject({
  id: z.string().min(1), name: z.string().default(''), slug: z.string().default(''), workspaceId: z.string().default(''),
})
/** One board column as the workflow endpoints answer it: the cuid identifies it, the slug is what tasks are stored by. */
const KaneoColumnSchema = z.looseObject({
  id: z.string().min(1), name: z.string().default(''), slug: z.string().default(''), isFinal: z.boolean().default(false),
  position: z.number().optional(),
})

const errorText = (text: string, status: number): string => {
  try {
    const value = JSON.parse(text) as { message?: unknown; error?: unknown }
    if (typeof value.message === 'string' && value.message) return `${value.message} (${status})`
    if (typeof value.error === 'string' && value.error) return `${value.error} (${status})`
  } catch { /* Not JSON; keep the status and body below. */ }
  const trimmed = text.trim()
  return trimmed ? `${trimmed.slice(0, 300)} (${status})` : `Kanban answered ${status}`
}
const retryAfter = (headers: Headers, now = Date.now()): number | undefined => {
  const value = headers.get('retry-after')?.trim()
  if (!value) return undefined
  if (/^\d+$/.test(value)) return Number(value) * 1000
  if (!/^[A-Za-z]{3},? /.test(value)) return undefined
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined
}
/** The allowance Kanban reports with every answer: what is left, and when it is restored. */
interface Allowance { remaining?: number; resetAt?: number }
/**
 * Reads the allowance from a response's headers. `x-ratelimit-reset` is an epoch in milliseconds, but a server may report
 * seconds, so a value too small to be milliseconds is read as seconds.
 */
function allowanceOf(headers: Headers): Allowance {
  const remaining = Number(headers.get('x-ratelimit-remaining') ?? NaN)
  const reset = Number(headers.get('x-ratelimit-reset'))
  return {
    ...Number.isFinite(remaining) ? { remaining } : {},
    ...Number.isFinite(reset) && reset > 0 ? { resetAt: reset < 1e12 ? reset * 1000 : reset } : {},
  }
}
/** How long to wait for a 429, from the headers that say so, falling back to a growing wait. */
function waitFor(headers: Headers, allowance: Allowance, attempt: number, now: number): number {
  const reset = (allowance.resetAt ?? 0) - now
  const named = retryAfter(headers, now) ?? (reset > 0 ? reset : undefined)
  return Math.max(50, named ?? 1000 * 2 ** (attempt - 1) * (1 + Math.random()))
}

/** One Kanban server; `request` is the only method that touches the network, so tests substitute `fetch` and the retry clock. */
export class KaneoClient {
  private readonly base: string
  /** What Kanban last said about the key's allowance, so the next request can wait instead of being refused. */
  private allowance: Allowance = {}
  private limitedUntil = 0
  /** The account behind the key, read once: it identifies the post and does not change while the process runs. */
  private account?: z.infer<typeof KaneoUserSchema>
  constructor(private readonly config: { baseUrl: string; apiKey: string }, private readonly fetchImpl: KaneoFetch = (input, init) => fetch(input, init),
    private readonly wait: (ms: number, signal?: AbortSignal) => Promise<void> = (ms, signal) => sleep(ms, undefined, { signal })) {
    this.base = apiBase(config.baseUrl)
  }

  /**
   * Waits while the key's allowance is nearly spent, so the request that would empty it is not sent at all. `RESERVE`
   * requests are left for the other consumers of the same key; a reset that has already passed needs no wait.
   */
  private async throttle(signal?: AbortSignal, failure?: KaneoError): Promise<void> {
    const deadline = () => Math.max(this.limitedUntil,
      (this.allowance.remaining ?? Infinity) <= RESERVE ? this.allowance.resetAt ?? 0 : 0)
    const started = Date.now()
    for (let until = deadline(); until > Date.now(); until = deadline()) {
      if (until - started > MAX_WAIT_MS) throw failure ?? new KaneoError('Kanban cooldown exceeds the retry wait budget', 429)
      await this.wait(Math.max(0, until - Date.now()), signal)
      if (deadline() <= until) return
    }
  }

  /** Retries explicit 429s and transient reads; never repeats an ambiguous write or a malformed success response. */
  async request<T>(schema: z.ZodType<T>, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    let lastLimit: KaneoError | undefined
    for (let attempt = 1; ; attempt += 1) {
      options.signal?.throwIfAborted()
      await this.throttle(options.signal, lastLimit)
      options.signal?.throwIfAborted()
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
      const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal
      let response: Response | undefined
      let text: string
      try {
        response = await this.fetchImpl(`${this.base}${path}`, {
          method, signal,
          headers: { accept: 'application/json', 'x-api-key': this.config.apiKey, ...body === undefined ? {} : { 'content-type': 'application/json' } },
          ...body === undefined ? {} : { body: JSON.stringify(body) },
        })
        text = await response.text()
      } catch (caught) {
        if (options.signal?.aborted) throw caught
        if (response && !response.ok) text = '' // Honor status/headers even if the error body could not be read.
        else {
          if (method !== 'GET' || options.retry === false || attempt >= RETRIES) throw caught
          clearTimeout(timeout)
          await this.wait(500 * attempt, options.signal)
          continue
        }
      } finally { clearTimeout(timeout) }
      options.signal?.throwIfAborted()
      this.allowance = allowanceOf(response.headers)
      if (response.ok) return schema.parse(text ? JSON.parse(text) : undefined)

      const error = new KaneoError(errorText(text, response.status), response.status)
      if (response.status === 429) {
        const now = Date.now()
        const delay = waitFor(response.headers, this.allowance, attempt, now)
        this.limitedUntil = Math.max(this.limitedUntil, now + Math.ceil(delay))
        if (options.retry === false || attempt >= RATE_RETRIES || delay > MAX_WAIT_MS) throw error
        lastLimit = error
        continue
      }
      if (method !== 'GET' || options.retry === false || response.status < 500 || attempt >= RETRIES) throw error
      const delay = retryAfter(response.headers) ?? 500 * attempt
      if (delay > MAX_WAIT_MS) throw error
      await this.wait(delay, options.signal)
    }
  }

  /** Tasks of one board column, newest position first as Kanban returns them. */
  async columnTasks(projectId: string, status: string, limit: number, options: RequestOptions = {}): Promise<unknown[]> {
    const board = await this.request(KaneoBoardSchema, 'GET',
      `/task/tasks/${encodeURIComponent(projectId)}?status=${encodeURIComponent(status)}&limit=${limit}`, undefined, options)
    return board.data.columns.flatMap(column => column.tasks)
  }

  /** Reads the project board once without a column filter; used by setup to check the key and project without touching a column. */
  async board(projectId: string, options: RequestOptions = {}): Promise<void> {
    await this.request(KaneoBoardSchema, 'GET', `/task/tasks/${encodeURIComponent(projectId)}?limit=1`, undefined, options)
  }

  /** One task by id. */
  async task(id: string, options: RequestOptions = {}): Promise<unknown> {
    return this.request(z.unknown(), 'GET', `/task/${encodeURIComponent(id)}`, undefined, options)
  }

  /**
   * One project: its name, its columns and — the project-level charter's home — its description. Every post of the
   * project reads the same record, whichever Host it runs on (RD.md §4.1, §8).
   */
  async project(id: string, options: RequestOptions = {}): Promise<z.infer<typeof KaneoProjectSchema>> {
    return this.request(KaneoProjectSchema, 'GET', `/project/${encodeURIComponent(id)}`, undefined, options)
  }

  /**
   * The projects of one workspace. The panel lists them so a person picks the project instead of typing its id; the
   * list needs the workspace id because the server scopes projects to a workspace.
   */
  async projects(workspaceId: string, options: RequestOptions = {}): Promise<z.infer<typeof KaneoProjectRefSchema>[]> {
    return this.request(z.array(KaneoProjectRefSchema), 'GET',
      `/project?workspaceId=${encodeURIComponent(workspaceId)}`, undefined, options)
  }

  /**
   * Replaces one project. The server validates the whole project, so every field the request carries must be sent —
   * the caller reads the project first and sends it back with the field it changes (the charter publishes into
   * `description`).
   */
  async updateProject(id: string, body: { name: string, slug: string, icon: string, isPublic: boolean, description: string },
    options: RequestOptions = {}): Promise<void> {
    await this.request(z.unknown(), 'PUT', `/project/${encodeURIComponent(id)}`, body, options)
  }

  /** The columns of one project's board, in board order; the value stream the team works in. */
  async columns(projectId: string, options: RequestOptions = {}): Promise<z.infer<typeof KaneoColumnSchema>[]> {
    return this.request(z.array(KaneoColumnSchema), 'GET', `/column/${encodeURIComponent(projectId)}`, undefined, options)
  }

  /** Adds a column to the end of a project's board: the flow grows by the PM confirming what the retrospective found. */
  async createColumn(projectId: string, body: { name: string, icon?: string, color?: string, isFinal?: boolean },
    options: RequestOptions = {}): Promise<z.infer<typeof KaneoColumnSchema>> {
    return this.request(KaneoColumnSchema, 'POST', `/column/${encodeURIComponent(projectId)}`, body, options)
  }

  /** The comments of one task, oldest first as Kanban returns them. */
  async comments(taskId: string, options: RequestOptions = {}): Promise<unknown[]> {
    const value = await this.request(z.array(z.unknown()), 'GET', `/comment/${encodeURIComponent(taskId)}`, undefined, options)
    return value
  }

  /** Posts a comment on a task. */
  async comment(taskId: string, content: string, options: RequestOptions = {}): Promise<void> {
    await this.request(z.unknown(), 'POST', `/comment/${encodeURIComponent(taskId)}`, { content }, options)
  }

  /** Moves a task to another column of its project. */
  async move(id: string, status: string, options: RequestOptions = {}): Promise<void> {
    await this.request(z.unknown(), 'PUT', `/task/status/${encodeURIComponent(id)}`, { status }, options)
  }

  /**
   * Creates a card in a project. `status` is the slug of the column it lands in; no assignee is written, so the card
   * waits in the pool until a person assigns it. Kanban requires `priority`, so the caller always names one.
   */
  async createTask(projectId: string, body: { title: string; description?: string; status?: string; priority?: string },
    options: RequestOptions = {}): Promise<z.infer<typeof CreatedTaskSchema>> {
    return this.request(CreatedTaskSchema, 'POST', `/task/${encodeURIComponent(projectId)}`, body, options)
  }

  /** Creates a label in a workspace; the same name answers with the label that already exists. */
  async createLabel(name: string, color: string, workspaceId: string, options: RequestOptions = {}): Promise<z.infer<typeof LabelSchema>> {
    return this.request(LabelSchema, 'POST', '/label', { name, color, workspaceId }, options)
  }

  /** Attaches a label to a card, so the board shows where the card came from. */
  async attachLabel(labelId: string, taskId: string, options: RequestOptions = {}): Promise<void> {
    await this.request(z.unknown(), 'PUT', `/label/${encodeURIComponent(labelId)}/task`, { taskId }, options)
  }

  /** The workspaces the API key can read; labels belong to one of them. */
  async workspaces(options: RequestOptions = {}): Promise<z.infer<typeof WorkspaceSchema>[]> {
    return this.request(z.array(WorkspaceSchema), 'GET', '/workspace', undefined, options)
  }

  /** The account behind the API key; its role (`admin` or `member`) says whether it may manage the board's flow. Read once and reused: it does not change while the process runs. */
  async me(options: RequestOptions = {}): Promise<z.infer<typeof KaneoUserSchema>> {
    this.account ??= await this.request(KaneoUserSchema, 'GET', '/user/me', undefined, options)
    return this.account
  }

  /** The members of a workspace: their ids are the board's assignees, their e-mails the friendly account a post names. */
  async workspaceMembers(workspaceId: string, options: RequestOptions = {}): Promise<z.infer<typeof KaneoUserSchema>[]> {
    return this.request(z.array(KaneoUserSchema), 'GET', `/workspace/${encodeURIComponent(workspaceId)}/members`, undefined, options)
  }
}
