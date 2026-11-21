import { describe, expect, it } from "vitest";
import {
  API_SCOPES,
  DEFAULT_TEAM_ID,
  acceptTeamInvite,
  createTeam,
  createTeamInvite,
  ensureTeamContext,
  hasPermission,
  revokeTeamInvite,
  softDeleteTeam,
  updateTeamMemberRole,
} from "../../src/auth/team";
import { teamsPage } from "../../src/ui/teams";
import type { Env } from "../../src/types";

function joinedRow(teamId: string, email: string, role = "owner") {
  return {
    id: teamId,
    name: teamId === DEFAULT_TEAM_ID ? "默认团队" : "SRE",
    slug: teamId,
    owner_email: email,
    deleted: 0,
    created_at: "2024-01-01T00:00:00.000Z",
    updated_at: "2024-01-01T00:00:00.000Z",
    member_id: `mem_${teamId}`,
    member_email: email,
    role,
    member_created_at: "2024-01-01T00:00:00.000Z",
  };
}

function envWithFirst(row: unknown): Env {
  return {
    DB: {
      prepare() {
        return {
          bind() {
            return {
              async first() {
                return row;
              },
              async run() {
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    },
  } as unknown as Env;
}

describe("team roles and context", () => {
  it("maps permissions for every role and scope", () => {
    for (const scope of API_SCOPES) {
      expect(hasPermission("owner", scope)).toBe(true);
      expect(hasPermission("admin", scope)).toBe(true);
      expect(hasPermission("member", scope)).toBe(scope !== "settings:manage");
      expect(hasPermission("viewer", scope)).toBe(scope === "team:read");
    }
  });

  it("keeps the member email in an existing team context", async () => {
    const context = await ensureTeamContext(
      envWithFirst(joinedRow(DEFAULT_TEAM_ID, "admin@example.com")),
      "admin@example.com",
    );
    expect(context.member.email).toBe("admin@example.com");
    expect(context.member.role).toBe("owner");
  });

  it("creates a team and its owner membership", async () => {
    const statements: string[] = [];
    const env = {
      DB: {
        prepare(sql: string) {
          statements.push(sql);
          return {
            bind() {
              return {
                async first() {
                  return joinedRow("team_new", "owner@example.com");
                },
                async run() {
                  return { meta: { changes: 1 } };
                },
              };
            },
          };
        },
      },
    } as unknown as Env;
    const context = await createTeam(env, "SRE", "owner@example.com");
    expect(context.member.role).toBe("owner");
    expect(statements.some((sql) => sql.includes("INSERT INTO teams"))).toBe(true);
    expect(statements.some((sql) => sql.includes("INSERT INTO audit_logs"))).toBe(true);
  });
});

describe("team invitations and membership", () => {
  it("creates, accepts and revokes invitations", async () => {
    const inviteRow = {
      id: "inv_1",
      team_id: "team_new",
      code: "invite-code",
      role: "member",
      created_by: "owner@example.com",
      expires_at: "2099-01-01T00:00:00.000Z",
      revoked_at: null,
      used_at: null,
      used_by: null,
      created_at: "2024-01-01T00:00:00.000Z",
    };
    const env = {
      DB: {
        prepare(sql: string) {
          return {
            bind() {
              return {
                async all() {
                  return { results: [inviteRow] };
                },
                async first() {
                  if (sql.includes("FROM team_invite")) return inviteRow;
                  return joinedRow("team_new", "member@example.com", "member");
                },
                async run() {
                  return { meta: { changes: 1 } };
                },
              };
            },
          };
        },
      },
    } as unknown as Env;
    const invite = await createTeamInvite(env, "team_new", "member", "owner@example.com");
    expect(invite.code.length).toBeGreaterThan(20);
    const accepted = await acceptTeamInvite(env, invite.code, "member@example.com");
    expect(accepted?.member.role).toBe("member");
    expect(await revokeTeamInvite(env, "team_new", invite.id, "owner@example.com")).toBe(true);
  });

  it("protects the last owner and the default team", async () => {
    const memberRow = { id: "mem_1", team_id: "team_new", email: "owner@example.com", role: "owner" };
    const env = {
      DB: {
        prepare(sql: string) {
          return {
            bind() {
              return {
                async first() {
                  if (sql.includes("COUNT(*)")) return { n: 1 };
                  if (sql.includes("SELECT role FROM team_members")) return { role: "owner" };
                  return memberRow;
                },
                async run() {
                  return { meta: { changes: 1 } };
                },
              };
            },
          };
        },
      },
    } as unknown as Env;
    expect(await updateTeamMemberRole(env, "team_new", "mem_1", "member", "actor@example.com")).toBe(false);
    expect(await softDeleteTeam(env, DEFAULT_TEAM_ID, "actor@example.com")).toBe(false);
  });

  it("renders team switching, invitations and audit logs", () => {
    const context = {
      team: {
        id: DEFAULT_TEAM_ID,
        name: "默认团队",
        slug: "default",
        ownerEmail: "admin@example.com",
        deleted: false,
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-01T00:00:00.000Z",
      },
      member: {
        id: "mem_1",
        teamId: DEFAULT_TEAM_ID,
        email: "admin@example.com",
        role: "owner" as const,
        createdAt: "2024-01-01T00:00:00.000Z",
      },
    };
    const html = teamsPage("admin@example.com", context, [context], [context.member], [], []);
    expect(html).toContain("切换团队");
    expect(html).toContain("生成邀请链接");
    expect(html).toContain("审计日志");
    expect(html).toContain("admin@example.com");
  });
});
