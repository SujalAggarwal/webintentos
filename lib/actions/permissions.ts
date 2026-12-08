import { Permission } from "@/lib/actions/types";
import { Role } from "@/lib/types";

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  viewer: [
    "products:read",
    "payments:read",
    "orders:read",
    "reports:read",
    "audit:read",
    "ui:navigate",
    "ui:filter",
  ],
  analyst: [
    "products:read",
    "payments:read",
    "orders:read",
    "reports:read",
    "reports:write",
    "reports:export",
    "audit:read",
    "ui:navigate",
    "ui:filter",
  ],
  admin: [
    "products:read",
    "payments:read",
    "payments:retry",
    "payments:refund",
    "orders:read",
    "reports:read",
    "reports:write",
    "reports:export",
    "audit:read",
    "ui:navigate",
    "ui:filter",
  ],
};

export function getPermissionsForRole(role: Role): Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return getPermissionsForRole(role).includes(permission);
}
