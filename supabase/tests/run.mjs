#!/usr/bin/env node
/**
 * Executable database tests for MuaraAI (PRD R1.0, FR-02/FR-03/FR-04).
 *
 * Applies the real files, in order, to a real Postgres (PGlite = Postgres 17 compiled to WASM, no
 * Docker required):
 *
 *   supabase/baseline.sql
 *   supabase/migrations/*.sql   (chronological)
 *   supabase/seed.sql
 *
 * then runs RLS / trigger / RPC assertions as the anon, authenticated and owner roles.
 *
 * Why this exists: every other test in tests/*.test.ts asserts on the *text* of the SQL files. Those
 * tests cannot see whether a policy is actually enforced, whether two triggers conflict, or whether a
 * migration even applies. This one executes them.
 *
 * Run:  npm run test:db        (or: node supabase/tests/run.mjs)
 * Requires @electric-sql/pglite to be installed (devDependency). It is not part of `npm test` because
 * it needs a WASM Postgres download on first install.
 *
 * The baseline is a reconstruction; see the header of supabase/baseline.sql.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

let PGlite;
try {
  ({ PGlite } = await import("@electric-sql/pglite"));
} catch {
  console.error(
    "Missing dev dependency @electric-sql/pglite.\n" +
      "Install it once with:  npm install --save-dev @electric-sql/pglite\n" +
      "(It is not in package.json yet because the lockfile could not be regenerated offline.)"
  );
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const supabaseDir = path.resolve(here, "..");
const rootDir = path.resolve(supabaseDir, "..");

const MAINTAINER = "00000000-0000-4000-8000-000000000001";
const BUILDER = "00000000-0000-4000-8000-000000000002";
const CREATIVE = "00000000-0000-4000-8000-000000000003";
const CYBER = "00000000-0000-4000-8000-000000000004";
const APPLICANT = "00000000-0000-4000-8000-000000000005";
const EXITEE = "00000000-0000-4000-8000-000000000006";
const NEWCOMER = "00000000-0000-4000-8000-0000000000ff";
const SESSION = "00000000-0000-4000-8000-000000000101";

const db = new PGlite();
const results = [];
let failures = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function rows(sql, params) {
  return (await db.query(sql, params)).rows;
}

async function expectError(sqlOrFn, pattern, label) {
  const run = typeof sqlOrFn === "function" ? sqlOrFn : () => db.query(sqlOrFn);
  try {
    await run();
  } catch (error) {
    assert(
      pattern.test(error.message),
      `${label}: expected /${pattern.source}/, got "${error.message}"`
    );
    return;
  }
  throw new Error(`${label}: expected the statement to be rejected, but it succeeded`);
}

/** Run a block as a PostgREST-style role with a JWT subject. */
async function as(role, sub, fn) {
  await db.exec("RESET ROLE");
  const claims = sub ? { sub, role } : { role };
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  await db.exec(`SET ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  \x1b[32mPASS\x1b[0m ${name}`);
  } catch (error) {
    failures += 1;
    results.push({ name, ok: false, error: error.message });
    console.log(`  \x1b[31mFAIL\x1b[0m ${name}\n       ${error.message}`);
  }
}

async function columnExists(column) {
  const found = await rows(
    "select 1 from information_schema.columns where table_schema = 'public' and table_name = 'members' and column_name = $1",
    [column]
  );
  return found.length === 1;
}

async function tableExists(table) {
  const found = await rows(
    "select 1 from information_schema.tables where table_schema = 'public' and table_name = $1",
    [table]
  );
  return found.length === 1;
}

async function functionExists(name) {
  const found = await rows(
    "select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1",
    [name]
  );
  return found.length >= 1;
}

async function triggerExists(name) {
  const found = await rows(
    "select 1 from pg_trigger where tgname = $1 and not tgisinternal",
    [name]
  );
  return found.length === 1;
}

async function rlsEnabled(table) {
  const found = await rows(
    "select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = $1 and c.relrowsecurity",
    [table]
  );
  return found.length === 1;
}

// ---------------------------------------------------------------------------
// Apply the schema.
// ---------------------------------------------------------------------------
async function applyFile(file) {
  const sql = readFileSync(file, "utf8");
  try {
    await db.exec(sql);
  } catch (error) {
    console.error(`\nFailed while applying ${path.relative(rootDir, file)}:\n${error.message}`);
    process.exit(1);
  }
}

