// Pure Plugin & AI-Agent Tool Bus contract for Cad-Lab 2026 (zero DOM/network deps).
// Gives future automation plugins and LLM/MCP agents a typed, permission-gated,
// dry-run-capable execution layer on top of CadDocument + cadScript + DesignIR.

import { runCadScript } from './cadScript'
import { compileDesignIRTo2D } from './designIR'
import { compilePromptToDesignIR, summarizeDocForAi } from './promptEngine'
import type { CadDocument, CadEntity } from './types'

export type CadPluginPermission =
  | 'read:doc'
  | 'write:entities'
  | 'write:layers'
  | 'run:script'
  | 'read:3d'

export interface CadToolParamSchema {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array'
  description: string
  required?: boolean
  enum?: string[]
  default?: unknown
}

export interface CadToolContext {
  doc: CadDocument
  dryRun: boolean
  grantedPermissions: ReadonlySet<CadPluginPermission>
}

export interface CadToolResult {
  ok: boolean
  entities?: CadEntity[]
  data?: unknown
  logs: string[]
  addedCount: number
  modifiedCount: number
  deletedCount: number
  dryRun: boolean
  error?: string
}

export interface CadToolSpec {
  name: string
  description: string
  permissions: CadPluginPermission[]
  parameters: Record<string, CadToolParamSchema>
  dryRunSupported: boolean
  execute: (ctx: CadToolContext, args: Record<string, unknown>) => CadToolResult
}

export interface CadPluginManifest {
  id: string
  name: string
  version: string
  description: string
  author?: string
  permissions: CadPluginPermission[]
  tools: CadToolSpec[]
}

export interface AgentToolSchemaExport {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, { type: string; description: string; enum?: string[]; default?: unknown }>
    required: string[]
  }
}

export const ALL_CAD_PERMISSIONS: readonly CadPluginPermission[] = [
  'read:doc',
  'write:entities',
  'write:layers',
  'run:script',
  'read:3d',
]

const pluginRegistry = new Map<string, CadPluginManifest>()

export function registerCadPlugin(manifest: CadPluginManifest): void {
  if (!manifest.id || !/^[a-z0-9._-]{2,64}$/i.test(manifest.id)) {
    throw new Error(`Invalid plugin id "${manifest.id}".`)
  }
  const declared = new Set(manifest.permissions)
  for (const tool of manifest.tools) {
    if (!tool.name || !/^[a-z0-9._-]{2,80}$/i.test(tool.name)) {
      throw new Error(`Invalid tool name "${tool.name}" in plugin "${manifest.id}".`)
    }
    for (const perm of tool.permissions) {
      if (!declared.has(perm)) {
        throw new Error(`Tool "${tool.name}" requests undeclared permission "${perm}".`)
      }
    }
  }
  pluginRegistry.set(manifest.id, manifest)
}

export function unregisterCadPlugin(pluginId: string): boolean {
  return pluginRegistry.delete(pluginId)
}

export function clearCadPlugins(): void {
  pluginRegistry.clear()
}

export function listCadPlugins(): CadPluginManifest[] {
  return [...pluginRegistry.values()]
}

export function listCadTools(): CadToolSpec[] {
  const tools: CadToolSpec[] = []
  for (const p of pluginRegistry.values()) tools.push(...p.tools)
  return tools
}

export function invokeCadTool(
  doc: CadDocument,
  toolName: string,
  args: Record<string, unknown> = {},
  opts: { dryRun?: boolean; grantedPermissions?: CadPluginPermission[] } = {},
): CadToolResult {
  const dryRun = Boolean(opts.dryRun)
  const granted = new Set<CadPluginPermission>(opts.grantedPermissions ?? ALL_CAD_PERMISSIONS)
  const tool = listCadTools().find((t) => t.name === toolName)
  if (!tool) {
    return {
      ok: false,
      logs: [],
      addedCount: 0,
      modifiedCount: 0,
      deletedCount: 0,
      dryRun,
      error: `Unknown CAD tool: "${toolName}".`,
    }
  }
  for (const perm of tool.permissions) {
    if (!granted.has(perm)) {
      return {
        ok: false,
        logs: [],
        addedCount: 0,
        modifiedCount: 0,
        deletedCount: 0,
        dryRun,
        error: `Missing permission "${perm}" for tool "${toolName}".`,
      }
    }
  }
  for (const [param, schema] of Object.entries(tool.parameters)) {
    if (schema.required && args[param] === undefined) {
      return {
        ok: false,
        logs: [],
        addedCount: 0,
        modifiedCount: 0,
        deletedCount: 0,
        dryRun,
        error: `Missing required parameter "${param}" for tool "${toolName}".`,
      }
    }
  }
  try {
    return tool.execute({ doc, dryRun, grantedPermissions: granted }, args)
  } catch (err) {
    return {
      ok: false,
      logs: [],
      addedCount: 0,
      modifiedCount: 0,
      deletedCount: 0,
      dryRun,
      error: err instanceof Error ? err.message : 'Plugin tool execution error',
    }
  }
}

