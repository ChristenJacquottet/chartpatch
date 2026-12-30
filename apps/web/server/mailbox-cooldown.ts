import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** The mailbox behind an address, so `ada+1@` and Gmail's `a.da@` do not count as new people. */
export function mailbox(email: string): string {
  const [name = "", domain = ""] = email.toLowerCase().split("@");
  const base = name.split("+")[0] || name;
  return /^(gmail|googlemail)\.com$/.test(domain)
    ? `${base.replaceAll(".", "")}@gmail.com`
    : `${base}@${domain}`;
}

/**
 * Lets each mailbox through once per `windowMs`. Mailboxes are kept as salted hashes, in the
 * memory of one process.
 *
 * A claim comes before anything is sent, so two requests at once cannot both write, and a failed
 * send is not tried again. With `max` mailboxes in the list the answer is no: forgetting someone
 * early would let a script write to them again.
 */
export function mailboxCooldown({ windowMs, max }: { windowMs: number; max: number }) {
  const salt = randomBytes(16);
  /** When each mailbox was claimed. Oldest first. */
  const claimed = new Map<string, number>();
  return (box: string, now: number): boolean => {
    for (const [key, at] of claimed) {
      if (now - at < windowMs) break;
      claimed.delete(key);
    }
    const key = createHash("sha256").update(salt).update(box).digest("base64url");
    if (claimed.has(key) || claimed.size >= max) return false;
    claimed.set(key, now);
    return true;
  };
}
