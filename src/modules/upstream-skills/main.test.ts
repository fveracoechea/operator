import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
// Bun has no temporary-directory, chmod, symlink, or recursive removal API.
import { chmod, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Err, Ok } from "unthrown";
import { Environment } from "../environment/main.ts";
import { OperatorHome } from "../operator-home/main.ts";
import { OwnedSkills } from "../owned-skills/main.ts";
import { ToolInvocation } from "../tool-invocation/main.ts";
import { UpstreamSkills } from "./main.ts";

// Root ignores file modes, so a test of a denied access cannot run as root.
const asRoot = process.getuid?.() === 0;

let root = "";
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "upstream-skills-api-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
function paths() {
  return OperatorHome.resolve(Environment.parse({ HOME: root, NODE_ENV: "test" }));
}

test("guide content resolves owned skills, upstream links, and warning-only visual links", async () => {
  const input = paths();
  const guides = spyOn(OwnedSkills, "guides").mockResolvedValue([
    {
      guide: "worker-agent/kinds/answer.md",
      text: "Load `tdd` and `my-opinions`. Read [show-me](../../show-me/SKILL.md).",
    },
  ]);
  try {
    const skill = `${input.upstreamSkills.opencode}/tdd/SKILL.md`;
    const owned = `${input.skillHosts.opencode}/my-opinions/SKILL.md`;
    const visual = `${input.skillHosts.opencode}/show-me/SKILL.md`;
    await Bun.write(owned, "# Owned\n", { createPath: true });
    await Bun.write(skill, " \n", { createPath: true });
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toMatchObject({
      tag: "Ok",
      value: {
        blockers: [
          {
            skill: "tdd",
            file: skill,
            reason: "guide_skill_unresolved",
            next: {
              command: "operator install --opencode",
              why: "Restore the required guide skill, or update its consumer-owned link.",
            },
            state: {
              host: "opencode",
              guide: "worker-agent/kinds/answer.md",
              skill: "tdd",
              file: skill,
            },
          },
        ],
        warnings: [{ skill: "show-me", file: visual, reason: "skill_link_unresolved" }],
      },
    });
    const messages = await UpstreamSkills.checkGuides(input, "opencode");
    expect(messages).toMatchObject({
      tag: "Ok",
      value: {
        blockers: [
          {
            detail: `worker-agent/kinds/answer.md requires tdd, but ${skill} does not resolve to a readable, nonempty regular file. Provision the skill or ask the SuperAgent; an upstream documentation page is not an installed skill.`,
          },
        ],
        warnings: [
          {
            detail:
              "worker-agent/kinds/answer.md: ../../show-me/SKILL.md does not resolve. Read show-me by the absolute path in the brief when available.",
          },
        ],
      },
    });
    await rm(skill);
    await mkdir(skill);
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toMatchObject({
      tag: "Ok",
      value: { blockers: [{ skill: "tdd" }] },
    });
    await rm(skill, { recursive: true });
    await rm(path.dirname(skill), { recursive: true });
    await Bun.write(path.dirname(skill), "file parent\n");
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toMatchObject({
      tag: "Ok",
      value: { blockers: [{ skill: "tdd" }] },
    });
    await rm(path.dirname(skill));
    await mkdir(path.dirname(skill));
    await symlink(skill, skill);
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toMatchObject({
      tag: "Ok",
      value: { blockers: [{ skill: "tdd" }] },
    });
    await rm(skill);
    await symlink(`${root}/missing`, skill);
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toMatchObject({
      tag: "Ok",
      value: { blockers: [{ skill: "tdd" }] },
    });
    await Bun.write(`${root}/missing`, "# Independent upstream\n");
    await Bun.write(visual, "# Visual\n", { createPath: true });
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toEqual(
      Ok({ blockers: [], warnings: [] }),
    );
    if (!asRoot) {
      await chmod(`${root}/missing`, 0);
      expect(await UpstreamSkills.checkGuides(input, "opencode")).toMatchObject({
        tag: "Err",
        error: { reason: "upstream_io_failed" },
      });
    }
  } finally {
    guides.mockRestore();
  }
});

