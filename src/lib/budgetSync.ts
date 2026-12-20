import type { BudgetData } from './models'

export type SaveStatus = 'idle' | 'local' | 'synced' | 'failed' | 'conflict' | 'unsaved'
type Version = string | null
export type Draft = { data: BudgetData; base: Version; pending: boolean }
type Cloud = {
  watch: (receive: (json: Version) => void, fail: () => void) => () => void
  write: (base: Version, json: string) => Promise<void>
}

export class BudgetConflict extends Error {}

// Use the exact stored JSON as a revision, including documents from older clients.
// This check must run inside every Firestore transaction attempt.
export function checkVersion(actual: Version, base: Version, next: string) {
  if (actual !== base && actual !== next) throw new BudgetConflict()
}

export class BudgetSync {
  private timer?: ReturnType<typeof setTimeout>
  private writing?: Promise<void>
  private unsubscribe?: () => void
  private generation = 0
  private closed = false
  private draft: Draft
  private cloud?: Cloud
  private cache: (draft: Draft) => void
  private show: (data: BudgetData, status: SaveStatus) => void

  constructor(draft: Draft, cloud: Cloud | undefined, cache: (draft: Draft) => void,
              show: (data: BudgetData, status: SaveStatus) => void) {
    this.draft = draft
    this.cloud = cloud
    this.cache = cache
    this.show = show
  }

  private publish(status: SaveStatus) {
    try { this.cache(this.draft) } catch {
      if (status !== 'synced' && status !== 'conflict') status = 'unsaved'
    }
    this.show(this.draft.data, status)
  }

  private stopWatching() {
    this.generation++
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }

  start(useCloud = false) {
    if (this.closed || this.writing) return
    if (!this.cloud) {
      if (this.draft.data.savedAt) this.publish('local')
      else this.show(this.draft.data, 'idle')
      return
    }
    if (this.draft.pending && !useCloud) {
      this.publish('local')
      void this.flush()
      return
    }
    this.stopWatching()
    const generation = this.generation
    const active = () => generation === this.generation
    const fail = () => {
      if (active()) this.show(this.draft.data, this.draft.pending ? 'conflict' : 'failed')
    }
    this.unsubscribe = this.cloud.watch(json => {
      if (!active()) return
      try {
        if (json === null) {
          if (this.draft.pending || this.draft.base !== null) {
            this.show(this.draft.data, 'conflict')
            return
          }
          this.show(this.draft.data, 'idle')
          return
        }
        const data: BudgetData = JSON.parse(json)
        if (!Array.isArray(data.categories)) throw new Error('Invalid budget')
        this.draft = { data, base: json, pending: false }
        this.publish('synced')
      } catch { fail() }
    }, fail)
  }

  edit(data: BudgetData) {
    if (this.closed || data === this.draft.data) return
    this.stopWatching()
    this.draft = { data: { ...data, savedAt: new Date().toISOString() }, base: this.draft.base, pending: !!this.cloud }
    this.publish('local')
    if (this.cloud) {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.flush(), 1000)
    }
  }

  async flush() {
    clearTimeout(this.timer)
    if (this.writing) return this.writing
    if (!this.cloud || !this.draft.pending || this.closed) return
    this.stopWatching()
    this.writing = this.drain()
    await this.writing
    this.writing = undefined
    if (!this.draft.pending) this.start()
  }

  private async drain() {
    while (!this.closed && this.draft.pending) {
      const sent = this.draft.data
      const json = JSON.stringify(sent)
      try {
        await this.cloud!.write(this.draft.base, json)
      } catch (error) {
        if (!this.closed) this.publish(error instanceof BudgetConflict ? 'conflict' : 'failed')
        return
      }
      if (this.closed) return
      this.draft = { data: this.draft.data, base: json, pending: sent !== this.draft.data }
      this.publish(this.draft.pending ? 'local' : 'synced')
    }
  }

  async prepareSignOut(discard: () => boolean) {
    await this.flush()
    if (this.closed || (this.draft.pending && !discard())) return false
    this.close()
    return true
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.stopWatching()
  }
}