console.log("MuaraAI database tests (real Postgres via PGlite)\n");
console.log("Applying schema:");
await applyFile(path.join(supabaseDir, "baseline.sql"));
console.log("  baseline.sql");

const migrations = readdirSync(path.join(supabaseDir, "migrations"))
  .filter((name) => name.endsWith(".sql"))
  .sort();
for (const name of migrations) {
  await applyFile(path.join(supabaseDir, "migrations", name));
  console.log(`  migrations/${name}`);
}
await applyFile(path.join(supabaseDir, "seed.sql"));
console.log("  seed.sql");

// Local stand-in for the grants Supabase gives the service role. BYPASSRLS does not imply grants.
await db.exec(`
  GRANT USAGE ON SCHEMA public TO service_role;
  GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
  GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO service_role;
`);
console.log("");

// ---------------------------------------------------------------------------
// 1. Schema integrity after the whole migration chain.
// ---------------------------------------------------------------------------
console.log("Schema integrity:");

await test("every migration applies in order on the baseline", async () => {
  assert(migrations.length >= 23, `expected at least the original 23 migrations, found ${migrations.length}`);
  console.log(`       (${migrations.length} migration files applied)`);
});

await test("members has the columns the code/types expect", async () => {
  const required = [
    "id", "email", "full_name", "avatar_url", "phone_wa", "bio", "campus",
    "hierarchy", "sub_hierarchy", "role_title", "roles", "titles", "division", "track",
    "divisions", "head_of", "tracks", "github_username", "github_url", "website_url",
    "instagram_url", "threads_url", "x_url", "linkedin_url", "portfolio_url",
    "registration_status", "rejection_reason", "membership_status", "membership_started_at",
    "exited_at", "exit_reason", "reapply_blocked", "intake_policy_version", "is_active",
    "affiliation", "join_reason", "secondary_division", "secondary_track", "telegram_username",
    "contribution_standing", "tier", "streak", "total_commits", "discord_id",
    "reviewed_by", "reviewed_at", "created_at", "updated_at",
  ];
  const missing = [];
  for (const column of required) {
    if (!(await columnExists(column))) missing.push(column);
  }
  assert(missing.length === 0, `missing columns: ${missing.join(", ")}`);
});

await test("campus-era and billing columns are gone", async () => {
  const dropped = [
    "nim", "prodi", "kelas", "semester", "angkatan", "generation", "city",
    "toolchain_narrative", "dues_valid_until", "node_type",
  ];
  const stillThere = [];
  for (const column of dropped) {
    if (await columnExists(column)) stillThere.push(column);
  }
  assert(stillThere.length === 0, `columns should be dropped: ${stillThere.join(", ")}`);
});

await test("retired tables are gone", async () => {
  const retired = ["security_reports", "treasury_transactions", "inbox_messages", "sent_emails"];
  const stillThere = [];
  for (const table of retired) {
    if (await tableExists(table)) stillThere.push(table);
  }
  assert(stillThere.length === 0, `tables should be dropped: ${stillThere.join(", ")}`);
});

await test("security functions exist", async () => {
  for (const fn of [
    "is_maintainer", "harden_member_insert", "protect_member_privileged_columns",
    "protect_member_lifecycle_columns", "stamp_member_intake_policy",
    "sync_member_divisions", "pin_member_identity", "request_membership_exit",
  ]) {
    assert(await functionExists(fn), `missing function public.${fn}()`);
  }
});

await test("security triggers exist", async () => {
  for (const trigger of [
    "trg_protect_member_privileged_columns", "trg_protect_member_lifecycle_columns",
    "trg_stamp_member_intake_policy", "trg_harden_member_insert",
    "trg_sync_member_divisions", "trg_pin_member_identity",
  ]) {
    assert(await triggerExists(trigger), `missing trigger ${trigger}`);
  }
});

await test("RLS is enabled on every sensitive table", async () => {
  for (const table of [
    "members", "community_settings", "monthly_contributions", "contribution_evaluations",
    "org_repos", "discord_sessions", "session_attendance", "showcase_items",
  ]) {
    assert(await rlsEnabled(table), `RLS is not enabled on ${table}`);
  }
});

// ---------------------------------------------------------------------------
// 2. Column privacy, executed against the anon role.
// ---------------------------------------------------------------------------
console.log("\nAnonymous read surface:");