test.each([
  ["opencode", "--opencode"],
  ["claude-code", "--claude"],
] as const)(
  "required guide recovery targets %s and preserves optional warnings",
  async (host, flag) => {
    const input = paths();
    const guide = "worker-agent/kinds/implementation.md";
    const guides = spyOn(OwnedSkills, "guides").mockResolvedValue([
      { guide, text: "Load `tdd`. Read [show-me](../../show-me/SKILL.md)." },
    ]);
    const file = `${input.upstreamSkills[host]}/tdd/SKILL.md`;
    const other = host === "opencode" ? "claude-code" : "opencode";
    await Bun.write(`${input.upstreamSkills[other]}/tdd/SKILL.md`, "# Other host\n", {
      createPath: true,
    });
    try {
      for (const contents of [null, " \n", "# Current skill\n"]) {
        if (contents !== null) await Bun.write(file, contents, { createPath: true });
        const result = await UpstreamSkills.checkGuides(input, host);
        expect(result.tag).toBe("Ok");
        if (result.tag !== "Ok") return expect.unreachable("guide check refused");
        expect(result.value.blockers).toEqual(
          contents === "# Current skill\n"
            ? []
            : [
                {
                  reason: "guide_skill_unresolved",
                  host,
                  guide,
                  skill: "tdd",
                  file,
                  detail: `${guide} requires tdd, but ${file} does not resolve to a readable, nonempty regular file. Provision the skill or ask the SuperAgent; an upstream documentation page is not an installed skill.`,
                  next: {
                    command: `operator install ${flag}`,
                    why: "Restore the required guide skill, or update its consumer-owned link.",
                  },
                  state: { host, guide, skill: "tdd", file },
                },
              ],
        );
        expect(result.value.warnings).toEqual([
          {
            reason: "skill_link_unresolved",
            host,
            guide,
            skill: "show-me",
            file: `${input.skillHosts[host]}/show-me/SKILL.md`,
            detail: `${guide}: ../../show-me/SKILL.md does not resolve. Read show-me by the absolute path in the brief when available.`,
          },
        ]);
      }
      expect(await Bun.file(`${input.upstreamSkills[other]}/tdd/SKILL.md`).text()).toBe(
        "# Other host\n",
      );
    } finally {
      guides.mockRestore();
    }
  },
);

test("only the linked visual skill is optional, while required relative targets must resolve", async () => {
  const input = paths();
  const guides = spyOn(OwnedSkills, "guides").mockResolvedValue([
    {
      guide: "worker-agent/kinds/review.md",
      text: "Load `show-me`. Read [handoff](../../handoff/SKILL.md).",
    },
  ]);
  try {
    await Bun.write(`${input.upstreamSkills.opencode}/handoff/SKILL.md`, "# Upstream handoff\n", {
      createPath: true,
    });
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toMatchObject({
      tag: "Ok",
      value: {
        blockers: [{ skill: "show-me" }, { skill: "handoff" }],
        warnings: [],
      },
    });
    await Bun.write(`${input.upstreamSkills.opencode}/show-me/SKILL.md`, "# Visual\n", {
      createPath: true,
    });
    await Bun.write(`${input.skillHosts.opencode}/handoff/SKILL.md`, "# Linked handoff\n", {
      createPath: true,
    });
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toEqual(
      Ok({ blockers: [], warnings: [] }),
    );
  } finally {
    guides.mockRestore();
  }
});

