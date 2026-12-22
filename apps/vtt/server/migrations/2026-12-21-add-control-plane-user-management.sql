-- Control-plane user account management helpers and least-privilege grants
-- (ADR: Control API, identity, and roles). Idempotent: safe to run more than
-- once. Apply as the database owner after 2026-09-24-add-control-plane-identity.sql.
--
-- Section 2 (grants for nexus_control) is commented out and is run separately
-- by the operator as the database owner/superuser.

BEGIN;

CREATE OR REPLACE FUNCTION control_user_impact_counts(target_user_id UUID)
RETURNS TABLE (
    campaigns_owned BIGINT,
    characters_owned BIGINT,
    hosted_sessions BIGINT,
    active_vtt_sessions BIGINT,
    active_admin_sessions BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_campaigns BIGINT := 0;
    v_characters BIGINT := 0;
    v_sessions BIGINT := 0;
    v_vtt_sessions BIGINT := 0;
    v_admin_sessions BIGINT := 0;
BEGIN
    IF to_regclass('public.campaigns') IS NOT NULL THEN
        EXECUTE 'SELECT count(*)::bigint FROM public.campaigns WHERE "dmId" = $1'
            INTO v_campaigns
            USING target_user_id;
    END IF;

    IF to_regclass('public.characters') IS NOT NULL THEN
        EXECUTE 'SELECT count(*)::bigint FROM public.characters WHERE "ownerId" = $1'
            INTO v_characters
            USING target_user_id;
    END IF;

    IF to_regclass('public.sessions') IS NOT NULL THEN
        EXECUTE 'SELECT count(*)::bigint FROM public.sessions WHERE "primaryHostId" = $1'
            INTO v_sessions
            USING target_user_id;
    END IF;

    IF to_regclass('public.session') IS NOT NULL THEN
        EXECUTE $q$
            SELECT count(*)::bigint
              FROM public."session"
             WHERE sess #>> '{passport,user}' = $1::text
                OR sess #>> '{guestUser,id}' = $1::text
        $q$
            INTO v_vtt_sessions
            USING target_user_id;
    END IF;

    IF to_regclass('public.admin_sessions') IS NOT NULL THEN
        EXECUTE 'SELECT count(*)::bigint FROM public.admin_sessions WHERE user_id = $1'
            INTO v_admin_sessions
            USING target_user_id;
    END IF;

    RETURN QUERY SELECT v_campaigns, v_characters, v_sessions, v_vtt_sessions, v_admin_sessions;
END;
$$;

CREATE OR REPLACE FUNCTION control_revoke_user_vtt_sessions(target_user_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_deleted BIGINT := 0;
BEGIN
    IF to_regclass('public.session') IS NOT NULL THEN
        EXECUTE $q$
            DELETE FROM public."session"
             WHERE sess #>> '{passport,user}' = $1::text
                OR sess #>> '{guestUser,id}' = $1::text
        $q$
            USING target_user_id;
        GET DIAGNOSTICS v_deleted = ROW_COUNT;
    END IF;
    RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION control_user_impact_counts(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION control_revoke_user_vtt_sessions(UUID) FROM PUBLIC;

COMMIT;

-- ---------------------------------------------------------------------------
-- Section 2: least-privilege database grants for nexus_control user management.
--
-- Run separately as a superuser or the database owner AFTER
-- 2026-09-24-add-control-plane-identity.sql Section 2. Password hashes, salts,
-- iteration counts, preferences, and full game/session tables remain denied.
--
-- GRANT SELECT (id, email, name, "displayName", bio, "avatarUrl", provider, "isActive", "lastLogin", "createdAt", "updatedAt")
--     ON users TO nexus_control;
-- GRANT INSERT (email, name, "displayName", provider, "passwordHash", "passwordSalt", "passwordIterations", "isActive")
--     ON users TO nexus_control;
-- GRANT UPDATE (name, "displayName", "isActive", "passwordHash", "passwordSalt", "passwordIterations", "updatedAt")
--     ON users TO nexus_control;
-- GRANT DELETE ON users TO nexus_control;
-- GRANT EXECUTE ON FUNCTION control_user_impact_counts(UUID) TO nexus_control;
-- GRANT EXECUTE ON FUNCTION control_revoke_user_vtt_sessions(UUID) TO nexus_control;
-- ---------------------------------------------------------------------------