/** Exports OpenAI / Anthropic / MCP-compatible JSON tool schemas for all registered plugins. */
export function exportAgentToolSchemas(): AgentToolSchemaExport[] {
  return listCadTools().map((tool) => {
    const properties: AgentToolSchemaExport['inputSchema']['properties'] = {}
    const required: string[] = []
    for (const [key, spec] of Object.entries(tool.parameters)) {
      const prop: AgentToolSchemaExport['inputSchema']['properties'][string] = {
        type: spec.type,
        description: spec.description,
      }
      if (spec.enum) prop.enum = spec.enum
      if (spec.default !== undefined) prop.default = spec.default
      properties[key] = prop
      if (spec.required) required.push(key)
    }
    return { name: tool.name, description: tool.description, inputSchema: { type: 'object', properties, required } }
  })
}

export const BUILTIN_CORE_PLUGIN: CadPluginManifest = {
  id: 'cadlab.core',
  name: 'Cad-Lab Core Automation Tools',
  version: '7.4.0',
  description: 'Built-in inspection, scripting, and Prompt-to-2D/3D tools for agents and macros.',
  author: 'Cad-Lab',
  permissions: ['read:doc', 'write:entities', 'run:script', 'read:3d'],
  tools: [
    {
      name: 'cad.inspect_doc',
      description: 'Return a compact, token-budgeted summary of the active CadDocument.',
      permissions: ['read:doc'],
      parameters: {
        maxEntities: { type: 'number', description: 'Max sample entities to include.', default: 24 },
      },
      dryRunSupported: true,
      execute: (ctx, args) => ({
        ok: true,
        data: summarizeDocForAi(ctx.doc, typeof args.maxEntities === 'number' ? args.maxEntities : 24),
        logs: ['Document summary generated.'],
        addedCount: 0,
        modifiedCount: 0,
        deletedCount: 0,
        dryRun: ctx.dryRun,
      }),
    },
    {
      name: 'cad.run_js_macro',
      description: 'Execute a sandboxed JS macro against the active drawing.',
      permissions: ['read:doc', 'write:entities', 'run:script'],
      parameters: {
        code: { type: 'string', description: 'Sandboxed JavaScript macro using the `cad` API.', required: true },
      },
      dryRunSupported: true,
      execute: (ctx, args) => {
        const res = runCadScript(ctx.doc, 'js', String(args.code ?? ''), { dryRun: ctx.dryRun })
        return {
          ok: res.ok,
          entities: res.entities,
          logs: res.logs,
          addedCount: res.addedCount,
          modifiedCount: res.modifiedCount ?? 0,
          deletedCount: res.deletedCount ?? 0,
          dryRun: ctx.dryRun,
          error: res.error,
        }
      },
    },
    {
      name: 'cad.run_lisp_script',
      description: 'Execute a zero-eval AutoLISP-lite v2 script against the active drawing.',
      permissions: ['read:doc', 'write:entities', 'run:script'],
      parameters: {
        code: { type: 'string', description: 'AutoLISP-lite v2 source code.', required: true },
      },
      dryRunSupported: true,
      execute: (ctx, args) => {
        const res = runCadScript(ctx.doc, 'lisp', String(args.code ?? ''), { dryRun: ctx.dryRun })
        return {
          ok: res.ok,
          entities: res.entities,
          logs: res.logs,
          addedCount: res.addedCount,
          modifiedCount: res.modifiedCount ?? 0,
          deletedCount: res.deletedCount ?? 0,
          dryRun: ctx.dryRun,
          error: res.error,
        }
      },
    },
    {
      name: 'cad.generate_from_prompt',
      description: 'Compile a plain-English 2D floor-plan or 3D primitive prompt via local DesignIR.',
      permissions: ['read:doc', 'write:entities', 'read:3d'],
      parameters: {
        prompt: { type: 'string', description: 'Design prompt, e.g. "2BHK 30x20 ft" or "box 10x6x4 m".', required: true },
      },
      dryRunSupported: true,
      execute: (ctx, args) => {
        const ir = compilePromptToDesignIR(String(args.prompt ?? ''), ctx.doc.units)
        const entities = compileDesignIRTo2D(ir)
        return {
          ok: entities.length > 0,
          entities: ctx.dryRun ? ctx.doc.entities : entities,
          data: ir,
          logs: [`${ctx.dryRun ? '[DRY RUN] ' : ''}DesignIR ${ir.title}: ${entities.length} entities (${ir.mode}).`],
          addedCount: entities.length,
          modifiedCount: 0,
          deletedCount: 0,
          dryRun: ctx.dryRun,
        }
      },
    },
  ],
}

export function registerBuiltinCorePlugin(): void {
  registerCadPlugin(BUILTIN_CORE_PLUGIN)
}
