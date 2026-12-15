import assert from "node:assert/strict";
import test from "node:test";
import {
  isAllowedEmail,
  isAllowedGoogleProfile,
} from "../src/lib/authorization.ts";

test("email allowlist matches exact addresses with case and whitespace normalization", () => {
  const allowlist = " owner@example.com, Other@Example.com ,";
  assert.equal(isAllowedEmail("OWNER@example.com", allowlist), true);
  assert.equal(isAllowedEmail(" other@example.com ", allowlist), true);
  for (const email of [
    "stranger@example.com",
    "owner+alias@example.com",
    "owner@example.com.attacker.test",
    "@example.com",
    "",
    undefined,
  ]) {
    assert.equal(isAllowedEmail(email, allowlist), false);
  }
});

test("missing and empty allowlists deny all accounts", () => {
  for (const allowlist of ["", " , , ", "*", "@example.com"]) {
    assert.equal(isAllowedEmail("owner@example.com", allowlist), false);
  }
});

test("Google sign-in requires a verified email on the current allowlist", () => {
  const previous = process.env.AUTH_ALLOWED_EMAILS;
  try {
    process.env.AUTH_ALLOWED_EMAILS = "owner@example.com";
    assert.equal(
      isAllowedGoogleProfile({
        email: "owner@example.com",
        email_verified: true,
      }),
      true,
    );
    for (const profile of [
      undefined,
      { email: "owner@example.com" },
      { email: "owner@example.com", email_verified: false },
      { email: "owner@example.com", email_verified: "true" },
      { email: "stranger@example.com", email_verified: true },
      { email_verified: true },
    ]) {
      assert.equal(isAllowedGoogleProfile(profile), false);
    }
    process.env.AUTH_ALLOWED_EMAILS = "other@example.com";
    assert.equal(isAllowedEmail("owner@example.com"), false);
  } finally {
    if (previous === undefined) delete process.env.AUTH_ALLOWED_EMAILS;
    else process.env.AUTH_ALLOWED_EMAILS = previous;
  }
});
