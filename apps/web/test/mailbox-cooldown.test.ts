import { describe, expect, it } from "vitest";
import { mailbox, mailboxCooldown } from "@/server/mailbox-cooldown";

describe("mailbox", () => {
  it.each([
    ["Ada@Example.com", "ada@example.com"],
    ["ada+news@example.com", "ada@example.com"],
    ["a.da@example.com", "a.da@example.com"],
    ["a.d.a+1@gmail.com", "ada@gmail.com"],
    ["ada@googlemail.com", "ada@gmail.com"],
    ["+ada@example.com", "+ada@example.com"],
  ])("%s → %s", (email, expected) => expect(mailbox(email)).toBe(expected));
});

describe("mailboxCooldown", () => {
  it("lets a mailbox through once per window, whether or not others come in between", () => {
    const claim = mailboxCooldown({ windowMs: 100, max: 10 });
    expect([claim("a", 0), claim("a", 1), claim("b", 50), claim("a", 99)]).toEqual([
      true,
      false,
      true,
      false,
    ]);
    // Being refused does not start the wait again.
    expect([claim("a", 100), claim("b", 149), claim("b", 150)]).toEqual([true, false, true]);
  });

  it("refuses new mailboxes when it is full, instead of forgetting someone", () => {
    const claim = mailboxCooldown({ windowMs: 100, max: 2 });
    expect([claim("a", 0), claim("b", 10), claim("c", 20), claim("a", 30)]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    // Only "a" has run out by now, which frees one place.
    expect([claim("c", 100), claim("d", 100), claim("b", 100)]).toEqual([true, false, false]);
  });
});
