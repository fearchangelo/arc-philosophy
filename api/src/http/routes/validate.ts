import { z } from "zod";

// Field schemas shared by the route modules' request bodies (parsed via
// common.ts's parseBody). Each route declares its own z.object() from
// these so what a caller may send is spelled out in one place per route,
// instead of `as string` casts that wrote whatever arrived straight to
// DynamoDB.

export const nonEmpty = z.string().trim().min(1, "is required");
/** Free text with an upper bound (DynamoDB items cap at 400 KB; nothing here needs more). */
export const text = (max: number) => z.string().max(max);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD");
export const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be HH:MM");
export const httpUrl = z.url({ protocol: /^https?$/ }).max(2000);
/** 0 = Sunday .. 6 = Saturday. */
export const weekday = z.coerce.number().int().min(0).max(6);
export const latitude = z.coerce.number().min(-90).max(90);
export const longitude = z.coerce.number().min(-180).max(180);

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
export const timeZone = z.string().refine(isTimeZone, "must be an IANA time zone");
