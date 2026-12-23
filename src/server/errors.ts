export class AppError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) { super(message); }
}
export const forbid = (m = "You don't have permission to do that.") => new AppError(403, m);
export const notFound = (m = "We can't find that.") => new AppError(404, m);
export const conflict = (m: string) => new AppError(409, m);
export const bad = (m: string, fields?: Record<string, string>) => new AppError(400, m, fields);
