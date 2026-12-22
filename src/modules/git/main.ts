import type {
  AddedRangesInput,
  DiffInput,
  DiffStatusInput,
  FileChange,
} from './diffs.ts'
import type {GitFailed} from './errors.ts'
import type {
  ChangedFilesInput,
  CommitPathsInput,
  DefaultBranchInput,
  EntriesInput,
  Entry,
  FetchInput,
  GrepCountInput,
  GrepMatch,
  GrepMatchesInput,
  InitInput,
  ListFilesInput,
  MatchCount,
  MergeBaseInput,
  ResolveInput,
  ShowInput,
  SnapshotInput,
  TopLevelInput,
  TreeHashInput,
  WorktreeInput,
} from './make.ts'
import type {FileRanges, Sha, Snapshot, Worktree} from './schemas.ts'
import type {
  ChangedInput,
  IsAncestorInput,
  MergeTreeInput,
  UntrackedInput,
} from './working-tree.ts'
import type {Effect, Option, Scope} from 'effect'

import {Context, Layer} from 'effect'

import {make} from './make.ts'

export interface GitShape {
  readonly treeHash: (input: TreeHashInput) => Effect.Effect<Sha, GitFailed>
  readonly snapshot: (
    input: SnapshotInput
  ) => Effect.Effect<Snapshot, GitFailed>
  readonly grepCount: (
    input: GrepCountInput
  ) => Effect.Effect<readonly MatchCount[], GitFailed>
  readonly resolve: (
    input: ResolveInput
  ) => Effect.Effect<Option.Option<Sha>, GitFailed>
  readonly defaultBranch: (
    input: DefaultBranchInput
  ) => Effect.Effect<Option.Option<string>, GitFailed>
  readonly mergeBase: (
    input: MergeBaseInput
  ) => Effect.Effect<Option.Option<Sha>, GitFailed>
  readonly addedRanges: (
    input: AddedRangesInput
  ) => Effect.Effect<readonly FileRanges[], GitFailed>
  readonly worktree: (
    input: WorktreeInput
  ) => Effect.Effect<Worktree, GitFailed, Scope.Scope>
  readonly fetch: (input: FetchInput) => Effect.Effect<Sha, GitFailed>
  readonly changedFiles: (
    input: ChangedFilesInput
  ) => Effect.Effect<readonly string[], GitFailed>
  readonly topLevel: (input: TopLevelInput) => Effect.Effect<string, GitFailed>
  readonly grepMatches: (
    input: GrepMatchesInput
  ) => Effect.Effect<readonly GrepMatch[], GitFailed>
  readonly show: (
    input: ShowInput
  ) => Effect.Effect<Option.Option<string>, GitFailed>
  readonly listFiles: (
    input: ListFilesInput
  ) => Effect.Effect<readonly string[], GitFailed>
  readonly commitPaths: (
    input: CommitPathsInput
  ) => Effect.Effect<Sha, GitFailed>
  readonly diffNames: (
    input: DiffInput
  ) => Effect.Effect<readonly string[], GitFailed>
  readonly diff: (input: DiffInput) => Effect.Effect<string, GitFailed>
  readonly changedRanges: (
    input: ChangedInput
  ) => Effect.Effect<readonly FileRanges[], GitFailed>
  readonly changedNames: (
    input: ChangedInput
  ) => Effect.Effect<readonly string[], GitFailed>
  readonly untracked: (
    input: UntrackedInput
  ) => Effect.Effect<readonly string[], GitFailed>
  readonly isAncestor: (
    input: IsAncestorInput
  ) => Effect.Effect<boolean, GitFailed>
  readonly mergeTree: (
    input: MergeTreeInput
  ) => Effect.Effect<Option.Option<Sha>, GitFailed>
  readonly diffStatus: (
    input: DiffStatusInput
  ) => Effect.Effect<readonly FileChange[], GitFailed>
  readonly entries: (
    input: EntriesInput
  ) => Effect.Effect<readonly Entry[], GitFailed>
  readonly init: (input: InitInput) => Effect.Effect<void, GitFailed>
}

export class Git extends Context.Service<Git, GitShape>()(
  'operator/modules/git/Git'
) {
  static readonly layer = Layer.effect(this, make)
}

export type {
  AddedRangesInput,
  DiffInput,
  DiffStatusInput,
  FileChange,
} from './diffs.ts'
export {GitFailed} from './errors.ts'
export type {
  ChangedFilesInput,
  CommitPathsInput,
  DefaultBranchInput,
  EntriesInput,
  Entry,
  FetchInput,
  GrepCountInput,
  GrepMatch,
  GrepMatchesInput,
  InitInput,
  ListFilesInput,
  MatchCount,
  MergeBaseInput,
  ResolveInput,
  ShowInput,
  SnapshotInput,
  TopLevelInput,
  TreeHashInput,
  WorktreeInput,
} from './make.ts'
export {FileRanges, LineRange, Sha, Snapshot, Worktree} from './schemas.ts'
export type {
  ChangedInput,
  IsAncestorInput,
  MergeTreeInput,
  UntrackedInput,
} from './working-tree.ts'