await test("anon can read the public projection of an approved member", async () => {
  await as("anon", null, async () => {
    const found = await rows(
      `select full_name, avatar_url, hierarchy, division, divisions, head_of, tracks,
              github_username, tier, streak, campus, affiliation
         from public.members where id = $1`,
      [BUILDER]
    );
    assert(found.length === 1, "anon should see the approved builder");
    assert(found[0].full_name === "Budi Builder", "unexpected full_name");
    assert(found[0].tier === 2, `tier should be readable (2), got ${found[0].tier}`);
    assert(found[0].divisions.includes("builder"), "divisions should be readable");
  });
});

await test("anon cannot read email, phone, join reason, bio or discord id", async () => {
  await as("anon", null, async () => {
    for (const column of ["email", "phone_wa", "join_reason", "bio", "discord_id", "rejection_reason"]) {
      await expectError(
        `select ${column} from public.members limit 1`,
        /permission denied/i,
        `anon reading ${column}`
      );
    }
  });
});

await test("anon cannot see a pending applicant", async () => {
  await as("anon", null, async () => {
    const found = await rows("select id from public.members where id = $1", [APPLICANT]);
    assert(found.length === 0, "a pending applicant must not be visible to anon");
  });
});

await test("anon cannot insert or update a member", async () => {
  await as("anon", null, async () => {
    await expectError(
      () =>
        db.query(
          `insert into public.members (id, full_name, github_username, division)
           values (gen_random_uuid(), 'Anon', 'anon', 'builder')`
        ),
      /permission denied/i,
      "anon insert"
    );
    await expectError(
      () => db.query("update public.members set full_name = 'x' where id = $1", [BUILDER]),
      /permission denied/i,
      "anon update"
    );
  });
});

// ---------------------------------------------------------------------------
// 3. Sign-up hardening (INSERT trigger).
// ---------------------------------------------------------------------------
console.log("\nSign-up hardening:");

await test("a signed-in user cannot self-promote on INSERT", async () => {
  await as("authenticated", NEWCOMER, async () => {
    await db.query(
      `insert into public.members
         (id, full_name, campus, github_username, division, hierarchy, roles, titles,
          role_title, registration_status, is_active, total_commits, tier, streak)
       values ($1, 'New Person', 'Universitas Contoh', 'New-Person', 'builder',
               'maintainer', ARRAY['maintainer'], ARRAY['Founder'], 'Maintainer',
               'approved', false, 999, 4, 9)`,
      [NEWCOMER]
    );
  });

  const [stored] = await rows(
    `select hierarchy, roles, titles, role_title, registration_status, is_active,
            total_commits, tier, streak, github_username
       from public.members where id = $1`,
    [NEWCOMER]
  );
  assert(stored, "the insert should have produced a row");
  assert(stored.hierarchy === "member", `hierarchy must be forced to member, got ${stored.hierarchy}`);
  assert(stored.registration_status === "pending", `status must be pending, got ${stored.registration_status}`);
  assert(stored.tier === 0, `tier must be forced to 0, got ${stored.tier}`);
  assert(stored.streak === 0, `streak must be forced to 0, got ${stored.streak}`);
  assert(stored.total_commits === 0, `total_commits must be 0, got ${stored.total_commits}`);
  assert(stored.github_username === "new-person", `github_username must be lowercased, got ${stored.github_username}`);

  await db.query("delete from public.members where id = $1", [NEWCOMER]);
});

// ---------------------------------------------------------------------------
// 4. Post-approval write protection (UPDATE triggers).
// ---------------------------------------------------------------------------
console.log("\nPost-approval write protection:");

await test("a member cannot promote themselves or change tier/streak", async () => {
  await as("authenticated", BUILDER, async () => {
    await expectError(
      () => db.query("update public.members set hierarchy = 'maintainer' where id = $1", [BUILDER]),
      /Forbidden/i,
      "self-promotion"
    );
    await expectError(
      () => db.query("update public.members set tier = 4, streak = 99 where id = $1", [BUILDER]),
      /Forbidden/i,
      "tier inflation"
    );
    await expectError(
      () => db.query("update public.members set discord_id = '1576962031729254415' where id = $1", [BUILDER]),
      /Forbidden/i,
      "discord id claim"
    );
  });
});

