# Maintenance scripts

## Clean slate (2026-10-02)

`reset-to-clean-slate.ts` wipes activity data while keeping every Group,
the topic catalog, weekly topics, collations, topic suggestions and
feature flags. See the header comment for the exact list. It does a dry
run by default:

```sh
export AWS_REGION=ca-central-1 \
  TABLE_NAME=<TableName> \
  USER_POOL_ID=<UserPoolId> \
  KEEP_EMAILS=<admin1@example.com,admin2@example.com>
npx tsx scripts/maintenance/reset-to-clean-slate.ts          # dry run
npx tsx scripts/maintenance/reset-to-clean-slate.ts --apply  # delete
```

It keeps `e2e-admin@example.com` plus every account in `KEEP_EMAILS`
(normally all the real Admins) and refuses to run if that list is unset,
since every other account is deleted.

### DynamoDB backups

On-demand backups don't expire on their own:

| Backup name              | What it holds                       |
| ------------------------ | ----------------------------------- |
| `pre-cleanup-2026-10-02` | Everything, just before the cleanup |
| `clean-slate-2026-10-02` | The clean slate, just after it      |

List them with
`aws dynamodb list-backups --table-name <TABLE_NAME> --region ca-central-1`.
Point-in-time recovery is also enabled on the table, with a 35-day window.

### Getting back to the clean slate

- **Usual case:** rerun `reset-to-clean-slate.ts --apply`. It produces
  the same state again, and keeps any Groups or Group edits made since.
- **Exact copy of the snapshot:** DynamoDB can only restore a backup into
  a _new_ table, with `aws dynamodb restore-table-from-backup`. Then
  either copy its items back into the live table, or point the stack at
  the restored table.
- **Cognito users are not in these backups.** A deleted account can't be
  restored, only recreated by signing up again (which gives it a new
  `sub`).
