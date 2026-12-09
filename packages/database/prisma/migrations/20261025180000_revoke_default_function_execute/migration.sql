-- PostgreSQL grants EXECUTE on new functions to PUBLIC through a global default.
-- Schema-scoped default privileges cannot revoke it, so revoke it globally for
-- the migration owner. New functions then need an explicit grant to be callable.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
