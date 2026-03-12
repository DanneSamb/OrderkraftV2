import type { Permission } from "@shared/contracts";

export const hasAnyPermission = (permissions: Permission[], required: Permission[]) =>
  required.some((permission) => permissions.includes(permission));
