import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllowedEmail } from "./allowed-emails.ts";

const LIST = "jane@example.com, Sam@Example.com";

test("listed accounts are allowed, whatever the case or spacing", () => {
  assert.equal(isAllowedEmail("jane@example.com", LIST), true);
  assert.equal(isAllowedEmail("SAM@example.com", LIST), true);
});

test("anyone else is refused, including partial matches", () => {
  assert.equal(isAllowedEmail("other@example.com", LIST), false);
  assert.equal(isAllowedEmail("jane@example.co", LIST), false);
  assert.equal(isAllowedEmail("jane@example.com, Sam@Example.com", LIST), false);
});

test("a missing email is refused, even against blank entries", () => {
  assert.equal(isAllowedEmail(undefined, LIST), false);
  assert.equal(isAllowedEmail(null, LIST), false);
  assert.equal(isAllowedEmail(" ", "jane@example.com,,"), false);
});

test("an empty list allows nobody", () => {
  assert.equal(isAllowedEmail("jane@example.com", ""), false);
});

test("the list comes from ALLOWED_EMAILS, and nobody is allowed when it is unset", () => {
  const before = process.env.ALLOWED_EMAILS;
  try {
    process.env.ALLOWED_EMAILS = LIST;
    assert.equal(isAllowedEmail("jane@example.com"), true);
    delete process.env.ALLOWED_EMAILS;
    assert.equal(isAllowedEmail("jane@example.com"), false);
  } finally {
    if (before === undefined) delete process.env.ALLOWED_EMAILS;
    else process.env.ALLOWED_EMAILS = before;
  }
});
