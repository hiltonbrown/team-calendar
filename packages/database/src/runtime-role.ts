import { createStandaloneDatabaseClient } from "./standalone-client";

export const assertRestrictedDatabaseRole = async (
  connectionString: string
): Promise<void> => {
  const client = createStandaloneDatabaseClient(connectionString);
  try {
    const [role] = await client.$queryRaw<Array<{ unsafe: boolean }>>`
      SELECT (r.rolsuper OR r.rolbypassrls OR
        EXISTS (SELECT 1 FROM pg_roles elevated WHERE (elevated.rolsuper OR elevated.rolbypassrls OR elevated.rolname = 'neon_superuser') AND pg_has_role(r.oid, elevated.oid, 'MEMBER')) OR
        EXISTS (SELECT 1 FROM pg_class c WHERE pg_has_role(r.oid, c.relowner, 'MEMBER') AND c.relkind IN ('r', 'p'))) AS unsafe
      FROM pg_roles r WHERE r.rolname = current_user
    `;
    if (!role || role.unsafe) {
      throw new Error(
        "DATABASE_APP_URL must use a non-owner role without superuser or RLS bypass privileges"
      );
    }
    // Migration-owner defaults must not hand EXECUTE on new functions to PUBLIC,
    // and no existing SECURITY DEFINER helper may be callable through PUBLIC.
    const [functions] = await client.$queryRaw<Array<{ unsafe: boolean }>>`
      SELECT (
        NOT EXISTS (
          SELECT 1 FROM pg_default_acl d
          WHERE d.defaclrole = (SELECT c.relowner FROM pg_class c WHERE c.oid = 'public.accounts'::regclass)
            AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f'
            AND NOT EXISTS (SELECT 1 FROM aclexplode(d.defaclacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')
        ) OR EXISTS (
          SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.prosecdef
            AND (p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'))
        )
      ) AS unsafe
    `;
    if (!functions || functions.unsafe) {
      throw new Error(
        "Database functions must not be executable by PUBLIC by default; apply the owner migrations"
      );
    }
  } finally {
    await client.$disconnect();
  }
};