await test("a member cannot change their github_username after approval", async () => {
  await as("authenticated", BUILDER, async () => {
    await db.query(
      "update public.members set github_username = 'someone-else', github_url = 'https://github.com/someone-else' where id = $1",
      [BUILDER]
    );
  });
  const [stored] = await rows(
    "select github_username, github_url from public.members where id = $1",
    [BUILDER]
  );
  assert(stored.github_username === "budi-builder", `username was changed to ${stored.github_username}`);
  assert(stored.github_url === "https://github.com/budi-builder", "github_url was changed");
});

await test("a member cannot change lifecycle columns", async () => {
  await as("authenticated", BUILDER, async () => {
    await expectError(
      () => db.query("update public.members set membership_status = 'exited' where id = $1", [BUILDER]),
      /Forbidden/i,
      "membership_status"
    );
    await expectError(
      () => db.query("update public.members set intake_policy_version = 'tampered' where id = $1", [BUILDER]),
      /Forbidden/i,
      "intake policy version"
    );
  });
});

await test("a maintainer can update protected fields on their own row", async () => {
  await as("authenticated", MAINTAINER, async () => {
    await db.query("update public.members set tier = 4 where id = $1", [MAINTAINER]);
  });
  const [stored] = await rows("select tier from public.members where id = $1", [MAINTAINER]);
  assert(stored.tier === 4, `maintainer update should apply, got ${stored.tier}`);
  await db.query("update public.members set tier = 4 where id = $1", [MAINTAINER]);
});

await test("the service role can update another member and read private columns", async () => {
  await as("service_role", null, async () => {
    await db.query("update public.members set tier = 3 where id = $1", [CREATIVE]);
    const [stored] = await rows("select email, tier from public.members where id = $1", [CREATIVE]);
    assert(stored.tier === 3, `service role update should apply, got ${stored.tier}`);
    assert(stored.email === "creative@example.com", "service role should read private columns");
  });
  await db.query("update public.members set tier = 1 where id = $1", [CREATIVE]);
});

await test("is_maintainer() is true only for an approved maintainer", async () => {
  const [anonResult] = await as("anon", null, () => rows("select public.is_maintainer() as ok"));
  assert(anonResult.ok === false, "anon must not be a maintainer");
  const [memberResult] = await as("authenticated", BUILDER, () => rows("select public.is_maintainer() as ok"));
  assert(memberResult.ok === false, "a normal member must not be a maintainer");
  const [adminResult] = await as("authenticated", MAINTAINER, () => rows("select public.is_maintainer() as ok"));
  assert(adminResult.ok === true, "the maintainer must be recognized");
});

// ---------------------------------------------------------------------------
// 5. Membership exit RPC (security definer + trigger interaction).
// ---------------------------------------------------------------------------
console.log("\nMembership exit RPC:");

await test("exit is rejected before the minimum active days", async () => {
  await as("authenticated", "00000000-0000-4000-8000-000000000007", async () => {
    await expectError(
      () => db.query("select public.request_membership_exit('ingin keluar lebih awal')"),
      /Exit is available after/i,
      "early exit"
    );
  });
});

await test("an eligible member can exit through the RPC", async () => {
  let payload;
  await as("authenticated", EXITEE, async () => {
    const [row] = await rows("select public.request_membership_exit('sudah tidak sanggup berkomitmen') as result");
    payload = row.result;
  });
  assert(payload && payload.exited_at, "RPC should return exited_at");

  const [stored] = await rows(
    "select membership_status, reapply_blocked, is_active, exited_at from public.members where id = $1",
    [EXITEE]
  );
  assert(stored.membership_status === "exited", `status is ${stored.membership_status}`);
  assert(stored.reapply_blocked === true, "reapply must be blocked after exit");
  assert(stored.is_active === false, "is_active must be false after exit");
  assert(stored.exited_at !== null, "exited_at must be recorded");
});

// ---------------------------------------------------------------------------
// 6. Sessions and attendance.
// ---------------------------------------------------------------------------
console.log("\nSessions and attendance:");

await test("a signed-in member can read sessions but not the check-in code", async () => {
  await as("authenticated", BUILDER, async () => {
    const found = await rows("select id, title, starts_at, discord_url from public.discord_sessions");
    assert(found.length === 1, "the seeded session should be readable");
    await expectError(
      () => db.query("select checkin_code from public.discord_sessions limit 1"),
      /permission denied/i,
      "check-in code"
    );
  });
});

