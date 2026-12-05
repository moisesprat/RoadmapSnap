/**
 * Typed API client for RoadmapSnap backend.
 */

import { isoToLite } from '@roadmapsnap/core'
import type { ThemeName } from '@roadmapsnap/core'

export interface WorkspaceSummary {
  id: string
  name: string
  slug: string
}

export interface MilestoneMap {
  [key: string]: string
}

/** Milestones as the API sends them: ISO YYYY-MM-DD strings, or null when no date is planned. */
export interface ApiMilestoneMap {
  [key: string]: string | null
}

/**
 * Converts an API ISO date (YYYY-MM-DD) to Lite's DD/MM/YYYY using string operations only, so no
 * timezone can shift it. null, undefined and '' become ''. Any other string is returned unchanged
 * so an unexpected value stays visible in the UI instead of disappearing.
 */
export const isoToLiteDate = isoToLite

/** Dependency from API (task name; optional from/to milestone keys later) */
export interface ProjectDependency {
  task: string
  /** The blocker's deliverable id (the snapshot sends it; change-set ops address dependencies by id). */
  task_id?: string
  from?: string
  to?: string
}

export interface Project {
  id: string
  name: string
  group_name: string | null
  at_risk: boolean
  descoped: boolean
  show_in_timeline: boolean
  tags: string[]
  external_link: string | null
  display_order: number
  milestones: MilestoneMap
  /** Inbound/outbound dependency task names (from API); empty if none */
  dependencies?: ProjectDependency[]
}

export interface WorkflowItem {
  type: 'state' | 'milestone'
  key: string
  short: string
  title: string
  description?: string
  subtitle?: string
}

export interface Workspace {
  id: string
  name: string
  slug: string
  workflow_definition: WorkflowItem[]
  entity_labels: Record<string, string>
  dashboard_text: Record<string, string>
  settings: Record<string, unknown>
}

/**
 * A project row as GET /workspaces/:id/projects sends it: milestones are ISO dates (or null), group_id points at the
 * groups table (null means no group) and version is the optimistic-concurrency token a change set must echo (D-10).
 */
export type ApiProject = Omit<Project, 'milestones'> & {
  milestones: ApiMilestoneMap
  group_id: string | null
  version: number
}

/** A group as the snapshot sends it. */
export interface ApiGroup {
  id: string
  name: string
  position: number
  version: number
}

/** The raw payload of GET /workspaces/:id/projects; core apiToRoadmap is the only ISO-to-Lite conversion (D-15). */
export interface ApiWorkspaceWithProjects {
  workspace: Workspace
  groups: ApiGroup[]
  projects: ApiProject[]
}

/** The body of POST /workspaces/:id/changesets: ordered ops plus the loaded version of each entity they touch. */
export interface ChangeSetBody {
  ops: unknown[]
  expected: Record<string, number>
}

/** The 200 answer of POST /workspaces/:id/changesets. */
export interface ChangeSetResult {
  changeSetId: string
  /** Client ref to the UUID the server gave the entity created under it. */
  created: Record<string, string>
  versions: Record<string, number>
  /** The change set that undoes this one (ops plus the versions it expects); posting it back restores the previous state. */
  inverse: ChangeSetBody
  warnings: unknown[]
}

/** One report entry of a Lite import: a parse, schema or import-rule problem with where it is (line and/or config path). */
export interface LiteImportEntry {
  code: string
  message: string
  path: string | null
  line: number | null
}

/** The report of POST /imports/lite/preview: blocking errors, warnings and what the import would create. */
export interface LiteImportReport {
  errors: LiteImportEntry[]
  warnings: LiteImportEntry[]
  counts: { deliverables: number; groups: number; dependencies: number }
}

/**
 * The 200 answer of POST /imports/lite/preview. preview is the exact payload the workspace GET returns once the import
 * is saved (null when the report has errors); suggestedName is the default workspace name.
 */
export interface LiteImportPreview {
  preview: ApiWorkspaceWithProjects | null
  report: LiteImportReport
  suggestedName: string
}

export interface UserPreferences {
  theme: ThemeName
}

