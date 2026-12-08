# Deployment

The base application uses Node 24.x and a single npm lockfile. The Vercel project root is this repository. `/demo` runs with no environment variables, database initialization or GIS data requests during builds. Set up the optional synthetic workspace after the interview site is reachable.

## Windows local launch

Install Node.js 24.x. Run these commands from PowerShell in the repository root. [Node.js downloads](https://nodejs.org/en/download)

```powershell
node --version
npm.cmd ci
npm.cmd run dev
```

Open `http://localhost:3000/demo`. Stop the dev server before running the production-mode checks.

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run build
npm.cmd run start
```

## GitHub and the initial Vercel deployment

1. Create or select a GitHub repository named `margsuraksha-khagaria`. Check the existing URL with `git remote -v`. When no `origin` exists, run `git remote add origin 'https://github.com/YOUR_ACCOUNT/margsuraksha-khagaria.git'` with your GitHub account name. If you own a different intended repository, update the existing URL with `git remote set-url origin 'https://github.com/YOUR_ACCOUNT/margsuraksha-khagaria.git'`.
2. Check `git status --short --branch` and push the reviewed commits with `git push -u origin main`. Keep local environment files, private inputs and source documents containing contact details out of GitHub.
3. In Vercel, choose **Add New → Project**, then import the GitHub repository. Select **Next.js**, use the repository root, and select **24.x** in Project Settings if Vercel prompts for the Node.js version. Use the detection defaults for the install and build commands or set them to `npm ci` and `npm run build`. Leave the environment variable list empty for this initial deployment.
4. After Vercel builds, open `https://<deployment-host>/demo` from an unauthenticated browser. Open `/workspace` and confirm it offers setup guidance. Give interviewers the `/demo` link. [Vercel projects](https://vercel.com/docs/projects/managing-projects) · [Vercel environment variables](https://vercel.com/docs/environment-variables)

## Optional Supabase workspace

Apply the database setup, configure and redeploy Vercel, configure Auth, invite the owner, bootstrap their membership, then accept the invitation and explicitly seed the workspace. Use synthetic test data in the connected showcase.

### Populate an already configured workspace

1. Open the [connected workspace](https://margsuraksha-khagaria.vercel.app/workspace). Confirm the header shows **Khagaria synthetic showcase** and **Role: admin**. If you have several memberships, select the showcase and click **Switch**.
2. Choose **Overview → Seed synthetic workspace**. An empty workspace shows this control above the dashboard in the reviewed version. Earlier deployments and populated workspaces show it at the bottom of Overview. Wait for the success message, select **Clear filters**, then refresh.
3. A clean seed has **648 crashes** (600 in 2023–2025 and 48 in 2026), **32 care episodes, 8 sites, 16 audits, 8 speed surveys, 20 actions and 1 import batch**. Existing imports or additions can increase those totals. The historical preset deliberately shows 600.

The public demo initializes its own deterministic fixture in the browser. Initial SQL setup creates the storage model and bootstrap creates the showcase and its admin membership. Only the explicit seed submits the canonical fixture to the admin-authorized `workspace_seed_synthetic` RPC. PostgreSQL inserts missing records in one transaction, skipping existing workspace/kind/ID combinations. You can repeat the operation after an interruption. Existing edits, other workspace records, Auth users and RLS policies are preserved. The seed uses the built-in fixture, independent of any edits made in your public demo.

To verify the persisted totals independently in the Supabase SQL Editor, run this read-only query. The UUID is the showcase identifier from `bootstrap-demo.sql`.

```sql
select expected.kind, expected.clean_seed, count(r.id) as stored
from (values ('crashes',648), ('episodes',32), ('sites',8), ('audits',16),
             ('surveys',8), ('actions',20), ('batches',1)) as expected(kind, clean_seed)
left join public.workspace_records as r
  on r.workspace_id = 'b73cb834-bd58-41ee-b420-7cd5ea65b78b'::uuid
 and r.kind = expected.kind
group by expected.kind, expected.clean_seed
order by expected.kind;
```

### 1. Apply exactly one initial database path

- **Dashboard SQL Editor.** For an empty Supabase project, run the entire [setup.sql](../supabase/setup.sql) once. Record that migration `20261208000000_workspace` was applied manually. This path does not write to the CLI migration history.
- **CLI migration.** Start with an empty target project and use a current Supabase CLI through `npx.cmd`. The CLI records the migration. Skip `setup.sql` when you choose this path.

```powershell
npx.cmd supabase@3 login
npx.cmd supabase@3 link --project-ref 'YOUR_PROJECT_REF'
npx.cmd supabase@3 db push --dry-run --remote
npx.cmd supabase@3 db push --remote
npx.cmd supabase@3 migration list --remote
```

Use a database project that you are authorized to operate. Track future schema changes using the chosen migration path and apply changes explicitly. [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) · [Row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)

### 2. Add configuration and redeploy

In Vercel **Project → Settings → Environment Variables**, add the following to the environment you will share. Use the project URL and the `sb_publishable_` key from the Supabase dashboard. Redeploy for Next.js to embed the updated public variables.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_<value>
NEXT_PUBLIC_SITE_URL=https://<your-production-host>
```

For a local Next.js connection to the hosted database, copy the example and edit it with the same public values. Keep `NEXT_PUBLIC_SITE_URL=http://localhost:3000` for this local instance.

```powershell
Copy-Item -LiteralPath .env.example -Destination .env.local
notepad.exe .env.local
npm.cmd run dev
```

Keep secret and service-role keys out of both deployments. The app uses signed user sessions and database policies. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Supabase server-side Auth](https://supabase.com/docs/guides/auth/server-side/creating-a-client)

### 3. Set Auth URLs and the email template

In **Authentication → URL Configuration**, set **Site URL** to the HTTPS production origin. Allow `https://<your-production-host>/auth/confirm` and `https://<your-production-host>/set-password`. For a separate local Auth test, allow `http://localhost:3000/auth/confirm` and `http://localhost:3000/set-password` and set the test project's Site URL to that local origin. The invite link below always uses the Supabase Auth Site URL.

In **Authentication → Email Templates → Invite User**, use this exact link for the invitation anchor.

```text
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/set-password
```

The confirmation endpoint verifies an invitation token through the SSR cookie client and accepts only `/set-password` as the next destination. Turn off public signups if the project is dedicated to this invitation-only showcase. Workspace membership remains a separate database grant. [Auth redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) · [Auth email templates](https://supabase.com/docs/guides/auth/auth-email-templates)

### 4. Invite, bootstrap membership and set a password

1. In **Authentication → Users**, select **Invite User** and enter the owner's eligible organization-member email. The default Supabase delivery service sends only to project organization team addresses, with low send limits. Interviewers can use `/demo`. Additional email delivery requires separate SMTP configuration.
2. Copy the invited user's UUID from the **Users** table. In [bootstrap-demo.sql](../supabase/bootstrap-demo.sql), replace the clearly marked placeholder with that UUID and run the SQL in the Dashboard SQL Editor. The script creates the showcase workspace and its initial administrator membership where absent.
3. Open the owner's invitation link and choose a password. Sign in at `/workspace`. In the overview, use **Seed synthetic workspace**. This explicit admin-only operation adds missing fixture IDs and preserves records, edits and audit history. Verify reachability, schema setup, invitation acceptance and persisted login on the hosted project.
4. To add an already invited and verified user, use the SQL Editor as project operator and insert their Auth UUID into `public.workspace_memberships` with the workspace UUID from the bootstrap file and the desired role. Viewers read data, analysts edit operational records, and admins can additionally seed. Grant an admin role only to a designated operator. [Default SMTP restrictions](https://supabase.com/docs/guides/auth/auth-smtp)

### Local database verification

If Docker Desktop is running and accessible, run the following from the repository root. The suite uses temporary test identities and rows inside one rolled-back database transaction.

```powershell
npx.cmd supabase@3 start
npx.cmd supabase@3 test db
npx.cmd supabase@3 stop
```

For an already initialized local Postgres endpoint, run the SQL suite directly with `psql -X -v ON_ERROR_STOP=1 -f supabase/tests/workspace.test.sql` after setting the local connection environment for that command. Use a disposable local Supabase project. The tests exercise actual database roles and policies. Browser delivery of a live invitation and sign-in against a hosted project remain manual acceptance checks.

### Optional local connected browser check

With the local Supabase stack running, use a dedicated PowerShell window to capture its status without printing the values. The test runner uses a local-only admin key to generate a test invitation and deletes its test account and workspace after the run. Next.js uses only the public key.

```powershell
$statusResult = npx.cmd supabase@3 status -o json | ConvertFrom-Json
$localStatus = if ($statusResult.env) { $statusResult.env } else { $statusResult }
if (!$localStatus.API_URL -or !$localStatus.PUBLISHABLE_KEY -or !$localStatus.SECRET_KEY) { throw 'Local Supabase connection values are unavailable.' }
$env:MARGSURAKSHA_TEST_SUPABASE_URL = $localStatus.API_URL
$env:MARGSURAKSHA_TEST_SUPABASE_SECRET_KEY = $localStatus.SECRET_KEY
$env:NEXT_PUBLIC_SUPABASE_URL = $localStatus.API_URL
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $localStatus.PUBLISHABLE_KEY
$env:PLAYWRIGHT_PORT = '3177'
$env:NEXT_PUBLIC_SITE_URL = 'http://127.0.0.1:3177'
$env:MARGSURAKSHA_CONNECTED_E2E = '1'
npm.cmd run test:e2e -- workspace.spec.ts
Remove-Item Env:\MARGSURAKSHA_TEST_SUPABASE_SECRET_KEY
Remove-Item Env:\MARGSURAKSHA_CONNECTED_E2E
Remove-Item Env:\NEXT_PUBLIC_SUPABASE_URL
Remove-Item Env:\NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
Remove-Item Env:\NEXT_PUBLIC_SITE_URL
```

To use an already running Next.js process, start it on the same loopback port with the same public configuration and set `PLAYWRIGHT_EXTERNAL_SERVER=1` before running Playwright. Set `MARGSURAKSHA_TEST_DOCKER_DB` if the local database container uses a different name. The test generates the invitation via the local API and exercises the confirmation link, password setup, login, seed, mutation and reload. Actual invitation email delivery remains a manual check.
