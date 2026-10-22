import { Request, Response, NextFunction } from "express";

// Mounted on individual premium-only routes (e.g. the program generator),
// not globally like requireAuth — most of the app is free, only specific
// features are gated. Must run after requireAuth, which attaches req.user.
export function requirePremium(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.isPremium) {
    return res.status(403).json({ error: "Premium required" });
  }
  next();
}