test.skipIf(asRoot)("an unreadable optional guide target remains a warning", async () => {
  const input = paths();
  const file = `${input.skillHosts.opencode}/show-me/SKILL.md`;
  await Bun.write(file, "# Visual skill\n", { createPath: true });
  await chmod(file, 0);
  const guides = spyOn(OwnedSkills, "guides").mockResolvedValue([
    {
      guide: "worker-agent/kinds/answer.md",
      text: "Read [show-me](../../show-me/SKILL.md).",
    },
  ]);
  try {
    expect(await UpstreamSkills.checkGuides(input, "opencode")).toEqual(
      Ok({
        blockers: [],
        warnings: [
          {
            reason: "skill_link_unresolved",
            host: "opencode",
            guide: "worker-agent/kinds/answer.md",
            skill: "show-me",
            file,
            detail:
              "worker-agent/kinds/answer.md: ../../show-me/SKILL.md does not resolve. Read show-me by the absolute path in the brief when available.",
          },
        ],
      }),
    );
  } finally {
    guides.mockRestore();
  }
});

test("guide checks reject either non-temporary skill root before inspecting it", async () => {
  const input = paths();
  for (const outside of [
    { ...input, skillHosts: { ...input.skillHosts, opencode: "/operator-absent-host/skills" } },
    {
      ...input,
      upstreamSkills: { ...input.upstreamSkills, opencode: "/operator-absent-host/skills" },
    },
  ])
    expect(await UpstreamSkills.checkGuides(outside, "opencode")).toMatchObject({ tag: "Defect" });
});

test("presence follows independently revised links without an Operator content ledger", async () => {
  const input = paths();
  expect(await UpstreamSkills.check(input, "opencode")).toMatchObject({
    tag: "Ok",
    value: [`${root}/.agents/skills/code-review/SKILL.md`],
  });
  await Bun.write(`${root}/shared/SKILL.md`, "independent upstream revision\n", {
    createPath: true,
  });
  await Bun.write(`${root}/.agents/skills/placeholder`, "", { createPath: true });
  await symlink(`${root}/shared`, `${root}/.agents/skills/code-review`);
  expect(await UpstreamSkills.check(input, "opencode")).toMatchObject({ tag: "Ok", value: [] });
  await Bun.write(`${root}/shared/SKILL.md`, " \n");
  expect(await UpstreamSkills.check(input, "opencode")).toMatchObject({
    tag: "Ok",
    value: [`${root}/.agents/skills/code-review/SKILL.md`],
  });
});

test("unexpected programming defects remain defects", async () => {
  const spy = spyOn(ToolInvocation, "run").mockImplementation(() => {
    // oxlint-disable-next-line unthrown/no-throw -- Inject a defect at the public external-tool boundary.
    throw new TypeError("programming defect");
  });
  try {
    const result = await UpstreamSkills.install(["claude-code"], paths());
    expect(result.tag).toBe("Defect");
    if (result.tag === "Defect") expect(result.cause).toBeInstanceOf(TypeError);
  } finally {
    spy.mockRestore();
  }
});

const commit = "0123456789abcdef0123456789abcdef01234567";
const policy =
  "The upstream installer owns replacement and its lock. It can replace local edits without an Operator preview. Inspect a failed or interrupted install before trying again.";
type Answer = Awaited<ReturnType<typeof ToolInvocation.run>>;
function done(stdout: string): Answer {
  return { status: "completed", exitCode: 0, stdout, stderr: "" };
}

// An unfinished answer is refused even when it carries an exit code.
const unfinished = { status: "no-answer" as const, detail: "interrupted", exitCode: 0 };

// Each upstream repository, by the clone URL, and the skill folders that its fixture holds.
const fixtures: Record<string, string[]> = {
  // Only the productivity and engineering folders count, so a skill elsewhere, and the invalid
  // frontmatter of an in-progress skill, never reach the roster.
  "https://github.com/mattpocock/skills.git": [
    "skills/engineering/code-review",
    "skills/engineering/bun",
    "skills/productivity/tdd",
    "skills/misc/setup-pre-commit",
    "skills/in-progress/software-factory",
    "skills/productivity-notes/drafts",
  ],
  "https://github.com/cursor/plugins.git": [
    "pstack/skills/unslop",
    "harness/pstack/claude-code/skills/unslop",
    "pstack/skills/swarm",
  ],
  "https://github.com/humanlayer/skills.git": [
    "plugins/show-me/skills/show-me",
    "plugins/rpi/skills/rpi",
  ],
  "https://github.com/anthropics/skills.git": ["skills/frontend-design", "skills/pdf"],
};

