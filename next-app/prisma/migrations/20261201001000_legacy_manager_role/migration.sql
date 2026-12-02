-- A reporting line and a workspace membership remain separate. Give imported
-- workspaces the standard Manager choice without granting it to anyone.
WITH imported_tenants AS (
  SELECT DISTINCT "tenantId"
  FROM "LegacySourceRecord"
  WHERE "kind" = 'tenant' AND "targetId" = "tenantId"
),
created_roles AS (
  INSERT INTO "Role" ("id", "tenantId", "key", "name", "description")
  SELECT gen_random_uuid(), "tenantId", 'MANAGER', 'Manager',
    'Views their own profile and the profiles of their direct reports.'
  FROM imported_tenants
  ON CONFLICT ("tenantId", "key") DO NOTHING
  RETURNING "id", "tenantId"
),
manager_grants ("resource", "action", "scope") AS (
  VALUES
    ('employee', 'read', 'DIRECT_REPORTS'),
    ('employee', 'read', 'SELF'),
    ('employee', 'private', 'SELF'),
    ('leave', 'read', 'SELF'),
    ('requests', 'read', 'SELF'),
    ('time', 'read', 'SELF'),
    ('attendance', 'read', 'SELF'),
    ('roster', 'read', 'SELF'),
    ('onboarding', 'read', 'SELF'),
    ('training', 'read', 'SELF'),
    ('goals', 'read', 'SELF'),
    ('performance', 'read', 'SELF'),
    ('pulse', 'read', 'SELF'),
    ('career', 'read', 'SELF'),
    ('surveys', 'read', 'SELF'),
    ('voice', 'read', 'SELF'),
    ('discipline', 'read', 'SELF'),
    ('apps', 'read', 'SELF'),
    ('leave', 'read', 'DIRECT_REPORTS'),
    ('requests', 'read', 'DIRECT_REPORTS'),
    ('time', 'read', 'DIRECT_REPORTS'),
    ('attendance', 'read', 'DIRECT_REPORTS'),
    ('goals', 'read', 'DIRECT_REPORTS'),
    ('performance', 'read', 'DIRECT_REPORTS'),
    ('pulse', 'read', 'DIRECT_REPORTS'),
    ('career', 'read', 'DIRECT_REPORTS'),
    ('training', 'read', 'DIRECT_REPORTS'),
    ('onboarding', 'read', 'DIRECT_REPORTS'),
    ('reports', 'read', 'DIRECT_REPORTS'),
    ('leave', 'approve', 'DIRECT_REPORTS'),
    ('requests', 'approve', 'DIRECT_REPORTS'),
    ('time', 'approve', 'DIRECT_REPORTS'),
    ('attendance', 'approve', 'DIRECT_REPORTS'),
    ('goals', 'approve', 'DIRECT_REPORTS'),
    ('performance', 'approve', 'DIRECT_REPORTS'),
    ('pulse', 'approve', 'DIRECT_REPORTS'),
    ('career', 'approve', 'DIRECT_REPORTS'),
    ('training', 'approve', 'DIRECT_REPORTS'),
    ('onboarding', 'approve', 'DIRECT_REPORTS'),
    ('reports', 'read', 'SELF')
)
INSERT INTO "RoleGrant" ("id", "tenantId", "roleId", "resource", "action", "scope")
SELECT gen_random_uuid(), created_roles."tenantId", created_roles."id",
  manager_grants."resource", manager_grants."action", manager_grants."scope"::"GrantScope"
FROM created_roles CROSS JOIN manager_grants;
