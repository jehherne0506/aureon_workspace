/**
 * The workspaces list, shared by Home and the Workspaces screen so a change
 * made in one place shows in the other without a reload.
 *
 * `load()` fetches the list once. `reload()` fetches it again (after a launch
 * moved last_opened_at, or when the screen is opened again). Actions such as
 * `setFavourite` patch the stored copy in place.
 */

import { defineStore } from 'pinia'
import type { Workspace } from '@shared/types'
import { api, describeError } from '../services/api'

export const useWorkspacesStore = defineStore('workspaces', {
  state: () => ({
    all: [] as Workspace[],
    loading: false,
    loaded: false,
    error: ''
  }),

  getters: {
    active(state): Workspace[] {
      return state.all.filter((workspace) => workspace.archivedAt === null)
    },
    archived(state): Workspace[] {
      return state.all.filter((workspace) => workspace.archivedAt !== null)
    },
    favourites(): Workspace[] {
      return this.active.filter((workspace) => workspace.favourite)
    },
    find(state) {
      return (id: string): Workspace | null => state.all.find((workspace) => workspace.id === id) ?? null
    }
  },

  actions: {
    /** Reads the whole list, archived included, the first time it is asked. */
    async load(): Promise<void> {
      if (this.loaded || this.loading) return
      await this.reload()
    },

    async reload(): Promise<void> {
      this.loading = true
      this.error = ''
      try {
        this.all = await api.workspaces.list({ includeArchived: true })
        this.loaded = true
      } catch (error) {
        this.error = describeError(error)
      } finally {
        this.loading = false
      }
    },

    /** Adds a new Workspace created outside the store (from the dialog). */
    add(workspace: Workspace): void {
      const index = this.all.findIndex((entry) => entry.id === workspace.id)
      if (index === -1) {
        this.all.push(workspace)
      } else {
        this.all.splice(index, 1, workspace)
      }
    },

    replace(workspace: Workspace): void {
      const index = this.all.findIndex((entry) => entry.id === workspace.id)
      if (index !== -1) this.all.splice(index, 1, workspace)
    },

    drop(id: string): void {
      this.all = this.all.filter((entry) => entry.id !== id)
    },

    async update(id: string, patch: Parameters<typeof api.workspaces.update>[1]): Promise<void> {
      this.replace(await api.workspaces.update(id, patch))
    },

    async duplicate(id: string): Promise<Workspace> {
      const copy = await api.workspaces.duplicate(id)
      this.add(copy)
      return copy
    },

    async remove(id: string): Promise<void> {
      await api.workspaces.delete(id)
      this.drop(id)
    },

    async setFavourite(id: string, favourite: boolean): Promise<void> {
      this.replace(await api.workspaces.favourite(id, favourite))
    },

    async setArchived(id: string, archived: boolean): Promise<void> {
      this.replace(await api.workspaces.archive(id, archived))
    }
  }
})