/** Writes the fixture skill folders into one clone destination. */
async function writeClone(args: string[], extra: string[]) {
  for (const folder of [...(fixtures[String(args.at(-2))] ?? []), ...extra])
    await Bun.write(
      `${args.at(-1)}/${folder}/SKILL.md`,
      folder.includes("in-progress")
        ? "---\nname: [unclosed\n---\n"
        : `---\nname: ${folder.split("/").at(-1)}\n---\n`,
      { createPath: true },
    );
}

/** Confirms every selected skill, as a complete installer answer does. */
function confirmAll(args: string[]) {
  const names = args.slice(args.indexOf("--skill") + 1, -2);
  return done(JSON.stringify(names.map((name) => ({ name, status: "installed" }))));
}

/** Answers each source in order. A given answer applies only to the source or installer at `at`. */
function upstream(answers: {
  clone?: Answer;
  revision?: Answer;
  installer?: Answer;
  at?: number;
  extra?: string;
}) {
  const calls: Parameters<typeof ToolInvocation.run>[0][] = [];
  const at = answers.at ?? 0;
  const extra = answers.extra === undefined ? [] : [`skills/engineering/${answers.extra}`];
  let clones = 0;
  let installs = 0;
  const spy = spyOn(ToolInvocation, "run").mockImplementation(async (input) => {
    calls.push(input);
    if (input.args[0] === "clone") {
      await writeClone(input.args, clones === 0 ? extra : []);
      return clones++ === at ? (answers.clone ?? done("")) : done("");
    }
    if (input.tool === "git")
      return (clones - 1 === at ? answers.revision : undefined) ?? done(`${commit}\n`);
    return (installs++ === at ? answers.installer : undefined) ?? confirmAll(input.args);
  });
  return { calls, spy };
}

function resolution(directory: string, repository: string) {
  return [
    {
      tool: "git",
      args: [
        "clone",
        "--depth",
        "1",
        "--",
        `https://github.com/${repository}.git`,
        `${directory}/${repository}`,
      ],
      cwd: directory,
      timeoutMs: 60000,
    },
    {
      tool: "git",
      args: ["rev-parse", "HEAD"],
      cwd: `${directory}/${repository}`,
      timeoutMs: 10000,
    },
  ];
}

function installer(directory: string, source: string, skills: string[]) {
  return {
    tool: "bun",
    args: [
      "x",
      "--bun",
      "skills@1.8.1",
      "add",
      source,
      "--global",
      "--agent",
      "opencode",
      "claude-code",
      "--skill",
      ...skills,
      "--yes",
      "--json",
    ],
    cwd: directory,
    timeoutMs: 120000,
  };
}

test("installs every source at its resolved commit with a positive roster and removes the clones", async () => {
  const { calls, spy } = upstream({});
  try {
    expect(await UpstreamSkills.install(["opencode", "claude-code"], paths())).toEqual(
      Ok({
        reason: "upstream_installed",
        data: {
          installerVersion: "1.8.1",
          hosts: ["opencode", "claude-code"],
          sources: [
            { repository: "mattpocock/skills", commit, skills: ["code-review", "tdd"] },
            { repository: "cursor/plugins", commit, skills: ["unslop"] },
            { repository: "humanlayer/skills", commit, skills: ["show-me"] },
            { repository: "anthropics/skills", commit, skills: ["frontend-design"] },
          ],
          replacementPolicy: policy,
        },
      }),
    );
    const directory = calls[0]?.cwd ?? "";
    expect(directory.startsWith(path.join(tmpdir(), "operator-upstream-"))).toBe(true);
    expect(calls).toEqual([
      ...resolution(directory, "mattpocock/skills"),
      ...resolution(directory, "cursor/plugins"),
      ...resolution(directory, "humanlayer/skills"),
      ...resolution(directory, "anthropics/skills"),
      installer(directory, `mattpocock/skills#${commit}`, ["code-review", "tdd"]),
      installer(
        directory,
        `https://github.com/cursor/plugins/tree/${commit}/pstack/skills/unslop`,
        ["unslop"],
      ),
      installer(
        directory,
        `https://github.com/humanlayer/skills/tree/${commit}/plugins/show-me/skills/show-me`,
        ["show-me"],
      ),
      installer(
        directory,
        `https://github.com/anthropics/skills/tree/${commit}/skills/frontend-design`,
        ["frontend-design"],
      ),
    ]);
    expect(
      await Bun.file(`${directory}/mattpocock/skills/skills/productivity/tdd/SKILL.md`).exists(),
    ).toBe(false);
    expect(UpstreamSkills.replacementPolicy()).toBe(policy);
  } finally {
    spy.mockRestore();
  }
});

