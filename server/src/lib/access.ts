import type { NextFunction, Request, Response } from "express";
import type { Permission } from "../../../shared/contracts";
import { ApiError } from "./errors";
import { hasAnyPermission } from "./permissions";
import type { RequestWithUser } from "./auth";

export const requirePermissions = (...permissions: Permission[]) => {
  return (request: Request, _response: Response, next: NextFunction) => {
    const typedRequest = request as RequestWithUser;
    if (!typedRequest.currentUser) {
      next(new ApiError(401, "Authentication required."));
      return;
    }

    if (!hasAnyPermission(typedRequest.currentUser.permissions, permissions)) {
      next(new ApiError(403, "Missing permission."));
      return;
    }

    next();
  };
};

