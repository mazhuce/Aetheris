-- Learner privileges are granted only in the grading transaction and rolled back with it.
-- Keep the teaching schema's read-only grant. Remove the pre-existing persistent learner grants.
DO $$
DECLARE
    sandbox_role oid;
    item record;
BEGIN
    SELECT oid INTO sandbox_role FROM pg_catalog.pg_roles
     WHERE rolname = 'aetheris_sandbox' AND NOT (rolcanlogin OR rolsuper OR rolcreaterole
            OR rolcreatedb OR rolreplication OR rolbypassrls);
    IF sandbox_role IS NULL OR EXISTS (
        SELECT 1 FROM pg_catalog.pg_auth_members WHERE member = sandbox_role
    ) THEN
        RAISE EXCEPTION 'The learning SQL role must be a restricted NOLOGIN role';
    END IF;

    FOR item IN
        SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname ~ '^sb_u[1-9][0-9]{0,18}$'
    LOOP
        EXECUTE format('REVOKE ALL ON SCHEMA %I FROM aetheris_sandbox, PUBLIC', item.nspname);
        EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM aetheris_sandbox, PUBLIC', item.nspname);
        EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM aetheris_sandbox, PUBLIC', item.nspname);
    END LOOP;

    FOR item IN
        SELECT DISTINCT namespace.nspname, owner.rolname
          FROM pg_catalog.pg_default_acl defaults
          JOIN pg_catalog.pg_namespace namespace ON namespace.oid = defaults.defaclnamespace
          JOIN pg_catalog.pg_roles owner ON owner.oid = defaults.defaclrole
          CROSS JOIN LATERAL pg_catalog.aclexplode(defaults.defaclacl) acl
         WHERE namespace.nspname ~ '^sb_u[1-9][0-9]{0,18}$'
           AND defaults.defaclobjtype = 'r' AND acl.grantee IN (0, sandbox_role)
    LOOP
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I REVOKE ALL ON TABLES FROM aetheris_sandbox, PUBLIC',
            item.rolname, item.nspname);
    END LOOP;
END $$;
