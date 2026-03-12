import { allPermissions } from "../../../shared/constants";
import type { Permission } from "../../../shared/contracts";

export const permissionSet = new Set<Permission>(allPermissions);

export const sanitizePermissions = (permissions: unknown): Permission[] => {
  if (!Array.isArray(permissions)) {
    return [];
  }

  return permissions.filter((permission): permission is Permission => typeof permission === "string" && permissionSet.has(permission as Permission));
};

export const hasPermission = (permissions: Permission[], permission: Permission) => permissions.includes(permission);

export const hasAnyPermission = (permissions: Permission[], required: Permission[]) => required.some((permission) => permissions.includes(permission));