const cloneRecovery = {
  decider: "super-agent" as const,
  question: "Why can the upstream repository's current revision not be read before installation?",
};
const revisionRecovery = {
  decider: "super-agent" as const,
  question: "Which valid full upstream commit should supply the selected skills?",
};

test.each([
  [
    "clone unavailable",
    { clone: { status: "unavailable", tool: "git", detail: "absent" } },
    "Cannot read the current revision of mattpocock/skills. No installer was invoked.",
    1,
    cloneRecovery,
    "mattpocock/skills",
  ],
  [
    "clone failed",
    { clone: { status: "completed", exitCode: 128, stdout: "", stderr: "denied" }, at: 1 },
    "Cannot read the current revision of cursor/plugins. No installer was invoked.",
    3,
    cloneRecovery,
    "cursor/plugins",
  ],
  [
    "clone unfinished",
    { clone: unfinished, at: 2 },
    "Cannot read the current revision of humanlayer/skills. No installer was invoked.",
    5,
    cloneRecovery,
    "humanlayer/skills",
  ],
  [
    "revision unfinished",
    { revision: unfinished },
    "Cannot resolve a full commit of mattpocock/skills. No installer was invoked.",
    2,
    revisionRecovery,
    "mattpocock/skills",
  ],
  [
    "revision unavailable",
    { revision: { status: "no-answer", detail: "interrupted" }, at: 1 },
    "Cannot resolve a full commit of cursor/plugins. No installer was invoked.",
    4,
    revisionRecovery,
    "cursor/plugins",
  ],
  [
    "revision failed",
    { revision: { status: "completed", exitCode: 1, stdout: commit, stderr: "" }, at: 2 },
    "Cannot resolve a full commit of humanlayer/skills. No installer was invoked.",
    6,
    revisionRecovery,
    "humanlayer/skills",
  ],
] as const)(
  "a %s resolution stops before any installer",
  async (_name, answers, detail, count, next, repository) => {
    const { calls, spy } = upstream(answers);
    try {
      expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(
        Err({ reason: "upstream_resolution_failed", detail, next, state: { repository } }),
      );
      expect(calls).toHaveLength(count);
    } finally {
      spy.mockRestore();
    }
  },
);