await test("anon cannot read sessions", async () => {
  await as("anon", null, async () => {
    await expectError(
      () => db.query("select id from public.discord_sessions"),
      /permission denied/i,
      "anon sessions"
    );
  });
});

await test("attendance is readable only for the member's own row", async () => {
  const [builder] = await as("authenticated", BUILDER, () =>
    rows("select count(*)::int as n from public.session_attendance")
  );
  assert(builder.n === 1, `builder should see 1 attendance row, saw ${builder.n}`);
  const [creative] = await as("authenticated", CREATIVE, () =>
    rows("select count(*)::int as n from public.session_attendance")
  );
  assert(creative.n === 0, `creative should see 0 attendance rows, saw ${creative.n}`);
});

// ---------------------------------------------------------------------------
// 7. Contribution stats isolation.
// ---------------------------------------------------------------------------
console.log("\nContribution stats:");

await test("a member reads only their own monthly row and cannot write it", async () => {
  const [builder] = await as("authenticated", BUILDER, () =>
    rows("select member_id, merged_prs from public.monthly_contributions")
  );
  assert(builder.member_id === BUILDER, "builder saw someone else's row");
  assert(builder.merged_prs === 4, `unexpected merged_prs ${builder.merged_prs}`);

  await as("authenticated", BUILDER, async () => {
    await expectError(
      () => db.query("insert into public.monthly_contributions (member_id, month) values ($1, '2026-01-01')", [BUILDER]),
      /permission denied/i,
      "member writing stats"
    );
  });
});

await test("showcase items are service-role only", async () => {
  await as("anon", null, async () => {
    await expectError(
      () => db.query("select id from public.showcase_items"),
      /permission denied/i,
      "anon showcase"
    );
  });
  await as("authenticated", BUILDER, async () => {
    await expectError(
      () => db.query("select id from public.showcase_items"),
      /permission denied/i,
      "member showcase"
    );
  });
  const [count] = await rows("select count(*)::int as n from public.showcase_items");
  assert(count.n === 1, "service role should still read showcase items");
});

await test("public settings are readable, sensitive settings are not writable by members", async () => {
  await as("anon", null, async () => {
    const found = await rows("select key from public.community_settings where key = 'contribution_rules'");
    assert(found.length === 1, "contribution_rules should be readable");
  });

  // RLS filters the row out of an UPDATE (0 rows) instead of raising, so assert the value survived.
  await as("authenticated", BUILDER, async () => {
    await db.query("update public.community_settings set value = '{}'::jsonb where key = 'contribution_rules'");
    await expectError(
      () =>
        db.query(
          "insert into public.community_settings (key, value) values ('hijacked', '{\"enforcement\":\"full\"}'::jsonb)"
        ),
      /row-level security/i,
      "member inserting a setting"
    );
  });

  const [stored] = await rows(
    "select value, (select count(*)::int from public.community_settings where key = 'hijacked') as hijacked from public.community_settings where key = 'contribution_rules'"
  );
  assert(stored.value && stored.value.enforcement, "members must not be able to rewrite settings");
  assert(stored.hijacked === 0, "members must not be able to insert settings");
});

// ---------------------------------------------------------------------------
// 8. Known gaps, reported but not enforced yet (PRD R1.1/R1.2).
// ---------------------------------------------------------------------------
console.log("\nKnown gaps (reported, not enforced by this suite):");
const gaps = [];
const lifecycleReadable = await as("anon", null, async () => {
  try {
    await db.query("select membership_started_at from public.members limit 1");
    return true;
  } catch {
    return false;
  }
});
if (lifecycleReadable) gaps.push("lifecycle columns (membership_started_at, ...) are still readable by anon (FR-17)");
if (!(await tableExists("intake_rate_limit"))) gaps.push("no intake rate limit table yet (FR-14)");
if (!(await tableExists("contribution_sync_cursor"))) gaps.push("contributions have no resumable cursor yet (FR-09)");
if (!(await tableExists("member_audit_log"))) gaps.push("no audit log for maintainer role changes (FR-24)");

if (gaps.length === 0) {
  console.log("  none");
} else {
  for (const gap of gaps) console.log(`  - ${gap}`);
}

// ---------------------------------------------------------------------------
// Summary.
// ---------------------------------------------------------------------------
const passed = results.length - failures;
console.log(`\n${passed}/${results.length} assertions passed, ${failures} failed.`);
await db.close();
process.exitCode = failures === 0 ? 0 : 1;
