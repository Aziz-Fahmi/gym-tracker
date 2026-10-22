import type { User } from "@prisma/client";

// Attached by requireAuth once a session cookie resolves to a real user —
// every route mounted after it can read req.user without re-querying.
declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export {};