export interface OrgMembership {
  id: string
  name: string
  role: 'viewer' | 'editor' | 'admin'
}

/** Shape of GET /auth/me. role is null when the user belongs to no organization. */
export interface CurrentUser {
  sub: string
  email: string
  name: string
  preferences: UserPreferences
  role: 'viewer' | 'editor' | 'admin' | null
  orgId: string | null
  orgs: OrgMembership[]
}

/**
 * A failed API call. code is the API's machine code (CONFLICT, NOT_FOUND, CYCLE, DUPLICATE_NAME, ...) and details the
 * body's errors array (or its conflicts array); UI surfaces branch on code, never on the message text.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown
  ) {
    super(message)
    this.name = 'ApiError'
    Object.setPrototypeOf(this, ApiError.prototype)
  }
}

export class ApiClient {
  constructor(
    private baseUrl: string = '',
    private getAccessToken: () => Promise<string>
  ) {}

  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<T> {
    const token = await this.getAccessToken()
    if (!token || typeof token !== 'string' || token.trim() === '') {
      throw new ApiError(401, 'No access token available. Please sign in again.')
    }
    const parts = token.split('.')
    if (parts.length !== 3) {
      throw new ApiError(401, 'Invalid access token format. Please sign in again.')
    }
    const url = this.baseUrl + path
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    }
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) {
      let message = res.statusText
      let code: string | undefined
      let details: unknown
      try {
        const data = await res.json() as { message?: string; error?: string; code?: string; errors?: unknown }
        message = data.message ?? data.error ?? message
        if (typeof data.code === 'string') code = data.code
        details = data.errors
      } catch {
        // A body that is not JSON keeps the status text.
      }
      throw new ApiError(res.status, message, code, details)
    }
    // DELETE answers 204 with no body; Response.json() rejects on an empty body, so a success would read as a failure.
    if (res.status === 204 || res.headers?.get('content-length') === '0') {
      return undefined as T
    }
    return res.json() as Promise<T>
  }

  getWorkspaces(): Promise<{ workspaces: WorkspaceSummary[] }> {
    return this.request('GET', '/api/v1/workspaces')
  }

  getWorkspace(id: string): Promise<{ workspace: Workspace }> {
    return this.request('GET', `/api/v1/workspaces/${id}`)
  }

  /** The raw payload with ISO dates; the page converts it with core apiToRoadmap. */
  getWorkspaceProjects(id: string): Promise<ApiWorkspaceWithProjects> {
    return this.request('GET', `/api/v1/workspaces/${id}/projects`)
  }

  createWorkspace(body: { name: string; slug: string }): Promise<{ workspace: Workspace }> {
    return this.request('POST', '/api/v1/workspaces', body)
  }

  updateWorkspace(id: string, body: Partial<Workspace>): Promise<{ workspace: Workspace }> {
    return this.request('PATCH', `/api/v1/workspaces/${id}`, body)
  }

  getMe(): Promise<CurrentUser> {
    return this.request('GET', '/auth/me')
  }

  updateMe(body: { preferences: UserPreferences }): Promise<CurrentUser> {
    return this.request('PATCH', '/auth/me', body)
  }

  /** The single roadmap write path: one atomic change set (D-03), checked against the loaded versions (D-10). */
  postChangeSet(workspaceId: string, body: ChangeSetBody): Promise<ChangeSetResult> {
    return this.request('POST', `/api/v1/workspaces/${workspaceId}/changesets`, body)
  }

  /** D-20: parses an uploaded config.js on the server (never executed) and answers with the report and the preview. */
  previewLiteImport(body: { filename: string; source: string }): Promise<LiteImportPreview> {
    return this.request('POST', '/api/v1/imports/lite/preview', body)
  }

  /** D-17: creates a NEW workspace from the same source; the server re-parses it and never reads a client model. */
  confirmLiteImport(body: { name: string; filename: string; source: string }): Promise<{ workspace: WorkspaceSummary }> {
    return this.request('POST', '/api/v1/imports/lite', body)
  }
}

export function createApiClient(
  getAccessToken: () => Promise<string>,
  baseUrl: string = ''
): ApiClient {
  return new ApiClient(baseUrl, getAccessToken)
}
