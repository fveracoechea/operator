import {Option, Result, Schema} from 'effect'

import {MalformedEdit} from './errors.ts'
import {patchSurvivors} from './patch.ts'
import {AppliedHunks, PatchArgs, PathArgs} from './schemas.ts'

export interface ClaudeCodeToolInput {
  readonly file_path?: string
  readonly notebook_path?: string
}

/** A Claude Code tool call as its hook event names it. */
export interface ClaudeCodeCall {
  readonly tool_name?: string
  readonly tool_input?: ClaudeCodeToolInput
}

/**
 * A finished OpenCode tool call, whose input and output OpenCode types as
 * unknown.
 */
export interface OpencodeCall {
  readonly tool: string
  readonly input: unknown
  readonly output: unknown
}

const CLAUDE_CODE_EDIT_TOOLS = new Set([
  'Write',
  'Edit',
  'MultiEdit',
  'NotebookEdit',
])

const OPENCODE_PATH_TOOLS = new Set(['write', 'edit'])

const decodePathArgs = Schema.decodeUnknownResult(PathArgs)

const decodePatchArgs = Schema.decodeUnknownResult(PatchArgs)

const decodeAppliedHunks = Schema.decodeUnknownOption(AppliedHunks)

/**
 * An edit that names no path left none, where `opencode` fails with
 * `MalformedEdit`: a Hook allows what it cannot read, and the Plugin stops at a
 * shape operator does not support.
 */
function claudeCode(call: ClaudeCodeCall): readonly string[] {
  if (!CLAUDE_CODE_EDIT_TOOLS.has(call.tool_name ?? '')) return []
  const path = call.tool_input?.file_path ?? call.tool_input?.notebook_path
  return path === undefined || path === '' ? [] : [path]
}

/**
 * The applied hunks an older `patch` reports win, and its text is read only
 * when they are missing or empty.
 */
function opencode(
  call: OpencodeCall
): Result.Result<readonly string[], MalformedEdit> {
  const {tool, input, output} = call
  function malformed(reason: unknown) {
    return new MalformedEdit({tool, reason: String(reason)})
  }
  if (OPENCODE_PATH_TOOLS.has(tool))
    return decodePathArgs(input).pipe(
      Result.map(({path}) => [path]),
      Result.mapError(malformed)
    )
  if (tool !== 'patch') return Result.succeed([])
  const applied = decodeAppliedHunks(output)
  if (Option.isSome(applied) && applied.value.applied.length > 0)
    return Result.succeed(
      applied.value.applied
        .filter(hunk => hunk.type !== 'delete')
        .map(hunk => hunk.target)
    )
  return decodePatchArgs(input).pipe(
    Result.mapError(malformed),
    Result.flatMap(({patchText}) =>
      patchSurvivors(patchText).pipe(Result.mapError(malformed))
    )
  )
}

/**
 * The paths a tool call left behind, so the files a check reads after an edit,
 * with deleted files left out and each path as the tool wrote it, absolute or
 * relative, for the caller to resolve against its project root.
 */
export const EditedPaths = {claudeCode, opencode}

export {MalformedEdit} from './errors.ts'