test.each([
  [
    { status: "unavailable", tool: "bun", detail: "bun is not on the path." },
    0,
    {
      reason: "upstream_installer_unavailable",
      detail: "bun is not on the path.",
      next: {
        decider: "super-agent",
        question: "Which available Bun runtime should run the pinned upstream skill installer?",
      },
    },
  ],
  [
    { status: "no-answer", detail: "bun x ended on SIGTERM." },
    1,
    {
      reason: "upstream_install_unconfirmed",
      next: {
        decider: "person",
        question:
          "Which installed upstream skill contents should be retained before retrying an unconfirmed installer?",
      },
      detail: `cursor/plugins: bun x ended on SIGTERM. ${policy}`,
    },
  ],
  [
    { status: "completed", exitCode: 1, stdout: "", stderr: "lock held" },
    2,
    {
      reason: "upstream_install_failed",
      detail: `humanlayer/skills: lock held ${policy}`,
      next: {
        decider: "super-agent",
        question:
          "How should the upstream installer failure be corrected while preserving installed skills?",
      },
    },
  ],
  [
    done('[{"name":"code-review","status":"installed"}]'),
    0,
    {
      reason: "upstream_install_unconfirmed",
      next: {
        decider: "person",
        question:
          "Which installed upstream skill contents should be retained before retrying an unconfirmed installer?",
      },
      detail: `mattpocock/skills: The installer did not confirm every selected skill. ${policy}`,
    },
  ],
] as const)(
  "an installer answer %j is a refusal that stops later sources",
  async (installer, at, error) => {
    const { calls, spy } = upstream({ installer, at });
    try {
      expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(Err(error));
      expect(calls.filter((call) => call.tool === "bun")).toHaveLength(at + 1);
    } finally {
      spy.mockRestore();
    }
  },
);

test("an invalid commit, an empty owned catalog, an owned-only roster, or a repeated name is an invalid catalog", async () => {
  const { calls, spy } = upstream({ revision: done("main") });
  try {
    expect(await UpstreamSkills.install(["opencode"], paths())).toMatchObject({
      tag: "Err",
      error: { reason: "upstream_catalog_invalid" },
    });
    expect(calls).toHaveLength(2);
    spy.mockRestore();
    const invalid = Err({
      reason: "upstream_catalog_invalid" as const,
      next: {
        decider: "super-agent" as const,
        question: "Which upstream catalog entry must be corrected before installation?",
      },
      detail:
        "A complete owned catalog and a nonempty roster for each upstream source are required. No installer was invoked.",
    });
    const owned = spyOn(OwnedSkills, "names").mockResolvedValue([]);
    const empty = upstream({});
    expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(invalid);
    expect(empty.calls).toHaveLength(8);
    owned.mockResolvedValue(["code-review", "bun", "tdd"]);
    expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(invalid);
    owned.mockResolvedValue(["show-me"]);
    expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(invalid);
    expect(empty.calls.filter((call) => call.tool === "bun")).toEqual([]);
    mock.restore();
    const repeated = upstream({ extra: "unslop" });
    expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(
      Err({
        reason: "upstream_catalog_invalid",
        detail: "More than one upstream source selects unslop. No installer was invoked.",
        next: {
          decider: "super-agent",
          question: "Which upstream source should own the repeatedly selected skill?",
        },
        state: { skill: "unslop" },
      }),
    );
    expect(repeated.calls.filter((call) => call.tool === "bun")).toEqual([]);
  } finally {
    mock.restore();
  }
});

test("a pinned folder that the upstream repository moved is an invalid catalog", async () => {
  const moved = fixtures["https://github.com/humanlayer/skills.git"];
  fixtures["https://github.com/humanlayer/skills.git"] = ["skills/show-me"];
  const { calls, spy } = upstream({});
  try {
    expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(
      Err({
        reason: "upstream_catalog_invalid",
        detail:
          "humanlayer/skills has no skill at plugins/show-me/skills/show-me. No installer was invoked.",
        next: {
          decider: "super-agent",
          question: "Why is the required skill absent from the resolved upstream catalog?",
        },
        state: { repository: "humanlayer/skills", folder: "plugins/show-me/skills/show-me" },
      }),
    );
    expect(calls.filter((call) => call.tool === "bun")).toEqual([]);
  } finally {
    fixtures["https://github.com/humanlayer/skills.git"] = moved ?? [];
    spy.mockRestore();
  }
});

test("an interrupted or failed installer is not silently retried or called complete", async () => {
  for (const [installer, reason] of [
    [{ status: "no-answer", detail: "interrupted" }, "upstream_install_unconfirmed"],
    [{ status: "completed", exitCode: 1, stdout: "", stderr: "failed" }, "upstream_install_failed"],
  ] as const) {
    const { calls, spy } = upstream({ installer });
    try {
      expect(await UpstreamSkills.install(["opencode"], paths())).toMatchObject({
        tag: "Err",
        error: { reason },
      });
      expect(calls.map((call) => call.tool)).toEqual([
        "git",
        "git",
        "git",
        "git",
        "git",
        "git",
        "git",
        "git",
        "bun",
      ]);
    } finally {
      spy.mockRestore();
    }
  }
});
test.each(["ENOENT", "ENOTDIR", "EACCES", "EPERM", "EIO", "ENOSPC", "EROFS", "ELOOP"])(
  "a %s failure is an upstream I/O refusal",
  async (code) => {
    const spy = spyOn(ToolInvocation, "run").mockRejectedValue(
      Object.assign(new Error("io"), { code }),
    );
    try {
      expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(
        Err({
          reason: "upstream_io_failed",
          detail: "Error: io",
          next: {
            decider: "super-agent",
            question:
              "How should the upstream skill IO failure be corrected while preserving installed skills?",
          },
          state: { code },
        }),
      );
    } finally {
      spy.mockRestore();
    }
  },
);

test("a syntax error is an invalid catalog and other failures stay defects", async () => {
  const spy = spyOn(ToolInvocation, "run").mockRejectedValue(new SyntaxError("bad"));
  try {
    expect(await UpstreamSkills.install(["opencode"], paths())).toEqual(
      Err({
        reason: "upstream_catalog_invalid",
        detail: "SyntaxError: bad",
        next: {
          decider: "super-agent",
          question:
            "How should the invalid upstream skill catalog be investigated before running an installer?",
        },
      }),
    );
    for (const cause of [Object.assign(new Error("reset"), { code: "ECONNRESET" }), null]) {
      spy.mockRejectedValue(cause);
      expect(await UpstreamSkills.install(["opencode"], paths())).toMatchObject({
        tag: "Defect",
        cause,
      });
    }
  } finally {
    spy.mockRestore();
  }
});

test.skipIf(asRoot)(
  "presence counts directories, file parents, and loops as missing and stops on other errors",
  async () => {
    const input = paths();
    const skills = `${root}/.agents/skills`;
    const missing = Ok([`${skills}/code-review/SKILL.md`]);
    await Bun.write(`${skills}/code-review/SKILL.md/inner`, "", { createPath: true });
    expect(await UpstreamSkills.check(input, "opencode")).toEqual(missing);
    await rm(`${skills}/code-review`, { recursive: true });
    await Bun.write(`${skills}/code-review`, "a file\n");
    expect(await UpstreamSkills.check(input, "opencode")).toEqual(missing);
    await rm(`${skills}/code-review`);
    await symlink(`${skills}/code-review`, `${skills}/code-review`);
    expect(await UpstreamSkills.check(input, "opencode")).toEqual(missing);
    await rm(`${skills}/code-review`);
    await Bun.write(`${skills}/code-review/SKILL.md`, "present\n", { createPath: true });
    expect(await UpstreamSkills.check(input, "opencode")).toEqual(Ok([]));
    await chmod(`${skills}/code-review`, 0o000);
    try {
      expect(await UpstreamSkills.check(input, "opencode")).toMatchObject({
        tag: "Err",
        error: { reason: "upstream_io_failed" },
      });
    } finally {
      await chmod(`${skills}/code-review`, 0o755);
    }
    expect(await UpstreamSkills.check(input, "claude-code")).toEqual(
      Ok([`${root}/.claude/skills/code-review/SKILL.md`]),
    );
  },
);

test("presence checks refuse a host root outside the temporary test root", async () => {
  const input = paths();
  const outside = {
    ...input,
    upstreamSkills: { ...input.upstreamSkills, opencode: "/operator-absent-host/skills" },
  };
  expect(await UpstreamSkills.check(outside, "opencode")).toMatchObject({ tag: "Defect" });
});
